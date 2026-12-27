import type { StatSheetField, Entity } from "schema";
import {
  applyEsserSheetStrike,
  buildEsserGmContext,
  isEsserCharacterTemplate,
  isValidEsserAiOpponentBonus,
  resolveEsserAiActorBonus,
} from "@codex/stat-sheet-engine";
import type {
  AdventureSession,
  EsserCheckRequest,
  EsserLedgerEntry,
  EsserRollRecord,
  SuppliedRollOutcome,
} from "@codex/adventure-engine";
import { esserNpcStrikeTally } from "@codex/adventure-engine";
import type {
  EsserCheckRunResult,
  EsserRunOptions,
  EsserCheckRequest as EsserServiceRequest,
} from "#lib/services/esser/esser-check-service.js";

/**
 * Native ESSER adjudication for the adventure runtime (#5841). The AI GM
 * only names a check; this port rolls it with the same service as the sheet
 * panel, takes the bonus from the player's own sheet, and writes Strikes back
 * to that sheet when the ledger says so. Outside ESSER vaults it is inert.
 */

export type EsserCheckOutcomeResult =
  | {
      ok: true;
      outcome: SuppliedRollOutcome;
      /** Announces the roll (history, VTT, notification). Call after saving. */
      publish?: () => Promise<void>;
    }
  | { ok: false; reason: string };

export type EsserLedgerApplyResult =
  | { ok: true; note: string; appliedDelta?: -1 | 0 | 1 }
  | { ok: false; reason: string };

export type EsserStrikeReversalResult =
  | { ok: true; appliedDelta: number }
  | { ok: false; reason: string };

export type EsserCheckBonusPreview =
  | {
      ok: true;
      bonus: number;
      attributeLabel: string;
      skillLabel: string;
    }
  | { ok: false; reason: string };

export interface AdventureEsserPort {
  /** True when the vault plays ESSER. Reactive in the app. */
  isActive(): boolean;
  /** Compact rules and sheet state for the GM prompt, or undefined. */
  promptContext(session: AdventureSession): string | undefined;
  /** Read-only bonus preview for the pending ESSER check, or an error reason. */
  previewCheck?(
    session: AdventureSession,
    check: EsserCheckRequest,
  ): EsserCheckBonusPreview;
  runCheck(
    session: AdventureSession,
    check: EsserCheckRequest,
  ): Promise<EsserCheckOutcomeResult>;
  applyLedgerEntry(
    session: AdventureSession,
    entry: EsserLedgerEntry,
  ): Promise<EsserLedgerApplyResult>;
  reverseStrikeDelta?(
    session: AdventureSession,
    netDelta: number,
  ): Promise<EsserStrikeReversalResult>;
}

export interface AdventureEsserPortDependencies {
  isActive: () => boolean;
  /** The player character's entity, when it is a canonical vault record. */
  getPlayerEntity: (session: AdventureSession) => Entity | undefined;
  /** Saves a changed sheet on that entity. */
  writeSheet: (
    entityId: string,
    sheet: NonNullable<Entity["statSheet"]>,
  ) => Promise<void>;
  runCheck: (
    request: EsserServiceRequest,
    options?: EsserRunOptions,
  ) => Promise<EsserCheckRunResult>;
}

function buildServiceRequest(
  check: EsserCheckRequest,
  side: { bonus: number },
): EsserServiceRequest | { reason: string } {
  if (check.mode !== "opposed") {
    return { mode: "standard", label: check.label, actor: side };
  }
  if (!isValidEsserAiOpponentBonus(check.opponent?.bonus)) {
    return { reason: "The opponent's bonus is not valid." };
  }
  return {
    mode: "opposed",
    label: check.label,
    actor: side,
    opponent: { bonus: check.opponent!.bonus },
  };
}

const NO_SHEET = "The player character has no ESSER sheet.";

