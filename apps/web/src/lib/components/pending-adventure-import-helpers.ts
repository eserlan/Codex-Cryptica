import type { OneShotMaterialisePlanResult } from "#lib/services/generators/one-shot-materialise-types.js";
import { IncompleteMaterialisationRollbackError } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import type { PendingAdventureKind } from "#lib/services/seo/pending-adventure-handoff.js";

export const PENDING_ADVENTURE_PLAN_SYNC_THRESHOLD = 200;
export const PENDING_ADVENTURE_PLAN_DEBOUNCE_MS = 200;

export function formatPendingAdventureKindLabel(
  kind: PendingAdventureKind,
): string {
  switch (kind) {
    case "one-shot":
      return "One-shot adventure";
    case "adventure-scenario":
      return "Adventure scenario";
    case "adventure-json-v1":
      return "Adventure JSON v1";
  }
}

export function resolveRootRenameState(
  planResult: OneShotMaterialisePlanResult | undefined,
  renameEdited: boolean,
  noteRename: string,
): { hasRootCollision: boolean; showRootRename: boolean } {
  const decisions = planResult?.ok ? planResult.plan.matchDecisions : [];
  const rootMatch = decisions.find((entry) => entry.role === "root");
  const hasRootCollision =
    rootMatch?.status === "ambiguous-title" ||
    rootMatch?.status === "ambiguous-duplicate";
  return {
    hasRootCollision,
    showRootRename:
      hasRootCollision || renameEdited || noteRename.trim().length > 0,
  };
}

function formatIncompleteRollbackMessage(
  err: IncompleteMaterialisationRollbackError,
): string {
  const created = err.remainingCreatedIds.length;
  const labels = err.unrevertedLabelEntityIds.length;
  if (created === 0 && labels === 0) {
    return "Could not finish importing and rollback was incomplete; check the original vault for any remaining changes.";
  }
  const entryWord = created === 1 ? "entry" : "entries";
  const labelWord = labels === 1 ? "update" : "updates";
  return `Could not finish importing and rollback was incomplete: ${created} created ${entryWord} and ${labels} reused-entry label ${labelWord} may remain in the original vault.`;
}

export function formatPendingAdventureSaveError(
  err: unknown,
  spoilerShielded = false,
): string {
  if (err instanceof IncompleteMaterialisationRollbackError) {
    return formatIncompleteRollbackMessage(err);
  }
  const message = err instanceof Error ? err.message : String(err);
  if (!spoilerShielded) return message;
  if (/World changed|Active vault changed/i.test(message)) {
    return "World changed while importing this adventure. Please review and retry.";
  }
  if (/AbortError|aborted/i.test(message)) {
    return "Importing was cancelled before completion. No entries were kept.";
  }
  if (/another tab/i.test(message)) {
    return "This staged adventure is currently being imported in another tab. Please wait or refresh.";
  }
  if (/rollback/i.test(message)) {
    return message;
  }
  return "Could not import this adventure. Your staged draft is preserved; turn off the spoiler shield or retry.";
}
