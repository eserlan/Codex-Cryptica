import {
  computeImageRevision,
  computeScopedImageRevision,
  type DetachEntityImageOutput,
  type UpdateEntityImageOutput,
} from "schema";
import type { SavedVaultImageResult } from "@codex/vault-engine";
import type { LocalEntity } from "./vault/types";
import type {
  VaultImageWriteTarget,
  VaultEntity,
  VaultEntityImageWriterOptions,
  PreparedUpdateCommit,
} from "./chat-bridge-images-types";
import { isVaultEntityReady } from "./chat-bridge-images-state";
import { cleanupSavedFiles } from "./chat-bridge-images-storage";
import { resolveAbortMapping } from "./chat-bridge-images-outcomes";

export async function executeConditionalCommit<TMeta>(params: {
  notes: VaultImageWriteTarget;
  editing: (id: string) => boolean;
  entityId: string;
  startingVaultId: string;
  vaultHandle: FileSystemDirectoryHandle;
  current: () => boolean;
  prepareLive: (
    live: VaultEntity,
  ) => Promise<
    | { ok: true; next: LocalEntity; patch: Partial<LocalEntity>; meta: TMeta }
    | { ok: false; reason: string; meta?: TMeta }
  >;
}): Promise<
  | { status: "saved"; meta: TMeta }
  | { status: "aborted"; reason: string; noChangeMeta?: TMeta }
  | { status: "write-failed" }
  | { status: "ambiguous" }
> {
  let preparedMeta: TMeta | null = null;
  let noChangeMeta: TMeta | undefined;
  const commitResult = await params.notes.commitEntityConditionally({
    entityId: params.entityId,
    vaultId: params.startingVaultId,
    vaultHandle: params.vaultHandle,
    canCommit: () =>
      params.current() &&
      isVaultEntityReady(params.notes, params.entityId) &&
      !params.editing(params.entityId) &&
      params.notes.isContentVerified(params.entityId),
    prepare: async (live) => {
      const prepared = await params.prepareLive(live);
      if (!prepared.ok) {
        if (prepared.reason === "no_change" && prepared.meta) {
          noChangeMeta = prepared.meta;
        }
        return prepared;
      }
      preparedMeta = prepared.meta;
      return { ok: true, next: prepared.next, patch: prepared.patch };
    },
  });

  if (commitResult.status === "aborted") {
    return { status: "aborted", reason: commitResult.reason, noChangeMeta };
  }
  if (commitResult.status === "write-failed") return { status: "write-failed" };
  if (commitResult.status === "ambiguous" || !preparedMeta) {
    return { status: "ambiguous" };
  }
  return { status: "saved", meta: preparedMeta };
}

export async function mapNonSavedCommitOutcome<
  TOut extends UpdateEntityImageOutput | DetachEntityImageOutput,
>(params: {
  commitOutcome:
    | { status: "aborted"; reason: string; noChangeMeta?: PreparedUpdateCommit }
    | { status: "write-failed" }
    | { status: "ambiguous" };
  notes: VaultImageWriteTarget;
  startingVaultId: string;
  vaultHandle: FileSystemDirectoryHandle;
  entityId: string;
  current: () => boolean;
  editing: (id: string) => boolean;
  saved?: SavedVaultImageResult;
  deleteFile: NonNullable<VaultEntityImageWriterOptions["deleteFile"]>;
  writeFailedMessage: string;
  unknownResult: TOut;
  onNoChange?: (meta: PreparedUpdateCommit) => TOut;
}): Promise<TOut> {
  if (params.commitOutcome.status === "ambiguous") return params.unknownResult;
  if (
    params.commitOutcome.status === "aborted" &&
    params.commitOutcome.reason === "no_change" &&
    params.commitOutcome.noChangeMeta &&
    params.onNoChange
  ) {
    return params.onNoChange(params.commitOutcome.noChangeMeta);
  }
  if (params.saved) {
    await cleanupSavedFiles(
      [params.saved.image, params.saved.thumbnail],
      params.vaultHandle,
      params.startingVaultId,
      params.deleteFile,
    );
  }
  if (params.commitOutcome.status === "write-failed") {
    return {
      outcome: "unavailable",
      code: "persistence_failed",
      message: params.writeFailedMessage,
    } as TOut;
  }
  const mapped = resolveAbortMapping(
    params.notes,
    params.startingVaultId,
    params.entityId,
    params.commitOutcome.reason,
    params.current,
    params.editing,
  );
  return {
    outcome: mapped.outcome,
    ...(mapped.code ? { code: mapped.code } : {}),
    message: mapped.message,
  } as TOut;
}

export async function computePersistedRevisionIfCurrent(
  notes: VaultImageWriteTarget,
  entityId: string,
  startingVaultId: string,
  current: () => boolean,
  isValidEntity: (entity: VaultEntity) => boolean,
  scoped = false,
): Promise<string | null> {
  const persistedEntity = notes.entities[entityId];
  if (
    notes.activeVaultId !== startingVaultId ||
    !current() ||
    !persistedEntity ||
    !isValidEntity(persistedEntity)
  ) {
    return null;
  }
  try {
    const revision = scoped
      ? await computeScopedImageRevision(startingVaultId, persistedEntity)
      : await computeImageRevision(persistedEntity);
    return notes.activeVaultId === startingVaultId && current()
      ? revision
      : null;
  } catch {
    return null;
  }
}
