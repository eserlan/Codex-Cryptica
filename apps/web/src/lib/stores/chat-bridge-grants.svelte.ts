import {
  addVaultGrant,
  buildRelayGrantSyncPayload,
  createEmptyGrantRegistry,
  createLegacyMigratedRegistry,
  effectiveGrantScope,
  GrantRegistryError,
  isGrantActive,
  registerConnectionWithGrant,
  renewConnectionExpiry,
  revokeAllGrants,
  revokeConnection,
  revokeVaultAcrossConnections,
  revokeVaultGrant,
  updateVaultGrantScope,
  type LegacyShareInput,
} from "chat-bridge-engine";
import {
  parseGrantRegistryState,
  type ClientConnectionRecord,
  type GrantRegistryState,
  type GrantRevocationReason,
  type VaultGrantRecord,
  type VaultGrantScope,
} from "schema";
import {
  CHAT_BRIDGE_ACCEPTED_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
} from "#lib/config/chat-bridge.js";
import type { StoredBackgroundShare } from "#lib/service-worker/chat-answers.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { entityDb } from "#lib/utils/entity-db.js";
import {
  browserSessionStorage,
  browserStorage,
  type StorageLike,
} from "#lib/utils/runtime-deps.js";

export interface ChatBridgeGrantsDependencies {
  table: Pick<typeof entityDb.appSettings, "get" | "put" | "delete"> & {
    db?: {
      transaction: <T>(
        mode: "rw",
        table: any,
        scope: () => Promise<T>,
      ) => Promise<T>;
    };
  };
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  relayUrl: string;
  tabStorage: StorageLike;
  deviceStorage: StorageLike;
  isMultiVaultEnabled: () => boolean;
  isOnline: () => boolean;
  now: () => number;
  subscribeToRegistryChanges: (listener: () => void) => () => void;
  notifyRegistryChanged: () => void;
}

const subscribeToRegistryChanges = (listener: () => void) => {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL);
  channel.onmessage = listener;
  return () => channel.close();
};

const notifyRegistryChanged = () => {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHAT_BRIDGE_GRANTS_CHANGED_CHANNEL);
  channel.postMessage(null);
  channel.close();
};

const defaults = (): ChatBridgeGrantsDependencies => ({
  table: entityDb.appSettings,
  fetch: (url, init) => globalThis.fetch(url, init),
  relayUrl: CHAT_BRIDGE_RELAY_URL,
  tabStorage: browserSessionStorage,
  deviceStorage: browserStorage,
  isMultiVaultEnabled: () => featureFlags.isEnabled("chatBridgeMultiVault"),
  isOnline: () => (typeof navigator === "undefined" ? true : navigator.onLine),
  now: () => Date.now(),
  subscribeToRegistryChanges,
  notifyRegistryChanged,
});

function parseLegacyTabShare(raw: string | null): LegacyShareInput | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      key?: unknown;
      grant?: { vaultId?: unknown; expiresAt?: unknown };
      canWrite?: unknown;
    } | null;
    if (
      typeof parsed?.key === "string" &&
      parsed.key.length > 0 &&
      typeof parsed.grant?.vaultId === "string" &&
      parsed.grant.vaultId.length > 0 &&
      typeof parsed.grant?.expiresAt === "number" &&
      Number.isFinite(parsed.grant.expiresAt)
    ) {
      return {
        key: parsed.key,
        grant: {
          vaultId: parsed.grant.vaultId,
          expiresAt: parsed.grant.expiresAt,
        },
        ...(typeof parsed.canWrite === "boolean"
          ? { canWrite: parsed.canWrite }
          : {}),
      };
    }
  } catch {
    return null;
  }
  return null;
}

