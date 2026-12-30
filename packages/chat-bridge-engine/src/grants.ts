import {
  MAX_VAULT_GRANTS,
  MAX_VAULT_ID_LENGTH,
  parseRelayGrantSummary,
  type ClientConnectionRecord,
  type GrantRegistryState,
  type GrantRevocationReason,
  type RelayGrantSummary,
  type RelayGrantSyncPayload,
  type VaultGrantRecord,
  type VaultGrantScope,
} from "schema";

export type GrantRegistryErrorCode =
  | "invalid_input"
  | "connection_not_found"
  | "connection_revoked"
  | "connection_expired"
  | "grant_not_found"
  | "grant_revoked"
  | "duplicate_vault_grant"
  | "scope_escalation"
  | "version_conflict"
  | "limit_exceeded";

export class GrantRegistryError extends Error {
  readonly code: GrantRegistryErrorCode;

  constructor(code: GrantRegistryErrorCode, message: string) {
    super(message);
    this.name = "GrantRegistryError";
    this.code = code;
  }
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function assertValidId(value: string, label: string, maxLength = 128): void {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > maxLength ||
    value.trim().length === 0 ||
    hasControlChars(value)
  ) {
    throw new GrantRegistryError("invalid_input", `Invalid ${label}.`);
  }
}

function assertPositiveInt(value: number, label: string): void {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new GrantRegistryError(
      "invalid_input",
      `${label} must be a positive safe integer.`,
    );
  }
}

function assertFiniteTimestamp(value: number, label: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new GrantRegistryError(
      "invalid_input",
      `${label} must be a finite non-negative timestamp.`,
    );
  }
}

function makeUuid(createId?: () => string): string {
  return createId ? createId() : crypto.randomUUID();
}

function pruneRevokedGrantsIfFull(
  grants: Record<string, VaultGrantRecord>,
): Record<string, VaultGrantRecord> {
  const entries = Object.entries(grants);
  if (entries.length < MAX_VAULT_GRANTS) return grants;

  const revoked = entries
    .filter(([, grant]) => grant.revokedAt !== undefined)
    .sort(([, a], [, b]) => (a.revokedAt ?? 0) - (b.revokedAt ?? 0));
  if (revoked.length === 0) {
    throw new GrantRegistryError(
      "limit_exceeded",
      `Cannot exceed ${MAX_VAULT_GRANTS} stored vault grants.`,
    );
  }
  const next = { ...grants };
  const needed = entries.length - MAX_VAULT_GRANTS + 1;
  for (let i = 0; i < needed && i < revoked.length; i++) {
    delete next[revoked[i][0]];
  }
  if (Object.keys(next).length >= MAX_VAULT_GRANTS) {
    throw new GrantRegistryError(
      "limit_exceeded",
      `Cannot exceed ${MAX_VAULT_GRANTS} stored vault grants.`,
    );
  }
  return next;
}

export function createEmptyGrantRegistry(
  migratedFromLegacy = true,
): GrantRegistryState {
  return {
    schemaVersion: 1,
    migratedFromLegacy,
    connections: {},
    grants: {},
    syncVersion: 0,
  };
}

export interface LegacyShareInput {
  key: string;
  grant: { vaultId: string; expiresAt: number };
  canWrite?: boolean;
  clientId?: string | null;
  clientName?: string | null;
  oauthScopeCeiling?: VaultGrantScope;
}

export interface LegacyMigrationInput {
  legacyShare: LegacyShareInput | null;
  acceptedKeys?: readonly string[];
  now: number;
  createGrantId?: () => string;
}

/**
 * Losslessly migrates an existing single-vault share into a GrantRegistryState.
 * Never enumerates or adds any other vault. Missing `canWrite` defaults strictly
 * to `"read"` (least privilege).
 */
