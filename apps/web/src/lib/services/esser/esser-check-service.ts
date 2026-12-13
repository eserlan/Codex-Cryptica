import {
  resolveOpposedCheck,
  resolveStandardCheck,
  type EsserOpposedCheck,
  type EsserStandardCheck,
} from "@codex/stat-sheet-engine";
import type { RollResult } from "dice-engine";

/**
 * Runs ESSER checks for the sheet and token (#5839): rolls any d20 not
 * typed in, resolves it with the rules kernel, records app rolls in dice
 * history and announces the result to the VTT feed or as a notification.
 * It never changes a sheet; applying a Strike is a separate, explicit step.
 */

export interface EsserCheckSide {
  /** Attribute + skill for a character; the combined bonus for an NPC. */
  bonus: number;
  /** A d20 rolled at the table. Blank means roll in the app. */
  typedRoll?: number | null;
}

export type EsserCheckOpponent = EsserCheckSide | { total: number };

export type EsserCheckRequest =
  | { mode: "standard"; label: string; actor: EsserCheckSide }
  | {
      mode: "opposed";
      label: string;
      actor: EsserCheckSide;
      opponent: EsserCheckOpponent;
    };

export interface EsserRollUsed {
  value: number;
  /** True when typed in from a physical die. */
  typed: boolean;
}

export type EsserCheckOutcome =
  | ({ mode: "standard"; actorRoll: EsserRollUsed } & EsserStandardCheck)
  | ({
      mode: "opposed";
      actorRoll: EsserRollUsed;
      opponentRoll: EsserRollUsed | null;
    } & EsserOpposedCheck);

export interface EsserRunOptions {
  /**
   * Resolve the check but hold back dice history and the announcement. The
   * caller saves its own record first, then calls `publish`, so a failed save
   * never leaves a roll on the table that the adventure does not know about.
   */
  deferPublish?: boolean;
}

export type EsserCheckRunResult =
  | ({
      ok: true;
      /** Set when the check resolved but saving or announcing it failed. */
      warning?: string;
      /** Present only with `deferPublish`; resolves to a warning, if any. */
      publish?: () => Promise<string | undefined>;
    } & EsserCheckOutcome)
  | { ok: false; reason: string };

export const ESSER_ROLL_FAILED = "The dice couldn't be rolled. Try again.";
export const ESSER_RECORD_FAILED =
  "Rolled, but the roll couldn't be saved or shared.";

interface PendingRoll {
  used: EsserRollUsed;
  /** App rolls only: what to save to dice history. */
  record?: { result: RollResult; label: string };
}

export interface EsserCheckDependencies {
  rollD20: () => RollResult;
  recordRoll: (result: RollResult, label: string) => Promise<void>;
  vttEnabled: () => boolean;
  sendToVtt: (
    message: string,
    result: Pick<RollResult, "total" | "parts">,
  ) => void;
  notify: (message: string) => void;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

function rollParts(d20: number, bonus: number): RollResult["parts"] {
  const parts: RollResult["parts"] = [
    { type: "dice", sides: 20, rolls: [d20], value: d20 },
  ];
  if (bonus !== 0) parts.push({ type: "modifier", value: bonus });
  return parts;
}

function isTotalOnly(
  opponent: EsserCheckOpponent,
): opponent is { total: number } {
  return "total" in opponent;
}

export class EsserCheckService {
  constructor(private readonly deps: EsserCheckDependencies) {}

  /**
   * Checks every typed value before any die is rolled, so a bad entry
   * never leaves a stray roll in dice history.
   */
  private preflight(request: EsserCheckRequest): string | null {
    const probe = (side: EsserCheckSide) => ({
      roll: side.typedRoll ?? 1,
      bonus: side.bonus,
    });
    const actor = probe(request.actor);
    const result =
      request.mode === "standard"
        ? resolveStandardCheck(actor)
        : resolveOpposedCheck(
            actor,
            isTotalOnly(request.opponent)
              ? request.opponent
              : probe(request.opponent),
          );
    return result.ok ? null : result.reason;
  }

