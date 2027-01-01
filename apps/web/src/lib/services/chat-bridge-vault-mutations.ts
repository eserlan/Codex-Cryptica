import {
  normalizeEntityAliases,
  normalizeEntityLabels,
  type RequestEnvelope,
} from "schema";
import {
  applyAliasMutation,
  applyLabelMutation,
  validateMoveDestination,
  normalizeParentId,
  planTitleRenameAliases,
  revisionOf,
  toSharedNote,
  verifyScopedRevision,
  wouldCreateCycle,
  type CommitAliases,
  type CommitLabels,
  type CommitMove,
  type CommitNote,
  type MoveEditResult,
} from "chat-bridge-engine";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import {
  DEFAULT_VAULT_WRITE_LOCK_TIMEOUT_MS,
  isVaultWriteLockTimeoutError,
  withVaultWriteLock,
} from "./chat-bridge-vault-lock";
import {
  type InactiveVaultErrorCode,
  type InactiveVaultAccessDeps,
} from "./chat-bridge-vault-types";
import { toVaultEntry } from "./chat-bridge-vault-entity";
import {
  resolveInactiveVaultHandle,
  resolveDb,
} from "./chat-bridge-vault-storage";
import { locateAndReadOpfsEntity } from "./chat-bridge-vault-read";
import { listInactiveVaultEntities } from "./chat-bridge-vault-list";
import { persistInactiveEntityWrite } from "./chat-bridge-vault-persistence";

export async function runLockedVaultMutation<T>(
  vaultId: string,
  deps: InactiveVaultAccessDeps,
  envelope: RequestEnvelope,
  onError: (code: InactiveVaultErrorCode) => T,
  task: (vaultDir: FileSystemDirectoryHandle) => Promise<T>,
): Promise<T> {
  try {
    return await withVaultWriteLock(
      vaultId,
      async () => {
        if (await deps.isAiDisabled()) return onError("ai_disabled");
        if (!(await deps.isGrantValid(envelope)))
          return onError("grant_revoked");
        const record = await deps.getVaultRecord(vaultId);
        if (!record) return onError("vault_deleted");
        const handleResult = await resolveInactiveVaultHandle(
          deps.getOpfsRoot,
          vaultId,
        );
        if (!handleResult.ok) return onError(handleResult.errorCode);
        return await task(handleResult.value);
      },
      {
        timeoutMs: deps.lockTimeoutMs ?? DEFAULT_VAULT_WRITE_LOCK_TIMEOUT_MS,
        locks: deps.locks,
      },
    );
  } catch (err) {
    if (isVaultWriteLockTimeoutError(err)) return onError("lock_timeout");
    return onError("unavailable");
  }
}

async function verifyLiveRevision(
  vaultId: string,
  live: LocalEntity,
  presentedRevision: string,
): Promise<boolean> {
  const note = toSharedNote(
    toVaultEntry(live),
    { content: live.content ?? "", lore: live.lore ?? "" },
    false,
  );
  return verifyScopedRevision({
    presented: presentedRevision,
    vaultId,
    expectedContentSha256: await revisionOf(note),
    allowLegacyV1: false,
  });
}

type MutationFailure = "unavailable" | "editing" | "missing" | "conflict";

async function runEntityMutation<T>(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
  entityId: string,
  edit: { expectedVaultId?: string; revision: string },
  current: () => boolean,
  onError: (failure: MutationFailure) => T,
  task: (vaultDir: FileSystemDirectoryHandle, live: LocalEntity) => Promise<T>,
): Promise<T> {
  const vaultId = envelope.vaultId;
  if (!current()) return onError("unavailable");
  if (edit.expectedVaultId !== undefined && edit.expectedVaultId !== vaultId) {
    return onError("unavailable");
  }
  if (deps.isEntityEditing?.(vaultId, entityId)) return onError("editing");
  return runLockedVaultMutation(
    vaultId,
    deps,
    envelope,
    () => onError("unavailable"),
    async (vaultDir) => {
      if (!current()) return onError("unavailable");
      if (deps.isEntityEditing?.(vaultId, entityId)) return onError("editing");
      const live = await locateAndReadOpfsEntity(
        vaultDir,
        vaultId,
        entityId,
        resolveDb(deps),
      );
      if (!live) return onError("missing");
      if (!(await verifyLiveRevision(vaultId, live, edit.revision)))
        return onError("conflict");
      return task(vaultDir, live);
    },
  );
}

