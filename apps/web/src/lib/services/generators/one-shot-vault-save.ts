/**
 * One-Shot Adventure Builder (#6791) — transactional in-app vault save.
 *
 * Applies the user's review/save choices to the pure save plan, verifies the
 * active campaign matches `requestVaultId` before writing anything, keeps GM-only
 * material out of player-facing fields, links matched existing entities without
 * mutating them, and rolls back created entities on any failure or abort.
 */

import { oneShotToOutput } from "generator-engine/public-one-shot";
import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import type {
  OneShotEntityDraft,
  OneShotExistingEntityRef,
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

/** Return an updated draft whose title, summary, content and lore stay synced with an edited OneShotAdventure. */
export function applyOneShotDraftUpdate(
  draft: GeneratedDraft,
  next: OneShotAdventure,
): GeneratedDraft {
  const out = oneShotToOutput(next);
  return {
    ...draft,
    title: next.title,
    summary: out.summary ?? "",
    content: out.content,
    lore: out.lore ?? "",
    oneShot: next,
  };
}

/** Build lightweight entity references for one-shot exact-match reuse planning. */
export function toOneShotExistingEntities(
  entities: Record<
    string,
    {
      id?: string;
      title: string;
      type?: string;
      aliases?: readonly string[];
      visibility?: "visible" | "hidden";
    }
  >,
): OneShotExistingEntityRef[] {
  return Object.entries(entities).map(([id, entity]) => ({
    id: entity.id ?? id,
    title: entity.title,
    type: entity.type ?? "note",
    ...(entity.aliases?.length ? { aliases: entity.aliases } : {}),
    ...(entity.visibility ? { visibility: entity.visibility } : {}),
  }));
}

export function resolveOneShotSource(context: {
  magicSystemSource?: { entityId: string; entityType: string };
  workflow: { sourceEntityId: string | null };
  businessSource?: { entityType: string };
}) {
  if (context.magicSystemSource) return context.magicSystemSource;
  if (!context.workflow.sourceEntityId) return undefined;
  return {
    entityId: context.workflow.sourceEntityId,
    entityType: context.businessSource?.entityType ?? "note",
  };
}

export function buildOneShotPersistChoices(
  choices: OneShotSaveChoices | undefined,
  createRelationship: boolean,
  hasSource: boolean,
  requestVaultId: string | null | undefined,
  getActiveVaultId: () => string | null,
): OneShotSaveChoices {
  return {
    ...choices,
    ...(choices?.sourceTicked === undefined && hasSource
      ? { sourceTicked: createRelationship }
      : {}),
    ...(requestVaultId !== undefined
      ? { requestVaultId, getActiveVaultId }
      : {}),
  };
}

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

function getActiveVaultId(
  vault: OneShotVaultGateway,
  choices: OneShotSaveChoices,
): string | null {
  return (
    (choices.getActiveVaultId
      ? choices.getActiveVaultId()
      : vault.activeVaultId) ?? null
  );
}

function resolveExpectedVaultId(
  vault: OneShotVaultGateway,
  choices: OneShotSaveChoices,
): string | null {
  return choices.requestVaultId !== undefined
    ? (choices.requestVaultId ?? null)
    : getActiveVaultId(vault, choices);
}

function isSameVault(
  expectedVaultId: string | null,
  vault: OneShotVaultGateway,
  choices: OneShotSaveChoices,
): boolean {
  return getActiveVaultId(vault, choices) === expectedVaultId;
}

function assertSameVault(
  expectedVaultId: string | null,
  vault: OneShotVaultGateway,
  choices: OneShotSaveChoices,
): void {
  if (!isSameVault(expectedVaultId, vault, choices)) {
    throw new Error(
      "World changed while saving this one-shot. Please review and retry.",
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
  choices: OneShotSaveChoices;
  expectedVaultId: string | null;
  noteId: string;
  created: string[];
  linkedSet: Set<string>;
  signal?: AbortSignal;
}

async function addVaultConnection(
  ctx: OneShotSaveContext,
  targetId: string,
  relationLabel: string,
): Promise<void> {
  assertSameVault(ctx.expectedVaultId, ctx.vault, ctx.choices);
  assertNotAborted(ctx.signal);
  const linked = await ctx.vault.addConnection(
    ctx.noteId,
    targetId,
    relationLabel,
  );
  assertSameVault(ctx.expectedVaultId, ctx.vault, ctx.choices);
  assertNotAborted(ctx.signal);
  if (linked === false) {
    throw new Error(
      `Could not link entity "${targetId}" to the saved one-shot note.`,
    );
  }
}

async function linkExistingEntity(
  ctx: OneShotSaveContext,
  targetId: string,
  relationLabel: string,
): Promise<void> {
  if (!targetId || targetId === ctx.noteId || ctx.linkedSet.has(targetId)) {
    return;
  }
  await addVaultConnection(ctx, targetId, relationLabel);
  ctx.linkedSet.add(targetId);
}

async function createAndLinkEntity(
  ctx: OneShotSaveContext,
  draft: OneShotEntityDraft,
  relationLabel: string,
): Promise<string> {
  assertSameVault(ctx.expectedVaultId, ctx.vault, ctx.choices);
  assertNotAborted(ctx.signal);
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
  assertSameVault(ctx.expectedVaultId, ctx.vault, ctx.choices);
  assertNotAborted(ctx.signal);
  await addVaultConnection(ctx, id, relationLabel);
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
  const expectedVaultId = resolveExpectedVaultId(vault, choices);
  assertSameVault(expectedVaultId, vault, choices);
  assertNotAborted(choices.signal);

  const resolved = applyOneShotChoices(plan, choices);
  const created: string[] = [];

  try {
    assertSameVault(expectedVaultId, vault, choices);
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
    assertSameVault(expectedVaultId, vault, choices);
    assertNotAborted(choices.signal);

    const ctx: OneShotSaveContext = {
      vault,
      choices,
      expectedVaultId,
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
      () => isSameVault(expectedVaultId, vault, choices),
    );
  }
}