function toLegacyShareFromBackground(raw: unknown): LegacyShareInput | null {
  const bg = raw as Partial<StoredBackgroundShare> | undefined;
  if (
    typeof bg?.key !== "string" ||
    !bg.key ||
    typeof bg.grant?.vaultId !== "string" ||
    !bg.grant.vaultId ||
    typeof bg.grant?.expiresAt !== "number" ||
    !Number.isFinite(bg.grant.expiresAt)
  ) {
    return null;
  }
  return {
    key: bg.key,
    grant: { vaultId: bg.grant.vaultId, expiresAt: bg.grant.expiresAt },
    ...(typeof bg.canWrite === "boolean" ? { canWrite: bg.canWrite } : {}),
  };
}

export interface AddVaultGrantRequest {
  connectionId: string;
  vaultId: string;
  scope: VaultGrantScope;
  expiresAt?: number;
  consentVersion: number;
  imagesConsented: boolean;
}

export interface RecordPairedConnectionRequest {
  sessionKey: string;
  clientId: string | null;
  clientName: string;
  oauthScopeCeiling: VaultGrantScope;
  expiresAt: number;
  vaultId: string;
  scope: VaultGrantScope;
  consentVersion: number;
  imagesConsented: boolean;
  grantId?: string;
}

const MAX_CAS_RETRIES = 2;

export class ChatBridgeGrantsStore {
  private readonly deps: ChatBridgeGrantsDependencies;
  private txTail: Promise<unknown> = Promise.resolve();
  private initPromise: Promise<GrantRegistryState | null> | null = null;
  private pendingSyncConnections = new Set<string>();
  private stopListening: () => void;

  registry = $state.raw<GrantRegistryState | null>(null);
  corrupt = $state(false);
  isLoading = $state(false);
  syncError = $state<string | null>(null);

  constructor(deps: Partial<ChatBridgeGrantsDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
    this.stopListening = this.deps.subscribeToRegistryChanges(() => {
      // A different tab may have revoked or downgraded consent. Never answer
      // from the stale snapshot while the persisted registry is reloaded.
      this.registry = null;
      this.corrupt = false;
      void this.ensureInitialized();
    });
  }

  dispose(): void {
    this.stopListening();
  }

  private inTransaction<T>(fn: () => Promise<T>): Promise<T> {
    const { table } = this.deps;
    if (table.db) {
      return table.db.transaction("rw", table, fn);
    }
    const run = this.txTail.then(fn, fn);
    this.txTail = run.catch(() => undefined);
    return run;
  }

  private applyLoadedState(
    state: GrantRegistryState | null,
    isCorrupt = false,
  ) {
    this.corrupt = isCorrupt;
    this.registry = isCorrupt ? null : state;
  }

  get activeConnections(): ClientConnectionRecord[] {
    if (this.corrupt || !this.registry) return [];
    const now = this.deps.now();
    return Object.values(this.registry.connections).filter(
      (conn) => conn.revokedAt === undefined && now < conn.expiresAt,
    );
  }

  grantsForConnection(connectionId: string): VaultGrantRecord[] {
    if (this.corrupt || !this.registry) return [];
    const connection = this.registry.connections[connectionId];
    if (!connection) return [];
    return Object.values(this.registry.grants).filter(
      (grant) =>
        grant.connectionId === connectionId && grant.revokedAt === undefined,
    );
  }

  effectiveScopeFor(grant: VaultGrantRecord): VaultGrantScope | null {
    if (this.corrupt || !this.registry) return null;
    return effectiveGrantScope(
      grant,
      this.registry.connections[grant.connectionId],
      this.deps.now(),
    );
  }

  allowsSessionVault(
    sessionKey: string,
    vaultId: string,
    write = false,
  ): boolean {
    if (this.corrupt || !this.registry) return false;
    const match = Object.entries(this.registry.connections).find(
      ([, candidate]) => candidate.sessionKey === sessionKey,
    );
    if (!match || match[1].revokedAt !== undefined) return false;
    const grant = this.grantsForConnection(match[0]).find(
      (candidate) => candidate.vaultId === vaultId,
    );
    if (!grant) return false;
    const scope = this.effectiveScopeFor(grant);
    return scope !== null && (!write || scope === "read_write");
  }

