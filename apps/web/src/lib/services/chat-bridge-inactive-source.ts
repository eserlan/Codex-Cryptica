import type { IDBPDatabase } from "idb";
import {
  hasEntityDescription,
  isPlayerSafeEntity,
  normalizeEntityAliases,
  normalizeEntityLabels,
  parseGrantRegistryState,
  VaultGraphAnalysisLimitError,
  type Entity,
  type GrantRegistryState,
  type RequestEnvelope,
  type VaultGrantScope,
} from "schema";
import {
  aggregateLabels,
  connectionsOf,
  effectiveGrantScope,
  isEnvelopeCurrent,
  toEntityImageDiscoverySource,
  toSharedNote,
  verifyStoredChangeGrant,
  type CommitAliases,
  type CommitLabels,
  type CommitMove,
  type CommitNote,
  type CreateRecord,
  type ListNotesOptions,
  type ReadNoteOptions,
  type VaultAccessProvider,
  type VaultAccessStatus,
  type VaultEntry,
  type VaultNoteSummary,
  type VaultScopedNoteSource,
} from "chat-bridge-engine";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_GRANTS_KEY,
} from "#lib/config/chat-bridge.js";
import { entityEditingRegistry } from "#lib/stores/entity-editing-registry.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import {
  updateLastInternalChange,
  type DurableVaultChange,
} from "#lib/stores/vault/registry.js";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { entityDb, type EntityDb } from "#lib/utils/entity-db.js";
import { getDB, type VaultRecord } from "#lib/utils/idb.js";
import { getOpfsRoot } from "#lib/utils/opfs.js";
import {
  systemIdGenerator,
  type IdGenerator,
} from "#lib/utils/runtime-deps.js";
import {
  findInactiveVaultExactNotes,
  searchInactiveVaultNoteIds,
} from "./chat-bridge-inactive-search";
import {
  createInactiveVaultCommitAliases,
  createInactiveVaultCommitLabels,
  createInactiveVaultCommitMove,
  createInactiveVaultCommitNote,
  createInactiveVaultCreateRecord,
  listInactiveVaultEntities,
  readInactiveVaultEntity,
  resolveInactiveVaultHandle,
  resolveInactiveVaultVisibility,
  type InactiveVaultAccessDeps,
} from "./chat-bridge-vault-access";

export type ForegroundOnlyImageOperation =
  | "request_image_transfer_direct"
  | "ingest_image_transfer"
  | "add_entity_image"
  | "update_entity_image"
  | "detach_entity_image"
  | "get_entity_image_preview"
  | "export_entity_image"
  | "stage_entity_image_export";

export interface InactiveImageRefusal {
  readonly status: "unavailable";
  readonly errorCode: "tab_offline";
  readonly reason: "foreground_required";
  readonly vaultId: string;
  readonly operation: ForegroundOnlyImageOperation;
  readonly message: string;
}

export interface InactiveVaultAccessProviderDeps {
  isMultiVaultEnabled?: () => boolean;
  isAiDisabled?: () => Promise<boolean>;
  getGrantRegistry?: () => Promise<GrantRegistryState | null>;
  getSessionKey?: () => string | null;
  getVaultRecord?: (vaultId: string) => Promise<VaultRecord | undefined>;
  getOpfsRoot?: () => Promise<FileSystemDirectoryHandle>;
  getFolderHandle?: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>;
  isAutoMirrorEnabled?: (vaultId: string) => Promise<boolean>;
  getActiveVaultId?: () => string | null;
  isEntityEditing?: (vaultId: string, entityId: string) => boolean;
  getDefaultVisibility?: (
    vaultId: string,
  ) => Promise<"visible" | "hidden" | undefined>;
  notifyVaultUpdated?: (vaultId: string, entityIds: string[]) => void;
  updateLastInternalChange?: (
    vaultId: string,
    change: DurableVaultChange,
  ) => Promise<void>;
  db?: EntityDb;
  getCodexDb?: () => Promise<IDBPDatabase<any>>;
  locks?: Pick<LockManager, "request"> | null;
  lockTimeoutMs?: number;
  now?: () => number;
  idGenerator?: IdGenerator;
}

