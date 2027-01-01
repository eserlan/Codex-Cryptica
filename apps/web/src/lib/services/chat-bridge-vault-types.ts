import type { IDBPDatabase } from "idb";
import { type RequestEnvelope } from "schema";
import { type DurableVaultChange } from "#lib/stores/vault/registry.js";
import { type EntityDb } from "#lib/utils/entity-db.js";
import { type VaultRecord } from "#lib/utils/idb.js";
import { type IdGenerator } from "#lib/utils/runtime-deps.js";

export type InactiveVaultErrorCode =
  | "vault_deleted"
  | "vault_handle_unavailable"
  | "permission_required"
  | "storage_suspended"
  | "lock_timeout"
  | "ai_disabled"
  | "grant_revoked"
  | "stale_revision"
  | "editing"
  | "unavailable";

export interface InactiveVaultAccessDeps {
  getOpfsRoot: () => Promise<FileSystemDirectoryHandle>;
  getVaultRecord: (vaultId: string) => Promise<VaultRecord | undefined>;
  isAiDisabled: () => Promise<boolean>;
  isGrantValid: (envelope: RequestEnvelope) => Promise<boolean>;
  isEntityEditing?: (vaultId: string, entityId: string) => boolean;
  /** Optional BroadcastChannel notifier so an open tab holding vault B refreshes if needed. */
  notifyVaultUpdated?: (vaultId: string, entityIds: string[]) => void;
  lockTimeoutMs?: number; // default 5000 ms
  db?: EntityDb;
  getCodexDb?: () => Promise<IDBPDatabase<any>>;
  updateLastInternalChange?: (
    vaultId: string,
    change: DurableVaultChange,
  ) => Promise<void>;
  getDefaultVisibility?: (
    vaultId: string,
  ) => Promise<"visible" | "hidden" | undefined>;
  getFolderHandle?: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>;
  isAutoMirrorEnabled?: (vaultId: string) => Promise<boolean>;
  locks?: Pick<LockManager, "request"> | null;
  now?: () => number;
  idGenerator?: IdGenerator;
}

export type InactiveVaultResult<T> =
  | { ok: true; value: T }
  | { ok: false; errorCode: InactiveVaultErrorCode; message: string };