  isGrantActive(grant: VaultGrantRecord): boolean {
    if (this.corrupt || !this.registry) return false;
    return isGrantActive(
      grant,
      this.registry.connections[grant.connectionId],
      this.deps.now(),
    );
  }

  get pendingSyncCount(): number {
    return this.pendingSyncConnections.size;
  }

  /**
   * Lazily and idempotently migrates an existing single-vault share into
   * `CHAT_BRIDGE_GRANTS_KEY`. Fails closed if the existing row is corrupt.
   */
  async ensureInitialized(): Promise<GrantRegistryState | null> {
    if (this.initPromise) return this.initPromise;
    this.isLoading = true;
    this.initPromise = this.runMigration()
      .catch((error) => {
        if (typeof indexedDB !== "undefined") {
          console.warn(
            "Failed to initialize chat-bridge grants registry",
            error,
          );
        }
        this.applyLoadedState(null, true);
        return null;
      })
      .finally(() => {
        this.isLoading = false;
        this.initPromise = null;
      });
    return this.initPromise;
  }

  private async runMigration(): Promise<GrantRegistryState | null> {
    return this.inTransaction(async () => {
      const existingRow = await this.deps.table.get(CHAT_BRIDGE_GRANTS_KEY);
      if (existingRow !== undefined) {
        const parsed = parseGrantRegistryState(existingRow.value);
        if (!parsed) {
          console.warn(
            "Corrupt chat-bridge-grants registry in IndexedDB; failing closed.",
          );
          this.applyLoadedState(null, true);
          return null;
        }
        this.applyLoadedState(parsed, false);
        return parsed;
      }

      const bgRow = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
      const fromBg = toLegacyShareFromBackground(bgRow?.value);
      const fromTab = fromBg
        ? null
        : parseLegacyTabShare(
            this.deps.tabStorage.getItem(CHAT_BRIDGE_SHARE_KEY),
          );
      const legacyShare = fromBg ?? fromTab;

      const acceptedRaw = this.deps.deviceStorage.getItem(
        CHAT_BRIDGE_ACCEPTED_KEY,
      );
      const acceptedKeys = acceptedRaw ? acceptedRaw.split(" ") : [];

      const now = this.deps.now();
      const migrated = createLegacyMigratedRegistry({
        legacyShare,
        acceptedKeys,
        now,
      });

      await this.deps.table.put({
        key: CHAT_BRIDGE_GRANTS_KEY,
        value: migrated,
        updatedAt: now,
      });
      this.applyLoadedState(migrated, false);
      return migrated;
    });
  }

  private async mutateWithCas(
    mutator: (
      current: GrantRegistryState,
      now: number,
    ) => GrantRegistryState | null,
  ): Promise<GrantRegistryState | null> {
    await this.ensureInitialized();
    if (this.corrupt) {
      throw new GrantRegistryError(
        "invalid_input",
        "Grant registry is corrupt; reset before modifying.",
      );
    }

    for (let attempt = 0; attempt <= MAX_CAS_RETRIES; attempt++) {
      try {
        return await this.inTransaction(async () => {
          const row = await this.deps.table.get(CHAT_BRIDGE_GRANTS_KEY);
          const current =
            row === undefined
              ? createEmptyGrantRegistry(true)
              : parseGrantRegistryState(row.value);
          if (!current) {
            this.applyLoadedState(null, true);
            throw new GrantRegistryError(
              "invalid_input",
              "Grant registry is corrupt; failing closed.",
            );
          }
          const now = this.deps.now();
          const next = mutator(current, now);
          if (!next) {
            this.applyLoadedState(current, false);
            return current;
          }
          if (next === current) {
            this.applyLoadedState(current, false);
            return current;
          }
          await this.deps.table.put({
            key: CHAT_BRIDGE_GRANTS_KEY,
            value: next,
            updatedAt: now,
          });
          this.applyLoadedState(next, false);
          this.deps.notifyRegistryChanged();
          return next;
        });
      } catch (error) {
        if (
          error instanceof GrantRegistryError &&
          error.code === "version_conflict" &&
          attempt < MAX_CAS_RETRIES
        ) {
          continue;
        }
        throw error;
      }
    }
    return this.registry;
  }