type InactiveSnapshotEntry = VaultEntry & {
  content?: string;
  lore?: string;
  textLoaded: boolean;
  hasDescription?: boolean;
};

function toVaultEntry(entity: LocalEntity): VaultEntry {
  const raw = entity as LocalEntity & { tags?: string[]; summary?: string };
  return {
    id: entity.id,
    title: entity.title,
    type: entity.type,
    status: entity.status,
    aliases: entity.aliases,
    labels: entity.labels,
    tags: raw.tags,
    summary: raw.summary,
    contentPreview: entity.contentPreview,
    parent: entity.parent,
    filePath: entity._path?.join("/"),
    _path: entity._path,
    visibility: entity.visibility,
    image: entity.image,
    thumbnail: entity.thumbnail,
    imageFocus: entity.imageFocus,
    imageArtDirection: entity.imageArtDirection,
    images: entity.images,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    connections: entity.connections,
  };
}

function toSnapshotEntry(
  entity: LocalEntity & { hasDescription?: boolean },
  includeBodies = true,
): InactiveSnapshotEntry {
  const textLoaded = entity.contentLoaded === true;
  const hasDescription =
    entity.hasDescription !== undefined
      ? entity.hasDescription
      : !includeBodies && textLoaded
        ? hasEntityDescription({
            summary: (entity as { summary?: string }).summary,
            content: entity.content,
            lore: entity.lore,
          })
        : undefined;
  return {
    ...toVaultEntry(entity),
    ...(includeBodies && textLoaded
      ? { content: entity.content ?? "", lore: entity.lore ?? "" }
      : {}),
    textLoaded,
    ...(hasDescription !== undefined ? { hasDescription } : {}),
  };
}

function inactiveSummaryBodyFields(
  entry: InactiveSnapshotEntry,
  includeBodies: boolean,
): Pick<VaultNoteSummary, "content" | "lore" | "hasDescription"> {
  if (includeBodies) {
    return entry.textLoaded
      ? { content: entry.content ?? "", lore: entry.lore ?? "" }
      : {};
  }
  const hasDescription =
    entry.hasDescription !== undefined
      ? entry.hasDescription
      : entry.textLoaded
        ? hasEntityDescription({
            summary: entry.summary,
            content: entry.content,
            lore: entry.lore,
          })
        : undefined;
  return hasDescription !== undefined ? { hasDescription } : {};
}

function toInactiveNoteSummary(
  entry: InactiveSnapshotEntry,
  hidden: boolean,
  includeBodies = true,
): VaultNoteSummary {
  return {
    id: entry.id,
    title: entry.title,
    type: entry.type,
    labels: normalizeEntityLabels(entry.labels),
    aliases: normalizeEntityAliases(entry.aliases),
    hidden,
    ...(entry.status !== undefined ? { status: entry.status } : {}),
    ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
    ...(entry.summary !== undefined ? { summary: entry.summary } : {}),
    ...(entry.contentPreview !== undefined
      ? { contentPreview: entry.contentPreview }
      : {}),
    ...inactiveSummaryBodyFields(entry, includeBodies),
    textLoaded: entry.textLoaded,
    ...(entry.image !== undefined ? { image: entry.image } : {}),
    ...(typeof entry.parent === "string" ? { parent: entry.parent } : {}),
    ...(entry.connections !== undefined
      ? { connections: entry.connections }
      : {}),
  };
}

/**
 * Returns a bounded foreground-required error payload for image mutations,
 * direct image transfers, previews, and exports attempted while a vault is
 * inactive or backgrounded. Metadata reads (`list_entity_images`) remain available.
 */