export function createLegacyMigratedRegistry({
  legacyShare,
  acceptedKeys = [],
  now,
  createGrantId,
}: LegacyMigrationInput): GrantRegistryState {
  assertFiniteTimestamp(now, "now");
  if (!legacyShare) {
    return createEmptyGrantRegistry(true);
  }
  const { key, grant } = legacyShare;
  assertValidId(key, "sessionKey", 256);
  assertValidId(grant.vaultId, "vaultId", MAX_VAULT_ID_LENGTH);
  assertFiniteTimestamp(grant.expiresAt, "expiresAt");

  const dotIndex = key.indexOf(".");
  const connectionId = dotIndex > 0 ? key.slice(0, dotIndex) : key;
  assertValidId(connectionId, "connectionId", MAX_VAULT_ID_LENGTH);

  const requestedScope: VaultGrantScope =
    legacyShare.canWrite === true ? "read_write" : "read";
  const oauthScopeCeiling: VaultGrantScope =
    legacyShare.oauthScopeCeiling ?? requestedScope;
  const scope: VaultGrantScope =
    oauthScopeCeiling === "read" ? "read" : requestedScope;

  const clientName =
    typeof legacyShare.clientName === "string" &&
    legacyShare.clientName.trim().length > 0 &&
    !hasControlChars(legacyShare.clientName)
      ? legacyShare.clientName.trim().slice(0, 256)
      : "ChatGPT";

  const clientId =
    typeof legacyShare.clientId === "string" &&
    legacyShare.clientId.trim().length > 0 &&
    !hasControlChars(legacyShare.clientId)
      ? legacyShare.clientId.trim().slice(0, 256)
      : null;

  const grantId = makeUuid(createGrantId);
  assertValidId(grantId, "grantId", MAX_VAULT_ID_LENGTH);

  const connection: ClientConnectionRecord = {
    connectionId,
    sessionKey: key,
    clientId,
    clientName,
    oauthScopeCeiling,
    createdAt: now,
    expiresAt: grant.expiresAt,
    version: 1,
  };

  const vaultGrant: VaultGrantRecord = {
    grantId,
    connectionId,
    vaultId: grant.vaultId,
    scope,
    createdAt: now,
    updatedAt: now,
    expiresAt: grant.expiresAt,
    consentVersion: 1,
    imagesConsented: acceptedKeys.includes(key),
    version: 1,
  };

  return {
    schemaVersion: 1,
    migratedFromLegacy: true,
    connections: { [connectionId]: connection },
    grants: { [grantId]: vaultGrant },
    syncVersion: 0,
  };
}

export function isGrantActive(
  grant: VaultGrantRecord,
  connection: ClientConnectionRecord | undefined,
  now: number,
): boolean {
  if (!connection) return false;
  if (connection.revokedAt !== undefined) return false;
  if (now >= connection.expiresAt) return false;
  if (grant.connectionId !== connection.connectionId) return false;
  if (grant.revokedAt !== undefined) return false;
  if (now >= grant.expiresAt) return false;
  return true;
}

/**
 * Computes the effective scope as the intersection of grant scope and connection
 * OAuth ceiling. Returns `null` if either is revoked or expired. Never escalates.
 */
export function effectiveGrantScope(
  grant: VaultGrantRecord,
  connection: ClientConnectionRecord | undefined,
  now = Date.now(),
): VaultGrantScope | null {
  if (!isGrantActive(grant, connection, now)) return null;
  if (grant.scope === "read" || connection!.oauthScopeCeiling === "read") {
    return "read";
  }
  return "read_write";
}

export function validateRelayGrantSummary(
  summary: unknown,
): RelayGrantSummary | null {
  return parseRelayGrantSummary(summary);
}