  async recordPairedConnection(
    input: RecordPairedConnectionRequest,
  ): Promise<GrantRegistryState | null> {
    const connectionId = input.sessionKey.split(".")[0];
    const next = await this.mutateWithCas((current, now) =>
      registerConnectionWithGrant(
        current,
        {
          connectionId,
          sessionKey: input.sessionKey,
          clientId: input.clientId,
          clientName: input.clientName,
          oauthScopeCeiling: input.oauthScopeCeiling,
          expiresAt: input.expiresAt,
          vaultId: input.vaultId,
          scope: input.scope,
          consentVersion: input.consentVersion,
          imagesConsented: input.imagesConsented,
          grantId: input.grantId,
        },
        now,
      ),
    );
    if (next && this.deps.isMultiVaultEnabled()) {
      await this.syncConnectionToRelay(connectionId);
    }
    return next;
  }

  async renewConnectionExpiry(
    sessionKey: string,
    expiresAt: number,
  ): Promise<void> {
    const connectionId = sessionKey.split(".")[0];
    let renewed = false;
    const next = await this.mutateWithCas((current, now) => {
      const existing = current.connections[connectionId];
      if (!existing || existing.revokedAt !== undefined) {
        renewed = false;
        return current;
      }
      const updated = renewConnectionExpiry(
        current,
        connectionId,
        expiresAt,
        now,
      );
      renewed = updated !== current;
      return updated;
    });
    if (next && renewed && this.deps.isMultiVaultEnabled()) {
      await this.syncConnectionToRelay(connectionId);
    }
  }

  async addGrant(
    request: AddVaultGrantRequest,
  ): Promise<GrantRegistryState | null> {
    this.syncError = null;
    const next = await this.mutateWithCas((current, now) => {
      const connection = current.connections[request.connectionId];
      return addVaultGrant(
        current,
        {
          ...request,
          expectedConnectionVersion: connection?.version,
        },
        now,
      );
    });
    if (next && this.deps.isMultiVaultEnabled()) {
      await this.syncConnectionToRelay(request.connectionId);
    }
    return next;
  }

  async updateGrantScope(
    grantId: string,
    scope: VaultGrantScope,
    consentVersion = 1,
  ): Promise<GrantRegistryState | null> {
    this.syncError = null;
    let connectionId: string | null = null;
    const next = await this.mutateWithCas((current, now) => {
      const grant = current.grants[grantId];
      connectionId = grant?.connectionId ?? null;
      return updateVaultGrantScope(
        current,
        {
          grantId,
          scope,
          consentVersion,
          expectedGrantVersion: grant?.version,
        },
        now,
      );
    });
    if (next && connectionId && this.deps.isMultiVaultEnabled()) {
      await this.syncConnectionToRelay(connectionId);
    }
    return next;
  }

  async revokeGrant(
    grantId: string,
    reason: GrantRevocationReason = "user_revoked",
  ): Promise<GrantRegistryState | null> {
    this.syncError = null;
    let connectionId: string | null = null;
    let revokedVaultId: string | null = null;
    let sessionKey: string | null = null;
    const next = await this.mutateWithCas((current, now) => {
      const grant = current.grants[grantId];
      if (grant) {
        connectionId = grant.connectionId;
        revokedVaultId = grant.vaultId;
        sessionKey =
          current.connections[grant.connectionId]?.sessionKey ?? null;
      }
      return revokeVaultGrant(
        current,
        {
          grantId,
          reason,
          expectedGrantVersion: grant?.version,
        },
        now,
      );
    });

    if (next && revokedVaultId && sessionKey) {
      await this.clearBackgroundIfMatches(sessionKey, revokedVaultId);
    }
    if (next && connectionId && this.deps.isMultiVaultEnabled()) {
      await this.syncConnectionToRelay(connectionId);
    }
    return next;
  }

