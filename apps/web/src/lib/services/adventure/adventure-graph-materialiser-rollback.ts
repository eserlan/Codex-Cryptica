import type { VaultScopedEntityCommitResult } from "#lib/stores/vault/entity-persistence.js";
import {
  createVaultScopedDeleter,
  type VaultGatewayDeleteTarget,
} from "#lib/stores/vault/vault-scoped-delete.js";
import {
  IncompleteMaterialisationRollbackError,
  type AddedLabelRecord,
  type AdventureMaterialiserVaultGateway,
  type RevertLabelInVaultFn,
} from "./adventure-graph-materialiser-types";

export interface RollbackMaterialisationParams {
  gateway: AdventureMaterialiserVaultGateway;
  expectedVaultId: string | null;
  getActiveVaultId: () => string | null;
  createdEntityIds: readonly string[];
  knownPaths: ReadonlyMap<string, readonly string[]>;
  addedLabels: readonly AddedLabelRecord[];
  originalError: unknown;
  revertLabelInVault?: RevertLabelInVaultFn;
}

export interface LabelAttachContext {
  gateway: AdventureMaterialiserVaultGateway;
  expectedVaultId: string | null;
  getActiveVaultId: () => string | null;
  signal?: AbortSignal;
  beforeWrite?: () => void;
  addedLabels: AddedLabelRecord[];
}

export function assertSameVaultAndSignal(ctx: {
  expectedVaultId: string | null;
  getActiveVaultId: () => string | null;
  signal?: AbortSignal;
  beforeWrite?: () => void;
}): void {
  if (ctx.getActiveVaultId() !== ctx.expectedVaultId) {
    throw new Error(
      "Active vault changed while materialising adventure graph.",
    );
  }
  if (ctx.signal?.aborted) {
    throw (
      ctx.signal.reason ??
      new DOMException("Adventure materialisation aborted.", "AbortError")
    );
  }
  ctx.beforeWrite?.();
}

export function findMissingLabels(
  existingLabels: readonly string[] | undefined,
  candidateLabels: readonly string[],
): string[] {
  const seen = new Set(
    (existingLabels ?? []).map((l) => l.trim().toLowerCase()),
  );
  const missing: string[] = [];
  for (const label of candidateLabels) {
    const key = label.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    missing.push(label);
  }
  return missing;
}

function stripAddedLabels(
  existingLabels: readonly string[] | undefined,
  labelsToRemove: readonly string[],
): string[] {
  const removeSet = new Set(
    labelsToRemove.map((label) => label.trim().toLowerCase()),
  );
  return (existingLabels ?? []).filter(
    (label) => !removeSet.has(label.trim().toLowerCase()),
  );
}

function buildUpdatedLabelsCommit<T extends { labels?: string[] }>(
  live: T,
  nextLabels: string[],
) {
  const now = Date.now();
  return {
    ok: true as const,
    next: { ...live, labels: nextLabels, updatedAt: now, modifiedAt: now },
    patch: { labels: nextLabels },
  };
}

function recordCommittedLabels(
  ctx: LabelAttachContext,
  entityId: string,
  res: VaultScopedEntityCommitResult,
  committedLabels: string[],
): void {
  const writtenOnVault =
    res.status === "saved" ||
    (res.status === "ambiguous" && res.reason === "vault-changed");
  if (writtenOnVault && committedLabels.length > 0) {
    ctx.addedLabels.push({ entityId, labels: committedLabels });
  }
}

function isAttachCommitDone(res: VaultScopedEntityCommitResult): boolean {
  return (
    res.status === "saved" ||
    (res.status === "aborted" && res.reason === "already-present")
  );
}

