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
  EsserCheckRequest as EsserServiceRequest,
} from "#lib/services/esser/esser-check-service.js";

/**
 * Native ESSER adjudication for the adventure runtime (#5841). The AI GM
 * only names a check; this port rolls it with the same service as the sheet
 * panel, takes the bonus from the player's own sheet, and writes Strikes back
 * to that sheet when the ledger says so. Outside ESSER vaults it is inert.
 */

export type EsserCheckOutcomeResult =
  | { ok: true; outcome: SuppliedRollOutcome }
  | { ok: false; reason: string };

export type EsserLedgerApplyResult =
  | { ok: true; note: string }
  | { ok: false; reason: string };

export interface AdventureEsserPort {
  /** True when the vault plays ESSER. Reactive in the app. */
  isActive(): boolean;
  /** Compact rules and sheet state for the GM prompt, or undefined. */
  promptContext(session: AdventureSession): string | undefined;
  runCheck(
    session: AdventureSession,
    check: EsserCheckRequest,
  ): Promise<EsserCheckOutcomeResult>;
  applyLedgerEntry(
    session: AdventureSession,
    entry: EsserLedgerEntry,
  ): Promise<EsserLedgerApplyResult>;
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
  runCheck: (request: EsserServiceRequest) => Promise<EsserCheckRunResult>;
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

    async runCheck(session, check) {
      if (!deps.isActive()) {
        return { ok: false, reason: "This vault does not use ESSER." };
      }
      const sheet = sheetOf(deps.getPlayerEntity(session));
      const actor = resolveEsserAiActorBonus(sheet?.fields ?? [], check);
      if (!actor.ok) return actor;
      const side = { bonus: actor.bonus };
      let request: EsserServiceRequest;
      if (check.mode === "opposed") {
        if (!isValidEsserAiOpponentBonus(check.opponent?.bonus)) {
          return { ok: false, reason: "The opponent's bonus is not valid." };
        }
        request = {
          mode: "opposed",
          label: check.label,
          actor: side,
          opponent: { bonus: check.opponent!.bonus },
        };
      } else {
        request = { mode: "standard", label: check.label, actor: side };
      }
      const run = await deps.runCheck(request);
      if (!run.ok) return run;
      return {
        ok: true,
        outcome: esserOutcomeFromRun(
          check,
          { attribute: actor.attributeLabel, skill: actor.skillLabel },
          run,
        ),
      };
    },

    async applyLedgerEntry(session, entry) {
      const sheet = sheetOf(deps.getPlayerEntity(session));
      if (!sheet) return { ok: false, reason: NO_SHEET };
      const result = applyEsserSheetStrike(sheet.fields, entry.action);
      if (!result.ok) return result;
      const { change } = result;
      if (change.clamped) {
        return { ok: true, note: change.reason ?? "Nothing to change." };
      }
      const fields = sheet.fields.map((f) =>
        f.id === result.fieldId ? { ...f, value: change.value } : f,
      );
      await deps.writeSheet(sheet.entity.id, {
        ...sheet.entity.statSheet!,
        fields,
      });
      return {
        ok: true,
        note: change.out
          ? `Strikes now ${change.value}: out.`
          : `Strikes now ${change.value}.`,
      };
    },
  };
}

/** The port for vaults that do not play ESSER: always inactive. */
export const inactiveAdventureEsserPort: AdventureEsserPort = {
  isActive: () => false,
  promptContext: () => undefined,
  runCheck: async () => ({
    ok: false,
    reason: "This vault does not use ESSER.",
  }),
  applyLedgerEntry: async () => ({
    ok: false,
    reason: "This vault does not use ESSER.",
  }),
};
