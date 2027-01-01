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
import {
  buildOneShotEntityIndex,
  buildOneShotSavePlan,
  type OneShotEntityDraft,
  type OneShotExistingEntityRef,
  type OneShotPlanItem,
  type OneShotSavePlan,
} from "generator-engine/one-shot-save";
import {
  createVaultScopedDeleter,
  type VaultGatewayDeleteTarget,
} from "#lib/stores/vault/vault-scoped-delete.js";
import {
  applyVisibilityLabels,
  assertNotAborted,
  createdEntityId,
  rollbackCreatedEntities,
  type MultiEntityVaultGateway,
} from "./vault-save-helpers";
import {
  applyOneShotChoices,
  getMatchedCreateRenameError,
  type OneShotSaveChoices,
} from "./one-shot-save-choices";

export {
  applyOneShotChoices,
  getMatchedCreateRenameError,
  type OneShotSaveChoices,
};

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

type LegacyOneShotVaultLike = {
  activeVaultId?: string | null;
  entities?: Record<
    string,
    {
      id?: string;
      title: string;
      type?: string;
      aliases?: readonly string[];
      visibility?: "visible" | "hidden";
      _path?: string | string[];
    }
  >;
  createEntity: (
    type: "note" | "character" | "location",
    title: string,
    data: Parameters<OneShotVaultGateway["createEntity"]>[2],
  ) => Promise<string | { id: string }>;
  addConnection: (
    src: string,
    tgt: string,
    rel: string,
    label?: string,
  ) => Promise<unknown>;
  bulkDelete: (
    ids: string[],
    expectedVaultId?: string,
  ) => Promise<{ failedIds: string[]; cancelledIds: string[] }>;
  deleteInVault?: VaultGatewayDeleteTarget["deleteInVault"];
  getSpecificVaultHandle?: VaultGatewayDeleteTarget["getSpecificVaultHandle"];
};

function toOneShotVaultGateway(
  vault: LegacyOneShotVaultLike,
  getActiveVaultId: () => string | null,
  expectedVaultId?: string | null,
): OneShotVaultGateway {
  const knownPaths = new Map<string, readonly string[]>();
  const deleteInVault = createVaultScopedDeleter(
    vault as VaultGatewayDeleteTarget,
    getActiveVaultId,
    knownPaths,
  );
  return {
    get activeVaultId() {
      return vault.activeVaultId;
    },
    createEntity: async (type, title, data) => {
      const created = await vault.createEntity(type, title, data);
      const id = createdEntityId(created);
      const rawPath =
        expectedVaultId && getActiveVaultId() === expectedVaultId
          ? vault.entities?.[id]?._path
          : undefined;
      if (rawPath) {
        knownPaths.set(id, Array.isArray(rawPath) ? rawPath : [rawPath]);
      }
      return created;
    },
    addConnection: (src, tgt, rel, label) =>
      vault.addConnection(src, tgt, rel, label),
    bulkDelete: (ids) =>
      expectedVaultId
        ? vault.bulkDelete(ids, expectedVaultId)
        : vault.bulkDelete(ids),
    ...(deleteInVault ? { deleteInVault } : {}),
  };
}

export async function persistOneShotDraftToVault(
  oneShot: OneShotAdventure,
  vault: LegacyOneShotVaultLike,
  choices: OneShotSaveChoices,
  source: { entityId: string; entityType: string } | undefined,
  getActiveVaultId: () => string | null,
  requestVaultId: string | null | undefined,
  persist: typeof saveOneShotToVault = saveOneShotToVault,
): Promise<OneShotVaultSaveResult> {
  const existingEntities = toOneShotExistingEntities(vault.entities ?? {});
  const plan = buildOneShotSavePlan(oneShot, {
    existingEntities,
    entityIndex: buildOneShotEntityIndex(existingEntities),
    source,
  });
  return persist(
    plan,
    toOneShotVaultGateway(vault, getActiveVaultId, requestVaultId),
    choices,
  );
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
      expectedVaultId,
    );
  }
}