async function attachLabelsConditionally(
  ctx: LabelAttachContext,
  entityId: string,
  labelsToAdd: readonly string[],
): Promise<"done" | "unavailable"> {
  const { commitEntityConditionally, getSpecificVaultHandle } = ctx.gateway;
  if (
    !commitEntityConditionally ||
    !getSpecificVaultHandle ||
    !ctx.expectedVaultId
  ) {
    return "unavailable";
  }
  assertSameVaultAndSignal(ctx);
  const vaultHandle = await getSpecificVaultHandle(ctx.expectedVaultId);
  assertSameVaultAndSignal(ctx);
  if (!vaultHandle) return "unavailable";

  let committedLabels: string[] = [];
  const res = await commitEntityConditionally({
    entityId,
    vaultId: ctx.expectedVaultId,
    vaultHandle,
    canCommit: () => {
      if (
        ctx.getActiveVaultId() !== ctx.expectedVaultId ||
        ctx.signal?.aborted
      ) {
        return false;
      }
      if (!ctx.beforeWrite) return true;
      try {
        ctx.beforeWrite();
        return true;
      } catch {
        return false;
      }
    },
    prepare: (live) => {
      const missing = findMissingLabels(live.labels, labelsToAdd);
      if (missing.length === 0) return { ok: false, reason: "already-present" };
      committedLabels = missing;
      return buildUpdatedLabelsCommit(live, [
        ...(live.labels ?? []),
        ...missing,
      ]);
    },
  });
  recordCommittedLabels(ctx, entityId, res, committedLabels);
  assertSameVaultAndSignal(ctx);
  if (isAttachCommitDone(res)) return "done";
  throw new Error(
    `Could not attach adventure label to reused entity "${entityId}" (${res.status}).`,
  );
}

function recordAppliedFallbackLabels(
  ctx: LabelAttachContext,
  entityId: string,
  candidates: readonly string[],
): void {
  const current = ctx.gateway.entities?.[entityId]?.labels;
  if (!current?.length) return;
  const present = new Set(current.map((l) => l.toLowerCase()));
  const applied = candidates.filter((l) => present.has(l.toLowerCase()));
  if (applied.length > 0) {
    ctx.addedLabels.push({ entityId, labels: applied });
  }
}

async function runFallbackLabelUpdate(
  ctx: LabelAttachContext,
  entityId: string,
  freshExisting: readonly string[],
  freshMissing: string[],
): Promise<void> {
  if (!ctx.gateway.updateEntity) {
    throw new Error(
      `Cannot attach adventure label to reused entity "${entityId}": gateway lacks updateEntity.`,
    );
  }
  let updated: boolean;
  try {
    updated = await ctx.gateway.updateEntity(entityId, {
      labels: [...freshExisting, ...freshMissing],
    });
  } catch (err) {
    recordAppliedFallbackLabels(ctx, entityId, freshMissing);
    throw err;
  }
  if (updated) ctx.addedLabels.push({ entityId, labels: freshMissing });
  else recordAppliedFallbackLabels(ctx, entityId, freshMissing);
  assertSameVaultAndSignal(ctx);
  if (!updated) {
    throw new Error(
      `Failed to attach adventure label to reused entity "${entityId}".`,
    );
  }
}

async function attachViaFallbackUpdate(
  ctx: LabelAttachContext,
  entityId: string,
  missing: readonly string[],
): Promise<string[]> {
  assertSameVaultAndSignal(ctx);
  const live = ctx.gateway.entities?.[entityId];
  if (!live) {
    throw new Error(`Reused entity "${entityId}" no longer exists in vault.`);
  }
  const freshExisting = live.labels ?? [];
  const freshMissing = findMissingLabels(freshExisting, missing);
  if (freshMissing.length === 0) return [];
  await runFallbackLabelUpdate(ctx, entityId, freshExisting, freshMissing);
  if (ctx.gateway.flushPendingSaves) {
    await ctx.gateway.flushPendingSaves();
    assertSameVaultAndSignal(ctx);
  }
  return freshMissing;
}

export async function attachLabelsToReusedEntities(
  ctx: LabelAttachContext,
  pendingLabels: ReadonlyMap<string, readonly string[]>,
): Promise<void> {
  for (const [entityId, candidateLabels] of pendingLabels) {
    const existing = ctx.gateway.entities?.[entityId]?.labels;
    const missing = findMissingLabels(existing, candidateLabels);
    if (missing.length === 0) continue;
    if ((await attachLabelsConditionally(ctx, entityId, missing)) === "done") {
      continue;
    }
    await attachViaFallbackUpdate(ctx, entityId, missing);
  }
}

