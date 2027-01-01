/**
 * Pure one-shot save choice resolution and rename validation.
 *
 * Shared by the save-step UI and the transactional vault saver so invalid
 * matched-item "create new (rename)" titles fail identically in both layers.
 */

import type {
  OneShotEntityDraft,
  OneShotMatchAction,
  OneShotMatchedEntityItem,
  OneShotPlanItem,
  OneShotSavePlan,
} from "generator-engine/one-shot-save";
import { applyVisibilityLabels, renameOccurrences } from "./vault-save-helpers";

export interface OneShotSaveChoices {
  noteTitle?: string;
  gmOnly?: boolean;
  packageId?: string | null;
  parentId?: string | null;
  confirmedReuse?: Record<string, string>;
  renames?: Record<string, string>;
  createTicks?: Record<string, boolean>;
  matchActions?: Record<string, OneShotMatchAction>;
  relationLabels?: Record<string, string>;
  sourceTicked?: boolean;
  sourceLabel?: string;
  requestVaultId?: string | null;
  getActiveVaultId?: () => string | null;
  signal?: AbortSignal;
}

function normalizeTitle(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Validate the replacement title for a matched entity switched to "create".
 * Returns a plain user-facing error message when blank or matching the existing
 * entry's title or any alias (case-insensitive, trimmed), or `null` if valid.
 */
export function getMatchedCreateRenameError(
  item: OneShotMatchedEntityItem,
  rawRename: string | undefined,
): string | null {
  const trimmed = (rawRename ?? "").trim();
  if (!trimmed) {
    return `Enter a new name for "${item.entityTitle}" before creating a copy.`;
  }
  const normalized = normalizeTitle(trimmed);
  const existingNames = new Set<string>(
    [item.entityTitle, ...(item.entityAliases ?? [])]
      .map(normalizeTitle)
      .filter(Boolean),
  );
  if (existingNames.has(normalized)) {
    const label = item.entityAliases?.length
      ? `"${item.entityTitle}" or its aliases`
      : `"${item.entityTitle}"`;
    return `Choose a name different from ${label}.`;
  }
  return null;
}

function applyRenames(
  text: string,
  renames: ReadonlyArray<readonly [string, string]>,
): string {
  let result = text;
  for (const [from, to] of renames) {
    result = renameOccurrences(result, from, to);
  }
  return result;
}

function resolveDraftVisibility(
  draft: OneShotEntityDraft,
  gmOnly: boolean,
): { visibility: "visible" | "hidden"; labels: string[] } {
  const isAntagonist = draft.labels.includes("antagonist");
  const visibility: "visible" | "hidden" = isAntagonist
    ? gmOnly
      ? "hidden"
      : "visible"
    : draft.visibility;
  return {
    visibility,
    labels: applyVisibilityLabels(draft.labels, visibility),
  };
}

function resolveCreatePlanItem(
  item: Extract<OneShotPlanItem, { kind: "create" }>,
  choices: OneShotSaveChoices,
  gmOnly: boolean,
  relationLabel: string,
  renamePairs: Array<[string, string]>,
): OneShotPlanItem {
  const ticked = choices.createTicks?.[item.itemId] ?? item.ticked;
  const nextTitle = choices.renames?.[item.itemId]?.trim() || item.draft.title;
  if (ticked && nextTitle !== item.draft.title) {
    renamePairs.push([item.draft.title, nextTitle]);
  }
  const vis = resolveDraftVisibility(item.draft, gmOnly);
  return {
    ...item,
    ticked,
    relationLabel,
    draft: {
      ...item.draft,
      title: nextTitle,
      visibility: vis.visibility,
      labels: vis.labels,
    },
  };
}

function resolveMatchedPlanItem(
  item: OneShotMatchedEntityItem,
  choices: OneShotSaveChoices,
  gmOnly: boolean,
  relationLabel: string,
  renamePairs: Array<[string, string]>,
): OneShotPlanItem {
  const action = choices.matchActions?.[item.itemId] ?? item.action;
  if (!item.createDraft) {
    return { ...item, action, relationLabel };
  }
  let nextTitle = item.createDraft.title;
  if (action === "create") {
    const renameError = getMatchedCreateRenameError(
      item,
      choices.renames?.[item.itemId],
    );
    if (renameError) {
      throw new Error(renameError);
    }
    nextTitle = choices.renames![item.itemId]!.trim();
    if (nextTitle !== item.createDraft.title) {
      renamePairs.push([item.createDraft.title, nextTitle]);
    }
  }
  const vis = resolveDraftVisibility(item.createDraft, gmOnly);
  return {
    ...item,
    action,
    relationLabel,
    createDraft: {
      ...item.createDraft,
      title: nextTitle,
      visibility: vis.visibility,
      labels: vis.labels,
    },
  };
}

function resolvePlanItem(
  item: OneShotPlanItem,
  choices: OneShotSaveChoices,
  gmOnly: boolean,
  renamePairs: Array<[string, string]>,
): OneShotPlanItem {
  const relationLabel =
    choices.relationLabels?.[item.itemId]?.trim() || item.relationLabel;
  return item.kind === "create"
    ? resolveCreatePlanItem(item, choices, gmOnly, relationLabel, renamePairs)
    : resolveMatchedPlanItem(item, choices, gmOnly, relationLabel, renamePairs);
}

function resolveMentionItem(
  item: OneShotMatchedEntityItem,
  choices: OneShotSaveChoices,
): OneShotMatchedEntityItem {
  const requested = choices.matchActions?.[item.itemId];
  const action: OneShotMatchAction =
    requested === "skip" ? "skip" : item.action;
  const relationLabel =
    choices.relationLabels?.[item.itemId]?.trim() || item.relationLabel;
  return { ...item, action, relationLabel };
}

export function applyOneShotChoices(
  plan: OneShotSavePlan,
  choices: OneShotSaveChoices,
): OneShotSavePlan {
  const gmOnly = choices.gmOnly ?? plan.note.gmOnly;
  const noteVisibility: "visible" | "hidden" = gmOnly ? "hidden" : "visible";
  const nextNoteTitle =
    choices.noteTitle?.trim() ||
    choices.renames?.note?.trim() ||
    plan.note.title;

  const renamePairs: Array<[string, string]> = [];
  if (nextNoteTitle !== plan.note.title) {
    renamePairs.push([plan.note.title, nextNoteTitle]);
  }

  const npcs = plan.npcs.map((item) =>
    resolvePlanItem(item, choices, gmOnly, renamePairs),
  );
  const locations = plan.locations.map((item) =>
    resolvePlanItem(item, choices, gmOnly, renamePairs),
  );
  const mentions = plan.mentions.map((item) =>
    resolveMentionItem(item, choices),
  );

  return {
    note: {
      ...plan.note,
      title: nextNoteTitle,
      content: applyRenames(plan.note.content, renamePairs),
      lore: applyRenames(plan.note.lore, renamePairs),
      gmOnly,
      visibility: noteVisibility,
      labels: applyVisibilityLabels(plan.note.labels, noteVisibility),
    },
    source: plan.source
      ? {
          ...plan.source,
          ticked: choices.sourceTicked ?? plan.source.ticked,
          label: choices.sourceLabel?.trim() || plan.source.label,
        }
      : undefined,
    npcs,
    locations,
    mentions,
  };
}

function indexPlanItems(plan: OneShotSavePlan): Map<string, OneShotPlanItem> {
  const items = new Map<string, OneShotPlanItem>();
  for (const item of plan.npcs) items.set(item.itemId, item);
  for (const item of plan.locations) items.set(item.itemId, item);
  for (const mention of plan.mentions) items.set(mention.itemId, mention);
  return items;
}

function isSamePlanItem(
  prevItem: OneShotPlanItem | undefined,
  freshItem: OneShotPlanItem | undefined,
): boolean {
  if (!prevItem || !freshItem || prevItem.kind !== freshItem.kind) {
    return false;
  }
  if (prevItem.kind === "match" && freshItem.kind === "match") {
    return prevItem.entityId === freshItem.entityId;
  }
  return true;
}

function filterRecordByItemIds<T>(
  record: Record<string, T> | undefined,
  keep: (itemId: string) => boolean,
): Record<string, T> | undefined {
  if (!record) return undefined;
  const filtered: Record<string, T> = {};
  for (const [itemId, value] of Object.entries(record)) {
    if (keep(itemId)) {
      filtered[itemId] = value;
    }
  }
  return filtered;
}

/**
 * Reconcile UI save choices collected against `prevPlan` with a `freshPlan`
 * flushed when saving before the plan debounce completes.
 */
export function reconcileOneShotChoices(
  choices: OneShotSaveChoices,
  prevPlan: OneShotSavePlan,
  freshPlan: OneShotSavePlan,
): OneShotSaveChoices {
  const resetNoteTitle =
    !freshPlan.note.collision ||
    freshPlan.note.collision !== prevPlan.note.collision ||
    freshPlan.note.title !== prevPlan.note.title;

  const prevItems = indexPlanItems(prevPlan);
  const freshItems = indexPlanItems(freshPlan);
  const isValidItem = (itemId: string) =>
    isSamePlanItem(prevItems.get(itemId), freshItems.get(itemId));

  const matchActions = filterRecordByItemIds(
    choices.matchActions,
    (itemId) => isValidItem(itemId) && freshItems.get(itemId)?.kind === "match",
  );
  const createTicks = filterRecordByItemIds(
    choices.createTicks,
    (itemId) =>
      isValidItem(itemId) && freshItems.get(itemId)?.kind === "create",
  );
  const renames = filterRecordByItemIds(choices.renames, (itemId) =>
    itemId === "note" ? !resetNoteTitle : isValidItem(itemId),
  );
  const relationLabels = filterRecordByItemIds(
    choices.relationLabels,
    isValidItem,
  );

  const reconciled: OneShotSaveChoices = {
    ...choices,
    noteTitle: resetNoteTitle ? freshPlan.note.title : choices.noteTitle,
    ...(matchActions ? { matchActions } : {}),
    ...(createTicks ? { createTicks } : {}),
    ...(renames ? { renames } : {}),
    ...(relationLabels ? { relationLabels } : {}),
  };
  if (!freshPlan.source) {
    delete reconciled.sourceTicked;
    delete reconciled.sourceLabel;
  }
  return reconciled;
}