export function refuseForegroundOnlyImageOperation(
  vaultId: string,
  operation: ForegroundOnlyImageOperation,
): InactiveImageRefusal {
  return {
    status: "unavailable",
    errorCode: "tab_offline",
    reason: "foreground_required",
    vaultId,
    operation,
    message:
      "Image transfer, preview, export, and image mutation operations require Codex Cryptica to be open in the foreground with that vault active.",
  };
}

/**
 * Implements #6701's `VaultAccessProvider` for authorised inactive vaults using
 * OPFS + `CodexEntityDb` without mutating UI-global `vault`, `cacheService`
 * preload snapshots, or singleton `searchService`.
 */
export class InactiveVaultAccessProvider implements VaultAccessProvider {
  private readonly db: EntityDb;
  private readonly now: () => number;
  private readonly isMultiVaultEnabled: () => boolean;
  private readonly getActiveVaultId: () => string | null;

  constructor(private readonly deps: InactiveVaultAccessProviderDeps = {}) {
    this.db = deps.db ?? entityDb;
    this.now = deps.now ?? (() => Date.now());
    this.isMultiVaultEnabled =
      deps.isMultiVaultEnabled ??
      (() => featureFlags.isEnabled("chatBridgeMultiVault"));
    this.getActiveVaultId = deps.getActiveVaultId ?? (() => null);
  }

  private async checkAiDisabled(): Promise<boolean> {
    if (this.deps.isAiDisabled) return await this.deps.isAiDisabled();
    try {
      const row = await this.db.appSettings.get(CHAT_BRIDGE_AI_DISABLED_KEY);
      return row?.value !== false;
    } catch {
      return true;
    }
  }

  private async loadGrantRegistry(): Promise<GrantRegistryState | null> {
    try {
      if (this.deps.getGrantRegistry) {
        return await this.deps.getGrantRegistry();
      }
      const row = await this.db.appSettings.get(CHAT_BRIDGE_GRANTS_KEY);
      if (!row) return null;
      return parseGrantRegistryState(row.value);
    } catch {
      return null;
    }
  }

  private async loadVaultRecord(
    vaultId: string,
  ): Promise<VaultRecord | undefined> {
    if (this.deps.getVaultRecord)
      return await this.deps.getVaultRecord(vaultId);
    try {
      const db: IDBPDatabase<any> = this.deps.getCodexDb
        ? await this.deps.getCodexDb()
        : await getDB();
      return await db.get("vaults", vaultId);
    } catch {
      return undefined;
    }
  }

  private async resolveFolderHandle(
    vaultId: string,
  ): Promise<FileSystemDirectoryHandle | undefined> {
    if (this.deps.getFolderHandle) {
      return await this.deps.getFolderHandle(vaultId);
    }
    try {
      const db: IDBPDatabase<any> = this.deps.getCodexDb
        ? await this.deps.getCodexDb()
        : await getDB();
      return (
        (await db.get("settings", `folderHandle_${vaultId}`)) ??
        (await db.get("settings", `syncHandle_${vaultId}`))
      );
    } catch {
      return undefined;
    }
  }

  private resolveOpfsRootFn(): () => Promise<FileSystemDirectoryHandle> {
    return this.deps.getOpfsRoot ?? getOpfsRoot;
  }

  private resolveActiveSessionKey(): { ok: boolean; sessionKey?: string } {
    if (!this.deps.getSessionKey) return { ok: true };
    const sessionKey = this.deps.getSessionKey();
    if (!sessionKey) return { ok: false };
    return { ok: true, sessionKey };
  }

  private resolveGrantMatch(
    registry: GrantRegistryState,
    grant: GrantRegistryState["grants"][string] | undefined,
    vaultId: string,
    connectionId: string | undefined,
    now: number,
    sessionKey?: string,
  ): {
    effectiveScope: VaultGrantScope;
    grantId: string;
    connectionId: string;
    clientId: string | null;
  } | null {
    if (!grant || grant.vaultId !== vaultId) return null;
    if (connectionId && grant.connectionId !== connectionId) return null;
    const conn = registry.connections[grant.connectionId];
    if (!conn) return null;
    if (sessionKey && conn.sessionKey !== sessionKey) return null;
    const effectiveScope = effectiveGrantScope(grant, conn, now);
    if (!effectiveScope) return null;
    return {
      effectiveScope,
      grantId: grant.grantId,
      connectionId: conn.connectionId,
      clientId: conn.clientId,
    };
  }