  async disconnectConnection(
    connectionId: string,
    reason: GrantRevocationReason = "connection_disconnected",
  ): Promise<GrantRegistryState | null> {
    this.syncError = null;
    let sessionKey: string | null = null;
    const next = await this.mutateWithCas((current, now) => {
      const conn = current.connections[connectionId];
      sessionKey = conn?.sessionKey ?? null;
      return revokeConnection(
        current,
        {
          connectionId,
          reason,
          expectedConnectionVersion: conn?.version,
        },
        now,
      );
    });

    if (sessionKey) {
      this.pendingSyncConnections.delete(connectionId);
      await this.clearBackgroundIfMatches(sessionKey);
      await this.revokeRelaySession(sessionKey);
    }
    return next;
  }

  async handleVaultDeleted(vaultId: string): Promise<void> {
    let affectedIds: string[] = [];
    const next = await this.mutateWithCas((current, now) => {
      const result = revokeVaultAcrossConnections(
        current,
        vaultId,
        "vault_deleted",
        now,
      );
      affectedIds = result.affectedConnectionIds;
      return result.state;
    }).catch(() => null);

    if (!next || affectedIds.length === 0) return;

    const now = this.deps.now();
    for (const connectionId of affectedIds) {
      const conn = next.connections[connectionId];
      if (!conn) continue;
      await this.clearBackgroundIfMatches(conn.sessionKey, vaultId);
      const remaining = buildRelayGrantSyncPayload(next, connectionId, now);
      if (remaining.grants.length > 0 && this.deps.isMultiVaultEnabled()) {
        await this.syncConnectionToRelay(connectionId);
      } else if (remaining.grants.length === 0) {
        await this.revokeRelaySession(conn.sessionKey);
      }
    }
  }

  async handleAiDisabled(): Promise<void> {
    const keysToRevoke: string[] = [];
    await this.mutateWithCas((current, now) => {
      for (const conn of Object.values(current.connections)) {
        if (conn.revokedAt === undefined) keysToRevoke.push(conn.sessionKey);
      }
      return revokeAllGrants(current, "ai_disabled", now);
    }).catch(() => null);

    this.pendingSyncConnections.clear();
    await this.inTransaction(async () => {
      await this.deps.table.delete(CHAT_BRIDGE_BACKGROUND_KEY);
    });
    await Promise.all(keysToRevoke.map((key) => this.revokeRelaySession(key)));
  }

  /**
   * Resets a corrupt grant registry so the user can recover safely.
   * Also clears the background slot and revokes any tab share on the relay.
   */
  async resetCorruptRegistry(): Promise<void> {
    const bgRow = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
    const bgShare = toLegacyShareFromBackground(bgRow?.value);
    const tabShare = parseLegacyTabShare(
      this.deps.tabStorage.getItem(CHAT_BRIDGE_SHARE_KEY),
    );
    const empty = createEmptyGrantRegistry(true);
    const now = this.deps.now();
    await this.inTransaction(async () => {
      await this.deps.table.delete(CHAT_BRIDGE_BACKGROUND_KEY);
      await this.deps.table.put({
        key: CHAT_BRIDGE_GRANTS_KEY,
        value: empty,
        updatedAt: now,
      });
    });
    this.pendingSyncConnections.clear();
    this.syncError = null;
    this.applyLoadedState(empty, false);
    this.deps.notifyRegistryChanged();
    if (bgShare) await this.revokeRelaySession(bgShare.key);
    if (tabShare && tabShare.key !== bgShare?.key) {
      await this.revokeRelaySession(tabShare.key);
    }
  }