export interface RegisterConnectionInput {
  connectionId: string;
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

export function registerConnectionWithGrant(
  state: GrantRegistryState,
  input: RegisterConnectionInput,
  now: number,
): GrantRegistryState {
  assertFiniteTimestamp(now, "now");
  assertValidId(input.connectionId, "connectionId", MAX_VAULT_ID_LENGTH);
  assertValidId(input.sessionKey, "sessionKey", 256);
  if (input.clientId !== null) {
    assertValidId(input.clientId, "clientId", 256);
  }
  assertValidId(input.clientName, "clientName", 256);
  assertValidId(input.vaultId, "vaultId", MAX_VAULT_ID_LENGTH);
  assertFiniteTimestamp(input.expiresAt, "expiresAt");
  assertPositiveInt(input.consentVersion, "consentVersion");
  if (input.expiresAt <= now) {
    throw new GrantRegistryError(
      "connection_expired",
      "Cannot register an already-expired connection.",
    );
  }
  if (
    input.scope === "read_write" &&
    input.oauthScopeCeiling !== "read_write"
  ) {
    throw new GrantRegistryError(
      "scope_escalation",
      "Grant scope cannot exceed the connection's OAuth scope ceiling.",
    );
  }

  const grantId = input.grantId ?? makeUuid();
  assertValidId(grantId, "grantId", MAX_VAULT_ID_LENGTH);

  let nextGrants = { ...state.grants };
  // Replace any pre-existing non-revoked grant if re-registering same connectionId.
  for (const [id, existing] of Object.entries(nextGrants)) {
    if (
      existing.connectionId === input.connectionId &&
      existing.revokedAt === undefined
    ) {
      nextGrants[id] = {
        ...existing,
        revokedAt: now,
        revokedReason: "migrated_replaced",
        updatedAt: now,
        version: existing.version + 1,
      };
    }
  }
  nextGrants = pruneRevokedGrantsIfFull(nextGrants);

  const prevConn = state.connections[input.connectionId];
  const connection: ClientConnectionRecord = {
    connectionId: input.connectionId,
    sessionKey: input.sessionKey,
    clientId: input.clientId,
    clientName: input.clientName.trim(),
    oauthScopeCeiling: input.oauthScopeCeiling,
    createdAt: prevConn?.createdAt ?? now,
    expiresAt: input.expiresAt,
    version: prevConn ? prevConn.version + 1 : 1,
  };

  const grant: VaultGrantRecord = {
    grantId,
    connectionId: input.connectionId,
    vaultId: input.vaultId,
    scope: input.scope,
    createdAt: now,
    updatedAt: now,
    expiresAt: input.expiresAt,
    consentVersion: input.consentVersion,
    imagesConsented: input.imagesConsented,
    version: 1,
  };

  nextGrants[grantId] = grant;
  return {
    ...state,
    connections: {
      ...state.connections,
      [input.connectionId]: connection,
    },
    grants: nextGrants,
    syncVersion: state.syncVersion + 1,
  };
}

export function renewConnectionExpiry(
  state: GrantRegistryState,
  connectionId: string,
  expiresAt: number,
  now: number,
): GrantRegistryState {
  assertFiniteTimestamp(expiresAt, "expiresAt");
  assertFiniteTimestamp(now, "now");
  const connection = state.connections[connectionId];
  if (!connection) {
    throw new GrantRegistryError(
      "connection_not_found",
      `Connection ${connectionId} not found.`,
    );
  }
  if (connection.revokedAt !== undefined) {
    throw new GrantRegistryError(
      "connection_revoked",
      `Connection ${connectionId} is revoked.`,
    );
  }
  if (expiresAt === connection.expiresAt) return state;

  const nextGrants: Record<string, VaultGrantRecord> = { ...state.grants };
  for (const [id, grant] of Object.entries(nextGrants)) {
    if (grant.connectionId !== connectionId || grant.revokedAt !== undefined) {
      continue;
    }
    const nextGrantExpiry =
      expiresAt > connection.expiresAt
        ? Math.max(grant.expiresAt, expiresAt)
        : Math.min(grant.expiresAt, expiresAt);
    if (nextGrantExpiry !== grant.expiresAt) {
      nextGrants[id] = {
        ...grant,
        expiresAt: nextGrantExpiry,
        updatedAt: now,
        version: grant.version + 1,
      };
    }
  }

  return {
    ...state,
    connections: {
      ...state.connections,
      [connectionId]: {
        ...connection,
        expiresAt,
        version: connection.version + 1,
      },
    },
    grants: nextGrants,
    syncVersion: state.syncVersion + 1,
  };
}

export interface AddVaultGrantInput {
  connectionId: string;
  vaultId: string;
  scope: VaultGrantScope;
  expiresAt?: number;
  consentVersion: number;
  imagesConsented: boolean;
  grantId?: string;
  expectedConnectionVersion?: number;
}

function assertGrantCanBeAdded(
  state: GrantRegistryState,
  input: AddVaultGrantInput,
  now: number,
): ClientConnectionRecord {
  assertFiniteTimestamp(now, "now");
  assertValidId(input.connectionId, "connectionId", MAX_VAULT_ID_LENGTH);
  assertValidId(input.vaultId, "vaultId", MAX_VAULT_ID_LENGTH);
  assertPositiveInt(input.consentVersion, "consentVersion");

  const connection = state.connections[input.connectionId];
  if (!connection) {
    throw new GrantRegistryError(
      "connection_not_found",
      `Connection ${input.connectionId} not found.`,
    );
  }
  if (
    input.expectedConnectionVersion !== undefined &&
    connection.version !== input.expectedConnectionVersion
  ) {
    throw new GrantRegistryError(
      "version_conflict",
      "Connection was modified concurrently.",
    );
  }
  if (connection.revokedAt !== undefined) {
    throw new GrantRegistryError(
      "connection_revoked",
      "Cannot add a vault grant to a revoked connection.",
    );
  }
  if (now >= connection.expiresAt) {
    throw new GrantRegistryError(
      "connection_expired",
      "Cannot add a vault grant to an expired connection.",
    );
  }
  if (
    input.scope === "read_write" &&
    connection.oauthScopeCeiling !== "read_write"
  ) {
    throw new GrantRegistryError(
      "scope_escalation",
      "Requested scope exceeds the connection OAuth ceiling.",
    );
  }
  return connection;
}

export function addVaultGrant(
  state: GrantRegistryState,
  input: AddVaultGrantInput,
  now: number,
): GrantRegistryState {
  const connection = assertGrantCanBeAdded(state, input, now);

  let nextGrants = { ...state.grants };
  for (const [existingId, existing] of Object.entries(nextGrants)) {
    if (
      existing.connectionId === input.connectionId &&
      existing.vaultId === input.vaultId &&
      existing.revokedAt === undefined
    ) {
      if (now < existing.expiresAt) {
        throw new GrantRegistryError(
          "duplicate_vault_grant",
          `Vault ${input.vaultId} already has an active grant on this connection.`,
        );
      }
      nextGrants[existingId] = {
        ...existing,
        revokedAt: now,
        revokedReason: "expired",
        updatedAt: now,
        version: existing.version + 1,
      };
    }
  }

  nextGrants = pruneRevokedGrantsIfFull(nextGrants);

  const rawExpiresAt = input.expiresAt ?? connection.expiresAt;
  assertFiniteTimestamp(rawExpiresAt, "expiresAt");
  const expiresAt = Math.min(rawExpiresAt, connection.expiresAt);
  if (expiresAt <= now) {
    throw new GrantRegistryError(
      "connection_expired",
      "Grant expiry must be in the future.",
    );
  }

  const grantId = input.grantId ?? makeUuid();
  assertValidId(grantId, "grantId", MAX_VAULT_ID_LENGTH);
  if (nextGrants[grantId]) {
    throw new GrantRegistryError(
      "invalid_input",
      `Grant ID ${grantId} already exists.`,
    );
  }

  nextGrants[grantId] = {
    grantId,
    connectionId: input.connectionId,
    vaultId: input.vaultId,
    scope: input.scope,
    createdAt: now,
    updatedAt: now,
    expiresAt,
    consentVersion: input.consentVersion,
    imagesConsented: input.imagesConsented,
    version: 1,
  };

  return {
    ...state,
    grants: nextGrants,
    syncVersion: state.syncVersion + 1,
  };
}

export interface UpdateVaultGrantScopeInput {
  grantId: string;
  scope: VaultGrantScope;
  consentVersion?: number;
  expectedGrantVersion?: number;
}

export function updateVaultGrantScope(
  state: GrantRegistryState,
  input: UpdateVaultGrantScopeInput,
  now: number,
): GrantRegistryState {
  assertFiniteTimestamp(now, "now");
  const grant = state.grants[input.grantId];
  if (!grant) {
    throw new GrantRegistryError(
      "grant_not_found",
      `Grant ${input.grantId} not found.`,
    );
  }
  if (
    input.expectedGrantVersion !== undefined &&
    grant.version !== input.expectedGrantVersion
  ) {
    throw new GrantRegistryError(
      "version_conflict",
      "Grant was modified concurrently.",
    );
  }
  const connection = state.connections[grant.connectionId];
  if (!connection) {
    throw new GrantRegistryError(
      "connection_not_found",
      `Connection ${grant.connectionId} not found.`,
    );
  }
  if (connection.revokedAt !== undefined) {
    throw new GrantRegistryError(
      "connection_revoked",
      "Cannot update a grant on a revoked connection.",
    );
  }
  if (now >= connection.expiresAt) {
    throw new GrantRegistryError(
      "connection_expired",
      "Cannot update a grant on an expired connection.",
    );
  }
  if (grant.revokedAt !== undefined) {
    throw new GrantRegistryError(
      "grant_revoked",
      "Cannot update a revoked grant.",
    );
  }
  if (now >= grant.expiresAt) {
    throw new GrantRegistryError(
      "grant_revoked",
      "Cannot update an expired grant.",
    );
  }
  if (
    input.scope === "read_write" &&
    connection.oauthScopeCeiling !== "read_write"
  ) {
    throw new GrantRegistryError(
      "scope_escalation",
      "Cannot escalate scope above the connection's OAuth ceiling.",
    );
  }
  if (input.consentVersion !== undefined) {
    assertPositiveInt(input.consentVersion, "consentVersion");
  }
  if (grant.scope === input.scope) {
    return state;
  }

  return {
    ...state,
    grants: {
      ...state.grants,
      [grant.grantId]: {
        ...grant,
        scope: input.scope,
        updatedAt: now,
        consentVersion: input.consentVersion ?? grant.consentVersion,
        version: grant.version + 1,
      },
    },
    syncVersion: state.syncVersion + 1,
  };
}

export interface RevokeVaultGrantInput {
  grantId: string;
  reason?: GrantRevocationReason;
  expectedGrantVersion?: number;
}

export function revokeVaultGrant(
  state: GrantRegistryState,
  input: RevokeVaultGrantInput,
  now: number,
): GrantRegistryState {
  assertFiniteTimestamp(now, "now");
  const grant = state.grants[input.grantId];
  if (!grant) {
    throw new GrantRegistryError(
      "grant_not_found",
      `Grant ${input.grantId} not found.`,
    );
  }
  if (
    input.expectedGrantVersion !== undefined &&
    grant.version !== input.expectedGrantVersion
  ) {
    throw new GrantRegistryError(
      "version_conflict",
      "Grant was modified concurrently.",
    );
  }
  if (grant.revokedAt !== undefined) {
    return state;
  }

  return {
    ...state,
    grants: {
      ...state.grants,
      [grant.grantId]: {
        ...grant,
        revokedAt: now,
        revokedReason: input.reason ?? "user_revoked",
        updatedAt: now,
        version: grant.version + 1,
      },
    },
    syncVersion: state.syncVersion + 1,
  };
}

export interface RevokeConnectionInput {
  connectionId: string;
  reason?: GrantRevocationReason;
  expectedConnectionVersion?: number;
}

export function revokeConnection(
  state: GrantRegistryState,
  input: RevokeConnectionInput,
  now: number,
): GrantRegistryState {
  assertFiniteTimestamp(now, "now");
  const connection = state.connections[input.connectionId];
  if (!connection) {
    throw new GrantRegistryError(
      "connection_not_found",
      `Connection ${input.connectionId} not found.`,
    );
  }
  if (
    input.expectedConnectionVersion !== undefined &&
    connection.version !== input.expectedConnectionVersion
  ) {
    throw new GrantRegistryError(
      "version_conflict",
      "Connection was modified concurrently.",
    );
  }
  const reason = input.reason ?? "connection_disconnected";
  let changed = connection.revokedAt === undefined;
  const nextConnections: Record<string, ClientConnectionRecord> = {
    ...state.connections,
    [connection.connectionId]:
      connection.revokedAt === undefined
        ? {
            ...connection,
            revokedAt: now,
            revokedReason: reason,
            version: connection.version + 1,
          }
        : connection,
  };

  const nextGrants: Record<string, VaultGrantRecord> = { ...state.grants };
  for (const [grantId, grant] of Object.entries(nextGrants)) {
    if (
      grant.connectionId === input.connectionId &&
      grant.revokedAt === undefined
    ) {
      changed = true;
      nextGrants[grantId] = {
        ...grant,
        revokedAt: now,
        revokedReason: reason,
        updatedAt: now,
        version: grant.version + 1,
      };
    }
  }

  if (!changed) return state;
  return {
    ...state,
    connections: nextConnections,
    grants: nextGrants,
    syncVersion: state.syncVersion + 1,
  };
}

export function revokeVaultAcrossConnections(
  state: GrantRegistryState,
  vaultId: string,
  reason: GrantRevocationReason = "vault_deleted",
  now: number = Date.now(),
): { state: GrantRegistryState; affectedConnectionIds: string[] } {
  assertFiniteTimestamp(now, "now");
  const affected = new Set<string>();
  const nextGrants: Record<string, VaultGrantRecord> = { ...state.grants };

  for (const [grantId, grant] of Object.entries(nextGrants)) {
    if (grant.vaultId === vaultId && grant.revokedAt === undefined) {
      affected.add(grant.connectionId);
      nextGrants[grantId] = {
        ...grant,
        revokedAt: now,
        revokedReason: reason,
        updatedAt: now,
        version: grant.version + 1,
      };
    }
  }

  if (affected.size === 0) {
    return { state, affectedConnectionIds: [] };
  }

  return {
    state: {
      ...state,
      grants: nextGrants,
      syncVersion: state.syncVersion + 1,
    },
    affectedConnectionIds: [...affected],
  };
}

export function revokeAllGrants(
  state: GrantRegistryState,
  reason: GrantRevocationReason = "ai_disabled",
  now: number = Date.now(),
): GrantRegistryState {
  assertFiniteTimestamp(now, "now");
  let changed = false;
  const nextConnections: Record<string, ClientConnectionRecord> = {};
  for (const [id, connection] of Object.entries(state.connections)) {
    if (connection.revokedAt === undefined) {
      changed = true;
      nextConnections[id] = {
        ...connection,
        revokedAt: now,
        revokedReason: reason,
        version: connection.version + 1,
      };
    } else {
      nextConnections[id] = connection;
    }
  }

  const nextGrants: Record<string, VaultGrantRecord> = {};
  for (const [id, grant] of Object.entries(state.grants)) {
    if (grant.revokedAt === undefined) {
      changed = true;
      nextGrants[id] = {
        ...grant,
        revokedAt: now,
        revokedReason: reason,
        updatedAt: now,
        version: grant.version + 1,
      };
    } else {
      nextGrants[id] = grant;
    }
  }

  if (!changed) return state;
  return {
    ...state,
    connections: nextConnections,
    grants: nextGrants,
    syncVersion: state.syncVersion + 1,
  };
}

export function buildRelayGrantSyncPayload(
  state: GrantRegistryState,
  connectionId: string,
  now = Date.now(),
): RelayGrantSyncPayload {
  const connection = state.connections[connectionId];
  const version = Math.max(1, state.syncVersion);
  if (
    !connection ||
    connection.revokedAt !== undefined ||
    now >= connection.expiresAt
  ) {
    return { version, grants: [] };
  }

  const activeGrants: RelayGrantSummary[] = [];
  for (const grant of Object.values(state.grants)) {
    if (grant.connectionId !== connectionId) continue;
    const scope = effectiveGrantScope(grant, connection, now);
    if (!scope) continue;
    activeGrants.push({
      grantId: grant.grantId,
      vaultId: grant.vaultId,
      scope,
      expiresAt: Math.min(grant.expiresAt, connection.expiresAt),
    });
  }

  return {
    version,
    grants: activeGrants,
  };
}
