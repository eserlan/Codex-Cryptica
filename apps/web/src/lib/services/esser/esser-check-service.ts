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

export type EsserCheckRunResult =
  | ({ ok: true } & EsserCheckOutcome)
  | { ok: false; reason: string };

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

  private async useRoll(
    side: EsserCheckSide,
    label: string,
  ): Promise<EsserRollUsed> {
    if (side.typedRoll !== null && side.typedRoll !== undefined) {
      return { value: side.typedRoll, typed: true };
    }
    const result = this.deps.rollD20();
    const value = result.parts.find((p) => p.type === "dice")?.rolls?.[0];
    const d20 = value ?? result.total;
    await this.deps.recordRoll(result, label);
    return { value: d20, typed: false };
  }

  private announce(message: string, total: number, parts: RollResult["parts"]) {
    if (this.deps.vttEnabled()) {
      this.deps.sendToVtt(message, { total, parts });
    } else {
      this.deps.notify(message);
    }
  }

  async run(request: EsserCheckRequest): Promise<EsserCheckRunResult> {
    const error = this.preflight(request);
    if (error) return { ok: false, reason: error };

    const actorRoll = await this.useRoll(request.actor, request.label);

    if (request.mode === "standard") {
      const check = resolveStandardCheck({
        roll: actorRoll.value,
        bonus: request.actor.bonus,
      });
      if (!check.ok) return check;
      this.announce(
        `${request.label}: ${actorRoll.value} ${signed(check.bonus)} = ${check.total}, ${check.label}`,
        check.total,
        rollParts(actorRoll.value, check.bonus),
      );
      return { ...check, mode: "standard", actorRoll };
    }

    const opponent = request.opponent;
    const opponentRoll = isTotalOnly(opponent)
      ? null
      : await this.useRoll(opponent, `${request.label} (opponent)`);
    const check = resolveOpposedCheck(
      { roll: actorRoll.value, bonus: request.actor.bonus },
      isTotalOnly(opponent)
        ? opponent
        : { roll: opponentRoll!.value, bonus: opponent.bonus },
    );
    if (!check.ok) return check;
    this.announce(
      `${request.label}: ${check.actorTotal} vs ${check.opponentTotal} (${signed(check.margin)}), ${check.label}`,
      check.actorTotal,
      rollParts(actorRoll.value, request.actor.bonus),
    );
    return { ...check, mode: "opposed", actorRoll, opponentRoll };
  }
}