  /** Rolls in the app only when nothing was typed. Saves nothing yet. */
  private takeRoll(side: EsserCheckSide, label: string): PendingRoll {
    if (side.typedRoll !== null && side.typedRoll !== undefined) {
      return { used: { value: side.typedRoll, typed: true } };
    }
    const result = this.deps.rollD20();
    const d20 =
      result.parts.find((p) => p.type === "dice")?.rolls?.[0] ?? result.total;
    return { used: { value: d20, typed: false }, record: { result, label } };
  }

  /**
   * Saves and announces only after the check has resolved, so a failure
   * here can't leave half an opposed check behind. Each save and the
   * announcement are tried on their own: a dice-history failure doesn't
   * stop the other roll being saved or the result reaching the table.
   */
  private async publish(
    rolls: PendingRoll[],
    message: string,
    total: number,
    parts: RollResult["parts"],
  ): Promise<string | undefined> {
    const steps = [
      ...rolls.flatMap((roll) =>
        roll.record
          ? [
              () =>
                this.deps.recordRoll(roll.record!.result, roll.record!.label),
            ]
          : [],
      ),
      async () => this.announce(message, total, parts),
    ];
    const outcomes = await Promise.allSettled(steps.map((step) => step()));
    return outcomes.some((o) => o.status === "rejected")
      ? ESSER_RECORD_FAILED
      : undefined;
  }

  private announce(message: string, total: number, parts: RollResult["parts"]) {
    if (this.deps.vttEnabled()) {
      this.deps.sendToVtt(message, { total, parts });
    } else {
      this.deps.notify(message);
    }
  }

  private rollSides(request: EsserCheckRequest): PendingRoll[] | null {
    try {
      const actor = this.takeRoll(request.actor, request.label);
      if (request.mode === "standard" || isTotalOnly(request.opponent)) {
        return [actor];
      }
      return [
        actor,
        this.takeRoll(request.opponent, `${request.label} (opponent)`),
      ];
    } catch {
      return null;
    }
  }

  async run(
    request: EsserCheckRequest,
    options: EsserRunOptions = {},
  ): Promise<EsserCheckRunResult> {
    const error = this.preflight(request);
    if (error) return { ok: false, reason: error };
    const rolls = this.rollSides(request);
    if (!rolls) return { ok: false, reason: ESSER_ROLL_FAILED };
    const defer = options.deferPublish === true;
    return request.mode === "standard"
      ? this.finishStandard(request, rolls, defer)
      : this.finishOpposed(request, rolls, defer);
  }

  private async finishStandard(
    request: Extract<EsserCheckRequest, { mode: "standard" }>,
    rolls: PendingRoll[],
    defer: boolean,
  ): Promise<EsserCheckRunResult> {
    const actorRoll = rolls[0].used;
    const check = resolveStandardCheck({
      roll: actorRoll.value,
      bonus: request.actor.bonus,
    });
    if (!check.ok) return check;
    const publish = () =>
      this.publish(
        rolls,
        `${request.label}: ${actorRoll.value} ${signed(check.bonus)} = ${check.total}, ${check.label}`,
        check.total,
        rollParts(actorRoll.value, check.bonus),
      );
    if (defer) return { ...check, mode: "standard", actorRoll, publish };
    const warning = await publish();
    return { ...check, mode: "standard", actorRoll, warning };
  }

  private async finishOpposed(
    request: Extract<EsserCheckRequest, { mode: "opposed" }>,
    rolls: PendingRoll[],
    defer: boolean,
  ): Promise<EsserCheckRunResult> {
    const actorRoll = rolls[0].used;
    const opponentRoll = rolls[1]?.used ?? null;
    const opponent = request.opponent;
    const check = resolveOpposedCheck(
      { roll: actorRoll.value, bonus: request.actor.bonus },
      isTotalOnly(opponent)
        ? opponent
        : { roll: opponentRoll?.value ?? Number.NaN, bonus: opponent.bonus },
    );
    if (!check.ok) return check;
    const publish = () =>
      this.publish(
        rolls,
        `${request.label}: ${check.actorTotal} vs ${check.opponentTotal} (${signed(check.margin)}), ${check.label}`,
        check.actorTotal,
        rollParts(actorRoll.value, request.actor.bonus),
      );
    if (defer) {
      return { ...check, mode: "opposed", actorRoll, opponentRoll, publish };
    }
    const warning = await publish();
    return { ...check, mode: "opposed", actorRoll, opponentRoll, warning };
  }
}