  private findActiveGrantForVault(
    registry: GrantRegistryState | null,
    vaultId: string,
    grantId?: string,
    connectionId?: string,
    sessionKey?: string,
  ): {
    effectiveScope: VaultGrantScope;
    grantId: string;
    connectionId: string;
    clientId: string | null;
  } | null {
    if (!registry) return null;
    const now = this.now();

    if (grantId) {
      return this.resolveGrantMatch(
        registry,
        registry.grants[grantId],
        vaultId,
        connectionId,
        now,
        sessionKey,
      );
    }

    let best: ReturnType<InactiveVaultAccessProvider["resolveGrantMatch"]> =
      null;
    for (const grant of Object.values(registry.grants)) {
      const match = this.resolveGrantMatch(
        registry,
        grant,
        vaultId,
        connectionId,
        now,
        sessionKey,
      );
      if (!match) continue;
      if (!best || match.effectiveScope === "read_write") {
        best = match;
        if (match.effectiveScope === "read_write") break;
      }
    }
    return best;
  }

  private validateEnvelopeAccess(
    registry: GrantRegistryState | null,
    envelope: RequestEnvelope,
    requireWrite: boolean,
  ): VaultGrantScope | null {
    const now = this.now();
    if (!isEnvelopeCurrent(envelope, now, requireWrite)) return null;
    if (!registry) return null;
    const session = this.resolveActiveSessionKey();
    if (!session.ok) return null;
    const check = verifyStoredChangeGrant({
      registry,
      sessionKey: session.sessionKey,
      vaultId: envelope.vaultId,
      grantId: envelope.grantId,
      now,
      requireWrite,
    });
    if (!check.ok) return null;
    const match = this.findActiveGrantForVault(
      registry,
      envelope.vaultId,
      envelope.grantId,
      envelope.connectionId || undefined,
      session.sessionKey,
    );
    if (!match) return null;
    if (
      envelope.clientId &&
      match.clientId &&
      envelope.clientId !== match.clientId
    ) {
      return null;
    }
    if (requireWrite && match.effectiveScope !== "read_write") {
      return null;
    }
    return match.effectiveScope;
  }

  private buildAccessDeps(): InactiveVaultAccessDeps {
    const isEditing = (vaultId: string, entityId: string) => {
      if (this.deps.isEntityEditing) {
        return this.deps.isEntityEditing(vaultId, entityId);
      }
      return (
        this.getActiveVaultId() === vaultId &&
        entityEditingRegistry.isEditing(entityId)
      );
    };

    return {
      getOpfsRoot: this.resolveOpfsRootFn(),
      getVaultRecord: (vaultId) => this.loadVaultRecord(vaultId),
      isAiDisabled: () => this.checkAiDisabled(),
      isGrantValid: async (envelope) => {
        const registry = await this.loadGrantRegistry();
        return (
          this.validateEnvelopeAccess(
            registry,
            envelope,
            envelope.scope === "read_write",
          ) !== null
        );
      },
      isEntityEditing: isEditing,
      notifyVaultUpdated: this.deps.notifyVaultUpdated,
      lockTimeoutMs: this.deps.lockTimeoutMs,
      db: this.db,
      getCodexDb: this.deps.getCodexDb,
      updateLastInternalChange:
        this.deps.updateLastInternalChange ?? updateLastInternalChange,
      getDefaultVisibility: this.deps.getDefaultVisibility,
      getFolderHandle: this.deps.getFolderHandle,
      isAutoMirrorEnabled: this.deps.isAutoMirrorEnabled,
      locks: this.deps.locks,
      now: this.now,
      idGenerator: this.deps.idGenerator ?? systemIdGenerator,
    };
  }