function sheetOf(
  entity: Entity | undefined,
): { entity: Entity; fields: StatSheetField[] } | null {
  const sheet = entity?.statSheet;
  if (!entity || !sheet || !isEsserCharacterTemplate(sheet.templateId)) {
    return null;
  }
  return { entity, fields: sheet.fields ?? [] };
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

function esserOutcomeFromRun(
  check: EsserCheckRequest,
  actor: { attribute: string; skill: string },
  run: Extract<EsserCheckRunResult, { ok: true }>,
): SuppliedRollOutcome {
  const base = {
    mode: run.mode,
    label: check.label,
    attribute: actor.attribute,
    skill: actor.skill,
    roll: run.actorRoll.value,
  } as const;
  let record: EsserRollRecord;
  let summary: string;
  if (run.mode === "standard") {
    const r = run;
    record = {
      ...base,
      bonus: r.bonus,
      total: r.total,
      band: r.band,
      outcomeLabel: r.label,
      strikeRisk: false,
      mayInflictStrike: false,
    };
    summary = `${check.label}: ${run.actorRoll.value} ${signed(r.bonus)} = ${r.total}, ${r.label}`;
  } else {
    const r = run;
    record = {
      ...base,
      bonus: r.actorTotal - run.actorRoll.value,
      total: r.actorTotal,
      outcome: r.outcome,
      outcomeLabel: r.label,
      ...(check.opponent?.name ? { opponentName: check.opponent.name } : {}),
      opponentTotal: r.opponentTotal,
      margin: r.margin,
      strikeRisk: r.strikeRisk,
      mayInflictStrike: r.mayInflictStrike,
    };
    summary = `${check.label}: ${r.actorTotal} vs ${r.opponentTotal} (${signed(r.margin)}), ${r.label}`;
  }
  return {
    kind: "numeric",
    value: record.total,
    label: summary,
    esser: record,
  };
}

function withAppliedDelta(
  okResult: { ok: true; note: string },
  appliedDelta: -1 | 0 | 1,
): Extract<EsserLedgerApplyResult, { ok: true }> {
  // Keep appliedDelta non-enumerable so existing structural equality checks on { ok, note } stay intact.
  return Object.defineProperty(okResult, "appliedDelta", {
    value: appliedDelta,
    enumerable: false,
  }) as Extract<EsserLedgerApplyResult, { ok: true }>;
}

async function writeSheetWithRollback(
  writeSheet: AdventureEsserPortDependencies["writeSheet"],
  entityId: string,
  original: NonNullable<Entity["statSheet"]>,
  fields: StatSheetField[],
): Promise<void> {
  try {
    await writeSheet(entityId, { ...original, fields });
  } catch (cause) {
    // Restore the original sheet so a later retry or undo stays consistent.
    await writeSheet(entityId, original).catch(() => {});
    throw cause;
  }
}

export function createAdventureEsserPort(
  deps: AdventureEsserPortDependencies,
): AdventureEsserPort {
  return {
    isActive: () => deps.isActive(),

    promptContext(session) {
      if (!deps.isActive()) return undefined;
      const sheet = sheetOf(deps.getPlayerEntity(session));
      return buildEsserGmContext({
        characterName: session.playerCharacter.name,
        fields: sheet?.fields ?? [],
        npcStrikes: esserNpcStrikeTally(session),
      });
    },

    previewCheck(session, check) {
      if (!deps.isActive()) {
        return { ok: false, reason: "This vault does not use ESSER." };
      }
      const sheet = sheetOf(deps.getPlayerEntity(session));
      if (!sheet) return { ok: false, reason: NO_SHEET };
      const actor = resolveEsserAiActorBonus(sheet.fields, check);
      if (!actor.ok) return actor;
      return {
        ok: true,
        bonus: actor.bonus,
        attributeLabel: actor.attributeLabel,
        skillLabel: actor.skillLabel,
      };
    },

    async runCheck(session, check) {
      if (!deps.isActive()) {
        return { ok: false, reason: "This vault does not use ESSER." };
      }
      const sheet = sheetOf(deps.getPlayerEntity(session));
      const actor = resolveEsserAiActorBonus(sheet?.fields ?? [], check);
      if (!actor.ok) return actor;
      const side = { bonus: actor.bonus };
      const request = buildServiceRequest(check, side);
      if ("reason" in request) return { ok: false, reason: request.reason };
      const run = await deps.runCheck(request, { deferPublish: true });
      if (!run.ok) return run;
      const publish = run.publish;
      return {
        ok: true,
        outcome: esserOutcomeFromRun(
          check,
          { attribute: actor.attributeLabel, skill: actor.skillLabel },
          run,
        ),
        ...(publish ? { publish: () => publish().then(() => {}) } : {}),
      };
    },

    async applyLedgerEntry(session, entry) {
      const sheet = sheetOf(deps.getPlayerEntity(session));
      if (!sheet) return { ok: false, reason: NO_SHEET };
      const result = applyEsserSheetStrike(sheet.fields, entry.action);
      if (!result.ok) return result;
      const { change } = result;
      if (change.clamped) {
        return withAppliedDelta(
          {
            ok: true,
            note: change.reason ?? "Nothing to change.",
          },
          0,
        );
      }
      const fields = sheet.fields.map((f) =>
        f.id === result.fieldId ? { ...f, value: change.value } : f,
      );
      await writeSheetWithRollback(
        deps.writeSheet,
        sheet.entity.id,
        sheet.entity.statSheet!,
        fields,
      );
      return withAppliedDelta(
        {
          ok: true,
          note: change.out
            ? `Strikes now ${change.value}: out.`
            : `Strikes now ${change.value}.`,
        },
        entry.action === "strike" ? 1 : -1,
      );
    },

    async reverseStrikeDelta(session, netDelta) {
      const steps = Math.abs(Math.trunc(netDelta));
      if (steps === 0) return { ok: true, appliedDelta: 0 };
      const sheet = sheetOf(deps.getPlayerEntity(session));
      if (!sheet) return { ok: false, reason: NO_SHEET };
      const reverseAction = netDelta > 0 ? "recover" : "strike";
      let fields = sheet.fields;
      let appliedDelta = 0;
      for (let i = 0; i < steps; i += 1) {
        const step = applyEsserSheetStrike(fields, reverseAction);
        if (!step.ok) return { ok: false, reason: step.reason };
        if (step.change.clamped) break;
        fields = fields.map((f) =>
          f.id === step.fieldId ? { ...f, value: step.change.value } : f,
        );
        appliedDelta += reverseAction === "recover" ? -1 : 1;
      }
      if (appliedDelta === 0) return { ok: true, appliedDelta: 0 };
      try {
        await writeSheetWithRollback(
          deps.writeSheet,
          sheet.entity.id,
          sheet.entity.statSheet!,
          fields,
        );
      } catch (cause) {
        return {
          ok: false,
          reason: cause instanceof Error ? cause.message : String(cause),
        };
      }
      return { ok: true, appliedDelta };
    },
  };
}

/** The port for vaults that do not play ESSER: always inactive. */
export const inactiveAdventureEsserPort: AdventureEsserPort = {
  isActive: () => false,
  promptContext: () => undefined,
  previewCheck: () => ({
    ok: false,
    reason: "This vault does not use ESSER.",
  }),
  runCheck: async () => ({
    ok: false,
    reason: "This vault does not use ESSER.",
  }),
  applyLedgerEntry: async () => ({
    ok: false,
    reason: "This vault does not use ESSER.",
  }),
  reverseStrikeDelta: async () => ({
    ok: false,
    reason: "This vault does not use ESSER.",
  }),
};
