import {
  normalizeEntityAliases,
  normalizeEntityLabels,
  sanitizeId,
  type RequestEnvelope,
} from "schema";
import {
  applyAliasMutation,
  applyLabelMutation,
  isSubdirectoryBacked,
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

export function createInactiveVaultCommitNote(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitNote {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    if (!current()) return "unavailable";
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return "unavailable";
    }
    if (deps.isEntityEditing?.(vaultId, before.id)) return "editing";

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => "unavailable" as const,
      async (vaultDir) => {
        if (!current()) return "unavailable";
        if (deps.isEntityEditing?.(vaultId, before.id)) return "editing";

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) return "conflict";
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return "conflict";
        }

        let next: LocalEntity;
        if (edit.field === "title" && edit.preserveOldTitleAsAlias === true) {
          const planned = planTitleRenameAliases(live, edit.body, true);
          if (!planned.ok) return "invalid";
          next = { ...live, title: edit.body, aliases: planned.aliases };
        } else {
          next = {
            ...live,
            ...(edit.field === "content"
              ? { content: edit.body }
              : edit.field === "gmOnlyLore"
                ? { lore: edit.body }
                : { title: edit.body }),
          };
        }
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        return "saved";
      },
    );
  };
}

export function createInactiveVaultCommitLabels(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitLabels {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    if (!current()) return { status: "unavailable" };
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }
    if (deps.isEntityEditing?.(vaultId, before.id))
      return { status: "editing" };

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (deps.isEntityEditing?.(vaultId, before.id)) {
          return { status: "editing" };
        }

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) return { status: "conflict" };
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return { status: "conflict" };
        }

        const currentLabels = normalizeEntityLabels(live.labels);
        const nextLabels = applyLabelMutation(currentLabels, edit);
        if (
          currentLabels.length === nextLabels.length &&
          currentLabels.every((l, i) => l === nextLabels[i])
        ) {
          return { status: "saved", id: live.id, labels: currentLabels };
        }

        const next: LocalEntity = {
          ...live,
          labels: nextLabels,
        };
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        return { status: "saved", id: live.id, labels: nextLabels };
      },
    );
  };
}

const MAX_ENTITY_ALIASES = 16;

export function createInactiveVaultCommitAliases(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CommitAliases {
  const vaultId = envelope.vaultId;
  return async (before, edit, current) => {
    if (!current()) return { status: "unavailable" };
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }
    if (deps.isEntityEditing?.(vaultId, before.id))
      return { status: "editing" };

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (deps.isEntityEditing?.(vaultId, before.id)) {
          return { status: "editing" };
        }

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) return { status: "conflict" };
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return { status: "conflict" };
        }

        const currentAliases = normalizeEntityAliases(live.aliases);
        const nextAliases = applyAliasMutation(currentAliases, edit);
        if (nextAliases.length > MAX_ENTITY_ALIASES) {
          return { status: "invalid" };
        }
        if (
          currentAliases.length === nextAliases.length &&
          currentAliases.every((a, i) => a === nextAliases[i])
        ) {
          return { status: "saved", id: live.id, aliases: currentAliases };
        }

        const next: LocalEntity = {
          ...live,
          aliases: nextAliases,
        };
        await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
        return { status: "saved", id: live.id, aliases: nextAliases };
      },
    );
  };
}

async function validateMoveTarget(
  vaultId: string,
  live: LocalEntity,
  newParentId: string | null,
  deps: InactiveVaultAccessDeps,
  envelope: RequestEnvelope,
): Promise<MoveEditResult | null> {
  if (newParentId === null) {
    return isSubdirectoryBacked(live)
      ? { status: "invalid", reason: "subdirectory_root" }
      : null;
  }
  if (sanitizeId(newParentId) !== newParentId) {
    return { status: "invalid", reason: "missing_parent" };
  }
  if (newParentId === sanitizeId(live.id)) {
    return { status: "invalid", reason: "self_parent" };
  }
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
    if (!current()) return { status: "unavailable" };
    if (
      edit.expectedVaultId !== undefined &&
      edit.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }
    if (deps.isEntityEditing?.(vaultId, before.id))
      return { status: "editing" };

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (deps.isEntityEditing?.(vaultId, before.id)) {
          return { status: "editing" };
        }

        const db = resolveDb(deps);
        const live = await locateAndReadOpfsEntity(
          vaultDir,
          vaultId,
          before.id,
          db,
        );
        if (!live) {
          return { status: "invalid", reason: "missing_entity" };
        }
        if (!(await verifyLiveRevision(vaultId, live, edit.revision))) {
          return { status: "conflict", reason: "stale_revision" };
        }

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