async function deleteCreatedEntities(
  gateway: AdventureMaterialiserVaultGateway,
  expectedVaultId: string | null,
  getActiveVaultId: () => string | null,
  createdEntityIds: readonly string[],
  knownPaths: ReadonlyMap<string, readonly string[]>,
): Promise<{ remainingCreatedIds: string[]; error?: unknown }> {
  const uniqueIds = [...new Set(createdEntityIds)];
  if (uniqueIds.length === 0) return { remainingCreatedIds: [] };

  try {
    const deleter = createVaultScopedDeleter(
      gateway as VaultGatewayDeleteTarget,
      getActiveVaultId,
      knownPaths,
    );
    if (deleter && expectedVaultId) {
      const res = await deleter(expectedVaultId, uniqueIds);
      return { remainingCreatedIds: [...res.failedIds, ...res.cancelledIds] };
    }
    if (getActiveVaultId() === expectedVaultId) {
      const res = await gateway.bulkDelete(
        uniqueIds,
        expectedVaultId ?? undefined,
      );
      return { remainingCreatedIds: [...res.failedIds, ...res.cancelledIds] };
    }
    return { remainingCreatedIds: uniqueIds };
  } catch (error) {
    return { remainingCreatedIds: uniqueIds, error };
  }
}

function isConditionalRevertDone(res: VaultScopedEntityCommitResult): boolean {
  return (
    res.status === "saved" ||
    (res.status === "aborted" &&
      (res.reason === "already-absent" || res.reason === "missing"))
  );
}

async function revertViaConditionalCommit(
  gateway: AdventureMaterialiserVaultGateway,
  expectedVaultId: string,
  getActiveVaultId: () => string | null,
  entityId: string,
  labels: readonly string[],
): Promise<"done" | "unavailable" | "failed"> {
  if (!gateway.commitEntityConditionally || !gateway.getSpecificVaultHandle) {
    return "unavailable";
  }
  const vaultHandle = await gateway.getSpecificVaultHandle(expectedVaultId);
  if (getActiveVaultId() !== expectedVaultId) return "failed";
  if (!vaultHandle) return "unavailable";

  const commitRes = await gateway.commitEntityConditionally({
    entityId,
    vaultId: expectedVaultId,
    vaultHandle,
    canCommit: () => getActiveVaultId() === expectedVaultId,
    prepare: (live) => {
      const nextLabels = stripAddedLabels(live.labels, labels);
      if (nextLabels.length === (live.labels ?? []).length) {
        return { ok: false, reason: "already-absent" };
      }
      return buildUpdatedLabelsCommit(live, nextLabels);
    },
  });
  return isConditionalRevertDone(commitRes) ? "done" : "failed";
}

async function flushIfSameVault(
  gateway: AdventureMaterialiserVaultGateway,
  expectedVaultId: string | null,
  getActiveVaultId: () => string | null,
): Promise<void> {
  if (gateway.flushPendingSaves && getActiveVaultId() === expectedVaultId) {
    await gateway.flushPendingSaves();
  }
}

async function revertViaUpdate(
  gateway: AdventureMaterialiserVaultGateway,
  expectedVaultId: string | null,
  getActiveVaultId: () => string | null,
  entityId: string,
  labels: readonly string[],
): Promise<boolean> {
  if (getActiveVaultId() !== expectedVaultId) return false;
  const live = gateway.entities?.[entityId];
  if (!gateway.updateEntity || !live) return false;
  const nextLabels = stripAddedLabels(live.labels, labels);
  if (nextLabels.length === (live.labels ?? []).length) return true;
  if (getActiveVaultId() !== expectedVaultId) return false;
  const updated = await gateway.updateEntity(entityId, { labels: nextLabels });
  if (!updated) return false;
  await flushIfSameVault(gateway, expectedVaultId, getActiveVaultId);
  return true;
}