  private async queryFolderPermission(
    folderHandle: FileSystemDirectoryHandle | undefined,
  ): Promise<PermissionState | "missing"> {
    if (!folderHandle || typeof folderHandle.queryPermission !== "function") {
      return "missing";
    }
    try {
      return await folderHandle.queryPermission({ mode: "readwrite" });
    } catch {
      return "prompt";
    }
  }

  private mapOpfsFailureToStatus(
    vaultId: string,
    displayName: string | null,
    errorCode: string,
    message: string,
    folderPerm: PermissionState | "missing",
  ): VaultAccessStatus {
    if (errorCode === "permission_required") {
      return {
        vaultId,
        displayName,
        availability: "permission_required",
        reason: message,
      };
    }
    if (errorCode === "vault_handle_unavailable") {
      if (folderPerm === "prompt" || folderPerm === "denied") {
        return {
          vaultId,
          displayName,
          availability: "permission_required",
          reason:
            "Linked local folder permission is required because OPFS backing is unavailable.",
        };
      }
      return {
        vaultId,
        displayName: null,
        availability: "deleted",
        reason: message,
      };
    }
    return {
      vaultId,
      displayName,
      availability: "unavailable",
      reason: message,
    };
  }

  async getAvailability(vaultId: string): Promise<VaultAccessStatus> {
    if (!this.isMultiVaultEnabled()) {
      return {
        vaultId,
        displayName: null,
        availability: "unavailable",
        reason: "Multi-vault access is disabled.",
      };
    }

    const registry = await this.loadGrantRegistry();
    const activeGrant = this.findActiveGrantForVault(registry, vaultId);
    if (!activeGrant) {
      // Never expose metadata or existence of ungranted vaults.
      return {
        vaultId,
        displayName: null,
        availability: "unavailable",
        reason: "No active grant for this vault.",
      };
    }

    if (await this.checkAiDisabled()) {
      return {
        vaultId,
        displayName: null,
        availability: "paused",
        reason: "AI features are disabled on this device.",
      };
    }

    const record = await this.loadVaultRecord(vaultId);
    if (!record) {
      return {
        vaultId,
        displayName: null,
        availability: "deleted",
        reason: "Vault has been deleted.",
      };
    }

    const displayName = record.name ?? null;
    const opfsResult = await resolveInactiveVaultHandle(
      this.resolveOpfsRootFn(),
      vaultId,
    );
    const folderHandle = await this.resolveFolderHandle(vaultId);
    const folderPerm = await this.queryFolderPermission(folderHandle);

    if (!opfsResult.ok) {
      return this.mapOpfsFailureToStatus(
        vaultId,
        displayName,
        opfsResult.errorCode,
        opfsResult.message,
        folderPerm,
      );
    }

    if (folderHandle && folderPerm !== "granted") {
      return {
        vaultId,
        displayName,
        availability: "ready",
        reason:
          "OPFS ready; linked local folder mirror will sync on next vault open.",
      };
    }

    return {
      vaultId,
      displayName,
      availability: "ready",
    };
  }

