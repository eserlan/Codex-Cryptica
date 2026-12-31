/**
 * One-Shot Adventure Builder (#6791) — transactional in-app vault save.
 *
 * Applies the user's review/save choices to the pure save plan, verifies the
 * active campaign matches `requestVaultId` before writing anything, keeps GM-only
 * material out of player-facing fields, links matched existing entities without
 * mutating them, and rolls back created entities on any failure or abort.
 */

import type {
  OneShotEntityDraft,
  OneShotMatchAction,
  OneShotMatchedEntityItem,
  OneShotPlanItem,
  OneShotSavePlan,
} from "generator-engine/one-shot-save";
import {
  applyVisibilityLabels,
  assertNotAborted,
  createdEntityId,
  renameOccurrences,
  rollbackCreatedEntities,
  type MultiEntityVaultGateway,
} from "./vault-save-helpers";

export type OneShotVaultGateway = MultiEntityVaultGateway<
  "note" | "character" | "location"
> & {
  activeVaultId?: string | null;
};

export interface OneShotSaveChoices {
  noteTitle?: string;
  gmOnly?: boolean;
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

export interface OneShotVaultSaveResult {
  noteId: string;
  createdNpcIds: Record<string, string>;
  createdLocationIds: Record<string, string>;
  linkedEntityIds: string[];
}

const INCOMPLETE_ONE_SHOT_ROLLBACK =
  "One-shot save failed and rollback was incomplete; one or more created records may remain in the vault.";

function assertVaultUnchanged(
  vault: OneShotVaultGateway,
  choices: OneShotSaveChoices,
): void {
  if (choices.requestVaultId === undefined) return;
  const currentVaultId =
    (choices.getActiveVaultId
      ? choices.getActiveVaultId()
      : vault.activeVaultId) ?? null;
  if (currentVaultId !== (choices.requestVaultId ?? null)) {
    throw new Error(
      "World changed before saving this one-shot. Please review and retry.",
    );
  }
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
  const nextTitle =
    choices.renames?.[item.itemId]?.trim() || item.createDraft.title;
  if (action === "create" && nextTitle !== item.createDraft.title) {
    renamePairs.push([item.createDraft.title, nextTitle]);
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

interface OneShotSaveContext {
  vault: OneShotVaultGateway;
  noteId: string;
  created: string[];
  linkedSet: Set<string>;
  signal?: AbortSignal;
}

async function linkExistingEntity(
  ctx: OneShotSaveContext,
  targetId: string,
  relationLabel: string,
): Promise<void> {
  if (!targetId || targetId === ctx.noteId || ctx.linkedSet.has(targetId)) {
    return;
  }
  await ctx.vault.addConnection(ctx.noteId, targetId, relationLabel);
  ctx.linkedSet.add(targetId);
  assertNotAborted(ctx.signal);
}

async function createAndLinkEntity(
  ctx: OneShotSaveContext,
  draft: OneShotEntityDraft,
  relationLabel: string,
): Promise<string> {
  const id = createdEntityId(
    await ctx.vault.createEntity(
      draft.type as "character" | "location",
      draft.title,
      {
        content: draft.content,
        lore: draft.lore,
        labels: applyVisibilityLabels(draft.labels, draft.visibility),
        status: "active",
        visibility: draft.visibility,
      },
    ),
  );
  ctx.created.push(id);
  assertNotAborted(ctx.signal);
  await ctx.vault.addConnection(ctx.noteId, id, relationLabel);
  assertNotAborted(ctx.signal);
  return id;
}

async function persistPlanItems(
  ctx: OneShotSaveContext,
  items: readonly OneShotPlanItem[],
  createdMap: Record<string, string>,
): Promise<void> {
  for (const item of items) {
    if (item.kind === "match") {
      if (item.action === "skip") continue;
      if (item.action === "link") {
        await linkExistingEntity(ctx, item.entityId, item.relationLabel);
        continue;
      }
      if (item.createDraft) {
        createdMap[item.itemId] = await createAndLinkEntity(
          ctx,
          item.createDraft,
          item.relationLabel,
        );
      }
      continue;
    }
    if (!item.ticked) continue;
    createdMap[item.itemId] = await createAndLinkEntity(
      ctx,
      item.draft,
      item.relationLabel,
    );
  }
}

export async function saveOneShotToVault(
  plan: OneShotSavePlan,
  vault: OneShotVaultGateway,
  choices: OneShotSaveChoices = {},
): Promise<OneShotVaultSaveResult> {
  assertVaultUnchanged(vault, choices);
  assertNotAborted(choices.signal);

  const resolved = applyOneShotChoices(plan, choices);
  const created: string[] = [];

  try {
    const noteId = createdEntityId(
      await vault.createEntity("note", resolved.note.title, {
        kind: resolved.note.kind,
        content: resolved.note.content,
        lore: resolved.note.lore,
        labels: resolved.note.labels,
        status: "active",
        visibility: resolved.note.visibility,
      }),
    );
    created.push(noteId);
    assertNotAborted(choices.signal);

    const ctx: OneShotSaveContext = {
      vault,
      noteId,
      created,
      linkedSet: new Set<string>(),
      signal: choices.signal,
    };

    if (resolved.source?.ticked) {
      await linkExistingEntity(
        ctx,
        resolved.source.entityId,
        resolved.source.label,
      );
    }

    const createdNpcIds: Record<string, string> = {};
    const createdLocationIds: Record<string, string> = {};
    await persistPlanItems(ctx, resolved.npcs, createdNpcIds);
    await persistPlanItems(ctx, resolved.locations, createdLocationIds);

    for (const mention of resolved.mentions) {
      if (mention.action === "skip") continue;
      await linkExistingEntity(ctx, mention.entityId, mention.relationLabel);
    }

    return {
      noteId,
      createdNpcIds,
      createdLocationIds,
      linkedEntityIds: [...ctx.linkedSet],
    };
  } catch (err) {
    return rollbackCreatedEntities(
      vault,
      created,
      err,
      "one-shot save",
      INCOMPLETE_ONE_SHOT_ROLLBACK,
    );
  }
}