async function revertViaRemoveLabel(
  gateway: AdventureMaterialiserVaultGateway,
  expectedVaultId: string | null,
  getActiveVaultId: () => string | null,
  entityId: string,
  labels: readonly string[],
): Promise<boolean> {
  if (!gateway.removeLabel) return false;
  for (const label of labels) {
    if (getActiveVaultId() !== expectedVaultId) return false;
    if ((await gateway.removeLabel(entityId, label)) === false) return false;
  }
  await flushIfSameVault(gateway, expectedVaultId, getActiveVaultId);
  return true;
}

async function revertActiveVaultEntityLabels(
  gateway: AdventureMaterialiserVaultGateway,
  expectedVaultId: string | null,
  getActiveVaultId: () => string | null,
  record: AddedLabelRecord,
): Promise<boolean> {
  if (expectedVaultId) {
    const conditional = await revertViaConditionalCommit(
      gateway,
      expectedVaultId,
      getActiveVaultId,
      record.entityId,
      record.labels,
    );
    if (conditional !== "unavailable") return conditional === "done";
  }
  if (getActiveVaultId() !== expectedVaultId) return false;
  if (gateway.updateEntity && gateway.entities?.[record.entityId]) {
    return revertViaUpdate(
      gateway,
      expectedVaultId,
      getActiveVaultId,
      record.entityId,
      record.labels,
    );
  }
  return revertViaRemoveLabel(
    gateway,
    expectedVaultId,
    getActiveVaultId,
    record.entityId,
    record.labels,
  );
}

async function revertSingleEntityLabels(
  params: RollbackMaterialisationParams,
  record: AddedLabelRecord,
): Promise<boolean> {
  const { gateway, expectedVaultId, getActiveVaultId, revertLabelInVault } =
    params;
  if (record.labels.length === 0) return true;
  if (revertLabelInVault) {
    return revertLabelInVault(
      expectedVaultId ?? "",
      record.entityId,
      record.labels,
    );
  }
  if (getActiveVaultId() !== expectedVaultId) return false;
  return revertActiveVaultEntityLabels(
    gateway,
    expectedVaultId,
    getActiveVaultId,
    record,
  );
}

async function revertAddedLabels(
  params: RollbackMaterialisationParams,
): Promise<{ unrevertedLabelEntityIds: string[]; error?: unknown }> {
  const unrevertedLabelEntityIds: string[] = [];
  let firstError: unknown;
  for (const record of params.addedLabels) {
    try {
      const ok = await revertSingleEntityLabels(params, record);
      if (!ok) unrevertedLabelEntityIds.push(record.entityId);
    } catch (err) {
      unrevertedLabelEntityIds.push(record.entityId);
      if (firstError === undefined) firstError = err;
    }
  }
  return {
    unrevertedLabelEntityIds: [...new Set(unrevertedLabelEntityIds)],
    error: firstError,
  };
}

/**
 * Rolls back all created entities (vault-scoped via `createVaultScopedDeleter`)
 * and reverts only the adventure labels added to reused entities during this run.
 */
export async function rollbackMaterialisation(
  params: RollbackMaterialisationParams,
): Promise<never> {
  const deleteOutcome = await deleteCreatedEntities(
    params.gateway,
    params.expectedVaultId,
    params.getActiveVaultId,
    params.createdEntityIds,
    params.knownPaths,
  );
  const labelOutcome = await revertAddedLabels(params);
  const cleanupError = deleteOutcome.error ?? labelOutcome.error;

  if (
    deleteOutcome.remainingCreatedIds.length > 0 ||
    labelOutcome.unrevertedLabelEntityIds.length > 0 ||
    cleanupError !== undefined
  ) {
    throw new IncompleteMaterialisationRollbackError({
      message:
        "Adventure graph materialisation failed and rollback could not restore every record.",
      expectedVaultId: params.expectedVaultId,
      remainingCreatedIds: deleteOutcome.remainingCreatedIds,
      unrevertedLabelEntityIds: labelOutcome.unrevertedLabelEntityIds,
      cause: cleanupError ?? params.originalError,
    });
  }

  throw params.originalError;
}