  async openScopedSource(envelope: RequestEnvelope): Promise<{
    source: VaultScopedNoteSource;
    commitNote?: CommitNote;
    commitLabels?: CommitLabels;
    commitAliases?: CommitAliases;
    commitMove?: CommitMove;
    createRecord?: CreateRecord;
    release(): void;
  } | null> {
    if (!this.isMultiVaultEnabled()) return null;
    if (await this.checkAiDisabled()) return null;

    const registry = await this.loadGrantRegistry();
    const effectiveScope = this.validateEnvelopeAccess(
      registry,
      envelope,
      false,
    );
    if (!effectiveScope) return null;

    const vaultId = envelope.vaultId;
    const accessDeps = this.buildAccessDeps();

    const record = await this.loadVaultRecord(vaultId);
    if (!record) return null;
    const handleResult = await resolveInactiveVaultHandle(
      this.resolveOpfsRootFn(),
      vaultId,
    );
    if (!handleResult.ok) return null;

    const defaultVisibility = await resolveInactiveVaultVisibility(
      vaultId,
      handleResult.value,
      accessDeps,
    );

    const entriesSnapshot = new Map<string, InactiveSnapshotEntry>();
    let snapshotLoaded = false;
    let snapshotHasBodies = false;

    let released = false;
    const isStillValid = async (requireWrite = false): Promise<boolean> => {
      if (released) return false;
      if (!this.isMultiVaultEnabled()) return false;
      if (await this.checkAiDisabled()) return false;
      const latestRegistry = await this.loadGrantRegistry();
      return (
        this.validateEnvelopeAccess(latestRegistry, envelope, requireWrite) !==
        null
      );
    };

    const isSecret = (entry: VaultEntry): boolean =>
      !isPlayerSafeEntity(entry as Entity, defaultVisibility);

    const invalidateSnapshot = (): void => {
      snapshotLoaded = false;
      snapshotHasBodies = false;
      entriesSnapshot.clear();
    };

    const isAuthorized = async (): Promise<boolean> => {
      if (await isStillValid(false)) return true;
      invalidateSnapshot();
      return false;
    };

    const refreshSnapshot = async (
      options?: ListNotesOptions,
    ): Promise<Map<string, InactiveSnapshotEntry> | null> => {
      const includeBodies = options?.includeBodies !== false;
      const latest = await listInactiveVaultEntities(
        vaultId,
        accessDeps,
        envelope,
        options,
      );
      if (!latest.ok || !(await isAuthorized())) {
        invalidateSnapshot();
        return null;
      }
      entriesSnapshot.clear();
      for (const [id, entity] of latest.value) {
        entriesSnapshot.set(id, toSnapshotEntry(entity, includeBodies));
      }
      snapshotLoaded = true;
      snapshotHasBodies = includeBodies;
      return entriesSnapshot;
    };

    const ensureSnapshot = async (
      options?: ListNotesOptions,
    ): Promise<Map<string, InactiveSnapshotEntry> | null> => {
      const needsBodies = options?.includeBodies !== false;
      if (snapshotLoaded && (!needsBodies || snapshotHasBodies)) {
        return entriesSnapshot;
      }
      return await refreshSnapshot(options);
    };

    const source: VaultScopedNoteSource = {
      vaultId,
      activeVaultId: () => (released ? null : vaultId),
      isAuthorized,
      findNotes: async (query, limit) => {
        if (!(await isAuthorized())) return [];
        return await searchInactiveVaultNoteIds({
          vaultId,
          query,
          limit,
          defaultVisibility,
          db: this.db,
        });
      },
      findExactNotes: async (queryKey) => {
        if (!(await isAuthorized())) return [];
        return await findInactiveVaultExactNotes({
          vaultId,
          queryKey,
          defaultVisibility,
          db: this.db,
        });
      },
      readNote: async (id, options?: ReadNoteOptions) => {
        if (!(await isAuthorized())) return null;
        const readResult = await readInactiveVaultEntity(
          vaultId,
          id,
          accessDeps,
          envelope,
          options,
        );
        if (!readResult.ok || !readResult.value) return null;
        if (!(await isAuthorized())) return null;
        const entity = readResult.value;
        const snapshotEntry = toSnapshotEntry(entity);
        entriesSnapshot.set(entity.id, snapshotEntry);
        return toSharedNote(
          snapshotEntry,
          { content: entity.content ?? "", lore: entity.lore ?? "" },
          isSecret(snapshotEntry),
        );
      },
      connectionsOf: (id) => {
        if (released) return [];
        return connectionsOf(
          id,
          (otherId) => entriesSnapshot.get(otherId),
          entriesSnapshot.values(),
          isSecret,
        );
      },
      listLabels: async () => {
        if (!(await isAuthorized())) return [];
        const snapshot = await ensureSnapshot();
        if (!snapshot) return [];
        return aggregateLabels(
          (function* () {
            for (const entry of snapshot.values()) {
              yield { labels: entry.labels, hidden: isSecret(entry) };
            }
          })(),
        );
      },
      listNotes: async (options?: ListNotesOptions) => {
        if (!(await isAuthorized())) return [];
        const includeBodies = options?.includeBodies !== false;
        const snapshot = await ensureSnapshot(options);
        if (!snapshot) return [];
        const maxExamined = options?.maxExamined;
        const summaries: VaultNoteSummary[] = [];
        let examined = 0;
        for (const entry of snapshot.values()) {
          examined++;
          if (maxExamined !== undefined && examined > maxExamined) {
            throw new VaultGraphAnalysisLimitError(
              "entities",
              examined,
              maxExamined,
            );
          }
          summaries.push(
            toInactiveNoteSummary(entry, isSecret(entry), includeBodies),
          );
        }
        return summaries;
      },
      readEntityImages: async (id) => {
        if (!(await isAuthorized())) return null;
        const readResult = await readInactiveVaultEntity(
          vaultId,
          id,
          accessDeps,
          envelope,
        );
        if (!readResult.ok || !readResult.value) return null;
        if (!(await isAuthorized())) return null;
        const vaultEntry = toVaultEntry(readResult.value);
        return toEntityImageDiscoverySource(vaultEntry, isSecret(vaultEntry));
      },
    };

    const canWrite =
      effectiveScope === "read_write" && envelope.scope === "read_write";
    if (!canWrite) {
      return {
        source,
        release: () => {
          released = true;
          entriesSnapshot.clear();
        },
      };
    }

    const baseCommitNote = createInactiveVaultCommitNote(envelope, accessDeps);
    const baseCommitLabels = createInactiveVaultCommitLabels(
      envelope,
      accessDeps,
    );
    const baseCommitAliases = createInactiveVaultCommitAliases(
      envelope,
      accessDeps,
    );
    const baseCommitMove = createInactiveVaultCommitMove(envelope, accessDeps);
    const baseCreateRecord = createInactiveVaultCreateRecord(
      envelope,
      accessDeps,
    );

    const commitNote: CommitNote = async (before, edit, current) => {
      if (released) return "unavailable";
      const outcome = await baseCommitNote(
        before,
        edit,
        () => !released && current(),
      );
      if (outcome === "saved") invalidateSnapshot();
      return outcome;
    };

    const commitLabels: CommitLabels = async (before, edit, current) => {
      if (released) return { status: "unavailable" };
      const outcome = await baseCommitLabels(
        before,
        edit,
        () => !released && current(),
      );
      if (outcome.status === "saved") invalidateSnapshot();
      return outcome;
    };

    const commitAliases: CommitAliases = async (before, edit, current) => {
      if (released) return { status: "unavailable" };
      const outcome = await baseCommitAliases(
        before,
        edit,
        () => !released && current(),
      );
      if (outcome.status === "saved") invalidateSnapshot();
      return outcome;
    };

    const commitMove: CommitMove = async (before, edit, current) => {
      if (released) return { status: "unavailable" };
      const outcome = await baseCommitMove(
        before,
        edit,
        () => !released && current(),
      );
      if (outcome.status === "saved") invalidateSnapshot();
      return outcome;
    };

    const createRecord: CreateRecord = async (command, current) => {
      if (released) return { status: "unavailable" };
      const outcome = await baseCreateRecord(
        command,
        () => !released && current(),
      );
      if (outcome.status === "saved") invalidateSnapshot();
      return outcome;
    };

    return {
      source,
      commitNote,
      commitLabels,
      commitAliases,
      commitMove,
      createRecord,
      release: () => {
        released = true;
        entriesSnapshot.clear();
      },
    };
  }
}