  async flushPendingSyncs(): Promise<void> {
    if (!this.deps.isMultiVaultEnabled() || !this.deps.isOnline()) return;
    for (const connectionId of [...this.pendingSyncConnections]) {
      await this.syncConnectionToRelay(connectionId);
    }
  }

  private async clearBackgroundIfMatches(
    sessionKey: string,
    vaultId?: string,
  ): Promise<void> {
    await this.inTransaction(async () => {
      const row = await this.deps.table.get(CHAT_BRIDGE_BACKGROUND_KEY);
      const saved = row?.value as Partial<StoredBackgroundShare> | undefined;
      if (!saved || saved.key !== sessionKey) return;
      if (vaultId && saved.grant?.vaultId !== vaultId) return;
      await this.deps.table.delete(CHAT_BRIDGE_BACKGROUND_KEY);
    });
  }

  private async revokeRelaySession(sessionKey: string): Promise<void> {
    try {
      await this.deps.fetch(this.deps.relayUrl + "/revoke", {
        method: "POST",
        body: new URLSearchParams({ key: sessionKey }),
        credentials: "omit",
        keepalive: true,
      });
    } catch {
      // Best-effort relay cleanup; local grant registry is already revoked.
    }
  }

  private async syncRelayAttempt(
    connection: ClientConnectionRecord,
    payload: ReturnType<typeof buildRelayGrantSyncPayload>,
    connectionId: string,
    attempt: number,
  ): Promise<boolean | "retry"> {
    let response: Response;
    try {
      response = await this.deps.fetch(this.deps.relayUrl + "/grants/sync", {
        method: "POST",
        body: new URLSearchParams({
          key: connection.sessionKey,
          payload: JSON.stringify(payload),
        }),
        credentials: "omit",
      });
    } catch {
      this.pendingSyncConnections.add(connectionId);
      this.syncError =
        "Could not sync vault permissions to the relay while offline. Changes will retry automatically when online.";
      return false;
    }

    if (response.ok) {
      this.pendingSyncConnections.delete(connectionId);
      this.syncError = null;
      return true;
    }
    if (response.status === 409 && attempt < MAX_CAS_RETRIES) {
      const body = (await response.json().catch(() => null)) as {
        currentVersion?: unknown;
      } | null;
      const remoteVersion =
        typeof body?.currentVersion === "number" &&
        Number.isSafeInteger(body.currentVersion)
          ? body.currentVersion
          : payload.version;
      await this.mutateWithCas((latest) => ({
        ...latest,
        syncVersion: Math.max(latest.syncVersion, remoteVersion) + 1,
      }));
      return "retry";
    }
    if (response.status === 410 || response.status === 403) {
      await this.mutateWithCas((latest, now) =>
        revokeConnection(latest, { connectionId, reason: "expired" }, now),
      ).catch(() => undefined);
      this.pendingSyncConnections.delete(connectionId);
      return false;
    }
    this.pendingSyncConnections.add(connectionId);
    this.syncError =
      "The relay rejected or failed to confirm the permission update.";
    return false;
  }

  private async syncConnectionToRelay(connectionId: string): Promise<boolean> {
    if (!this.deps.isMultiVaultEnabled()) return true;
    if (!this.deps.isOnline()) {
      this.pendingSyncConnections.add(connectionId);
      return false;
    }

    for (let attempt = 0; attempt <= MAX_CAS_RETRIES; attempt++) {
      const state = this.registry;
      if (!state) return false;
      const connection = state.connections[connectionId];
      if (!connection || connection.revokedAt !== undefined) {
        this.pendingSyncConnections.delete(connectionId);
        return true;
      }

      const payload = buildRelayGrantSyncPayload(
        state,
        connectionId,
        this.deps.now(),
      );
      const result = await this.syncRelayAttempt(
        connection,
        payload,
        connectionId,
        attempt,
      );
      if (result === "retry") continue;
      return result;
    }
    return false;
  }
}

export const chatBridgeGrantsStore = new ChatBridgeGrantsStore();