function applyNoteEdit(
  live: LocalEntity,
  edit: Parameters<CommitNote>[1],
): LocalEntity | null {
  if (edit.field === "title" && edit.preserveOldTitleAsAlias === true) {
    const planned = planTitleRenameAliases(live, edit.body, true);
    return planned.ok
      ? { ...live, title: edit.body, aliases: planned.aliases }
      : null;
  }
  if (edit.field === "content") return { ...live, content: edit.body };
  if (edit.field === "gmOnlyLore") return { ...live, lore: edit.body };
  return { ...live, title: edit.body };
}

function sameValues(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

export function createInactiveVaultCommitNote(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitNote {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    return await runEntityMutation<Awaited<ReturnType<CommitNote>>>(
      envelope,
      deps,
      before.id,
      edit,
      current,
      (failure) => (failure === "missing" ? "conflict" : failure),
      async (vaultDir, live) => {
        const next = applyNoteEdit(live, edit);
        if (!next) return "invalid";
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        return "saved";
      },
    );
  };
}

const MAX_ENTITY_ALIASES = 16;
type MetadataResult = Awaited<ReturnType<CommitLabels | CommitAliases>>;
type MetadataCommit = (
  ...args: Parameters<CommitLabels>
) => Promise<MetadataResult>;

function createMetadataCommit(
  field: "labels",
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitLabels;
function createMetadataCommit(
  field: "aliases",
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitAliases;
function createMetadataCommit(
  field: "labels" | "aliases",
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): MetadataCommit {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) =>
    runEntityMutation<MetadataResult>(
      envelope,
      deps,
      before.id,
      edit,
      current,
      (failure) => ({ status: failure === "missing" ? "conflict" : failure }),
      async (vaultDir, live) => {
        const currentValues =
          field === "labels"
            ? normalizeEntityLabels(live.labels)
            : normalizeEntityAliases(live.aliases);
        const nextValues =
          field === "labels"
            ? applyLabelMutation(currentValues, edit)
            : applyAliasMutation(currentValues, edit);
        if (field === "aliases" && nextValues.length > MAX_ENTITY_ALIASES)
          return { status: "invalid" };
        const unchanged = sameValues(currentValues, nextValues);
        if (!unchanged) {
          await persistInactiveEntityWrite(
            vaultDir,
            vaultId,
            { ...live, [field]: nextValues },
            deps,
          );
        }
        const values = unchanged ? currentValues : nextValues;
        return field === "labels"
          ? { status: "saved", id: live.id, labels: values }
          : { status: "saved", id: live.id, aliases: values };
      },
    );
}

export function createInactiveVaultCommitLabels(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitLabels {
  return createMetadataCommit("labels", envelope, deps);
}

export function createInactiveVaultCommitAliases(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitAliases {
  return createMetadataCommit("aliases", envelope, deps);
}

async function validateMoveTarget(
  vaultId: string,
  live: LocalEntity,
  newParentId: string | null,
  deps: InactiveVaultAccessDeps,
  envelope: RequestEnvelope,
): Promise<MoveEditResult | null> {
  const destinationError = validateMoveDestination(live.id, live, newParentId);
  if (destinationError || newParentId === null) return destinationError;
  const listed = await listInactiveVaultEntities(vaultId, deps, envelope);
  if (!listed.ok) return { status: "unavailable" };
  const allEntries = listed.value;
  if (!allEntries.has(newParentId)) {
    return { status: "invalid", reason: "missing_parent" };
  }
  const parentMap = new Map(
    [...allEntries.entries()].map(([id, e]) => [
      id,
      { parent: e.parent ?? null },
    ]),
  );
  if (wouldCreateCycle(live.id, newParentId, parentMap)) {
    return { status: "invalid", reason: "cycle" };
  }
  return null;
}

export function createInactiveVaultCommitMove(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitMove {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    return await runEntityMutation<Awaited<ReturnType<CommitMove>>>(
      envelope,
      deps,
      before.id,
      edit,
      current,
      (failure) =>
        failure === "missing"
          ? { status: "invalid", reason: "missing_entity" }
          : failure === "conflict"
            ? { status: "conflict", reason: "stale_revision" }
            : { status: failure },
      async (vaultDir, live) => {
        const validationError = await validateMoveTarget(
          vaultId,
          live,
          edit.newParentId,
          deps,
          envelope,
        );
        if (validationError) return validationError;

        const oldParentId = normalizeParentId(live.parent);
        if (oldParentId === edit.newParentId) {
          return {
            status: "saved",
            id: live.id,
            oldParentId,
            newParentId: edit.newParentId,
          };
        }

        const next: LocalEntity = {
          ...live,
          parent: edit.newParentId ?? undefined,
        };
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        const result: MoveEditResult = {
          status: "saved",
          id: live.id,
          oldParentId,
          newParentId: edit.newParentId,
        };
        return result;
      },
    );
  };
}
