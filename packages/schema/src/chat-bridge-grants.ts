export const VAULT_GRANT_SCOPES = ["read", "read_write"] as const;
export type VaultGrantScope = (typeof VAULT_GRANT_SCOPES)[number];

export const GRANT_REVOCATION_REASONS = [
  "user_revoked",
  "connection_disconnected",
  "vault_deleted",
  "expired",
  "ai_disabled",
  "migrated_replaced",
] as const;
export type GrantRevocationReason = (typeof GRANT_REVOCATION_REASONS)[number];

export const MAX_VAULT_GRANTS = 64;
export const MAX_VAULT_ID_LENGTH = 128;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export interface VaultGrantRecord {
  readonly grantId: string;
  readonly connectionId: string;
  readonly vaultId: string;
  scope: VaultGrantScope;
  readonly createdAt: number;
  updatedAt: number;
  expiresAt: number;
  readonly consentVersion: number;
  readonly imagesConsented: boolean;
  revokedAt?: number;
  revokedReason?: GrantRevocationReason;
  version: number;
}

export interface ClientConnectionRecord {
  readonly connectionId: string;
  readonly sessionKey: string;
  readonly clientId: string | null;
  readonly clientName: string;
  readonly oauthScopeCeiling: VaultGrantScope;
  readonly createdAt: number;
  expiresAt: number;
  revokedAt?: number;
  revokedReason?: GrantRevocationReason;
  version: number;
}

export interface GrantRegistryState {
  readonly schemaVersion: 1;
  readonly migratedFromLegacy: boolean;
  connections: Record<string, ClientConnectionRecord>;
  grants: Record<string, VaultGrantRecord>;
  /** Monotonic revision sent to relay on /grants/sync to reject stale/replayed syncs. */
  syncVersion: number;
}

/** Minimal metadata allowed to leave the device for relay routing. NO vault names, lore, or images. */
export interface RelayGrantSummary {
  readonly grantId: string;
  readonly vaultId: string;
  readonly scope: VaultGrantScope;
  readonly expiresAt: number;
}

export interface RelayGrantSyncPayload {
  readonly version: number;
  readonly grants: RelayGrantSummary[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasOnlyKeys(
  record: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): boolean {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) return false;
  }
  return true;
}

function isValidIdentifier(
  value: unknown,
  maxLength = MAX_VAULT_ID_LENGTH,
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value.trim().length > 0 &&
    !hasControlChars(value)
  );
}

function isValidTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isVaultGrantScope(value: unknown): value is VaultGrantScope {
  return (
    typeof value === "string" &&
    (VAULT_GRANT_SCOPES as readonly string[]).includes(value)
  );
}

function isRevocationReason(value: unknown): value is GrantRevocationReason {
  return (
    typeof value === "string" &&
    (GRANT_REVOCATION_REASONS as readonly string[]).includes(value)
  );
}

const RELAY_SUMMARY_KEYS = new Set([
  "grantId",
  "vaultId",
  "scope",
  "expiresAt",
]);

export function parseRelayGrantSummary(raw: unknown): RelayGrantSummary | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, RELAY_SUMMARY_KEYS)) {
    return null;
  }
  const { grantId, vaultId, scope, expiresAt } = raw;
  if (
    !isValidIdentifier(grantId, MAX_VAULT_ID_LENGTH) ||
    !isValidIdentifier(vaultId, MAX_VAULT_ID_LENGTH) ||
    !isVaultGrantScope(scope) ||
    !isValidTimestamp(expiresAt)
  ) {
    return null;
  }
  return { grantId, vaultId, scope, expiresAt };
}

const RELAY_SYNC_PAYLOAD_KEYS = new Set(["version", "grants"]);

export function parseRelayGrantSyncPayload(
  raw: unknown,
): RelayGrantSyncPayload | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, RELAY_SYNC_PAYLOAD_KEYS)) {
    return null;
  }
  const { version, grants } = raw;
  if (
    !isPositiveSafeInt(version) ||
    !Array.isArray(grants) ||
    grants.length > MAX_VAULT_GRANTS
  ) {
    return null;
  }
  const parsedGrants: RelayGrantSummary[] = [];
  const seenVaultIds = new Set<string>();
  for (const item of grants) {
    const parsed = parseRelayGrantSummary(item);
    if (!parsed || seenVaultIds.has(parsed.vaultId)) {
      return null;
    }
    seenVaultIds.add(parsed.vaultId);
    parsedGrants.push(parsed);
  }
  return { version, grants: parsedGrants };
}

const VAULT_GRANT_KEYS = new Set([
  "grantId",
  "connectionId",
  "vaultId",
  "scope",
  "createdAt",
  "updatedAt",
  "expiresAt",
  "consentVersion",
  "imagesConsented",
  "revokedAt",
  "revokedReason",
  "version",
]);

function parseVaultGrantRecord(raw: unknown): VaultGrantRecord | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, VAULT_GRANT_KEYS)) {
    return null;
  }
  const {
    grantId,
    connectionId,
    vaultId,
    scope,
    createdAt,
    updatedAt,
    expiresAt,
    consentVersion,
    imagesConsented,
    revokedAt,
    revokedReason,
    version,
  } = raw;
  if (
    !isValidIdentifier(grantId, MAX_VAULT_ID_LENGTH) ||
    !isValidIdentifier(connectionId, MAX_VAULT_ID_LENGTH) ||
    !isValidIdentifier(vaultId, MAX_VAULT_ID_LENGTH) ||
    !isVaultGrantScope(scope) ||
    !isValidTimestamp(createdAt) ||
    !isValidTimestamp(updatedAt) ||
    !isValidTimestamp(expiresAt) ||
    !isPositiveSafeInt(consentVersion) ||
    typeof imagesConsented !== "boolean" ||
    !isPositiveSafeInt(version)
  ) {
    return null;
  }
  const hasRevokedAt = revokedAt !== undefined;
  const hasRevokedReason = revokedReason !== undefined;
  if (hasRevokedAt !== hasRevokedReason) return null;
  if (
    hasRevokedAt &&
    (!isValidTimestamp(revokedAt) || !isRevocationReason(revokedReason))
  ) {
    return null;
  }
  return {
    grantId,
    connectionId,
    vaultId,
    scope,
    createdAt,
    updatedAt,
    expiresAt,
    consentVersion,
    imagesConsented,
    version,
    ...(hasRevokedAt
      ? {
          revokedAt: revokedAt as number,
          revokedReason: revokedReason as GrantRevocationReason,
        }
      : {}),
  };
}

const CLIENT_CONNECTION_KEYS = new Set([
  "connectionId",
  "sessionKey",
  "clientId",
  "clientName",
  "oauthScopeCeiling",
  "createdAt",
  "expiresAt",
  "revokedAt",
  "revokedReason",
  "version",
]);

function parseClientConnectionRecord(
  raw: unknown,
): ClientConnectionRecord | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, CLIENT_CONNECTION_KEYS)) {
    return null;
  }
  const {
    connectionId,
    sessionKey,
    clientId,
    clientName,
    oauthScopeCeiling,
    createdAt,
    expiresAt,
    revokedAt,
    revokedReason,
    version,
  } = raw;
  if (
    !isValidIdentifier(connectionId, MAX_VAULT_ID_LENGTH) ||
    !isValidIdentifier(sessionKey, 256) ||
    (clientId !== null && !isValidIdentifier(clientId, 256)) ||
    !isValidIdentifier(clientName, 256) ||
    !isVaultGrantScope(oauthScopeCeiling) ||
    !isValidTimestamp(createdAt) ||
    !isValidTimestamp(expiresAt) ||
    !isPositiveSafeInt(version)
  ) {
    return null;
  }
  const hasRevokedAt = revokedAt !== undefined;
  const hasRevokedReason = revokedReason !== undefined;
  if (hasRevokedAt !== hasRevokedReason) return null;
  if (
    hasRevokedAt &&
    (!isValidTimestamp(revokedAt) || !isRevocationReason(revokedReason))
  ) {
    return null;
  }
  return {
    connectionId,
    sessionKey,
    clientId,
    clientName,
    oauthScopeCeiling,
    createdAt,
    expiresAt,
    version,
    ...(hasRevokedAt
      ? {
          revokedAt: revokedAt as number,
          revokedReason: revokedReason as GrantRevocationReason,
        }
      : {}),
  };
}

const REGISTRY_STATE_KEYS = new Set([
  "schemaVersion",
  "migratedFromLegacy",
  "connections",
  "grants",
  "syncVersion",
]);

function parseRegistryConnections(
  entries: [string, unknown][],
): Record<string, ClientConnectionRecord> | null {
  const parsedConnections: Record<string, ClientConnectionRecord> = {};
  for (const [key, value] of entries) {
    const parsed = parseClientConnectionRecord(value);
    if (!parsed || parsed.connectionId !== key) return null;
    parsedConnections[key] = parsed;
  }
  return parsedConnections;
}

function parseRegistryGrants(
  entries: [string, unknown][],
  connections: Record<string, ClientConnectionRecord>,
): Record<string, VaultGrantRecord> | null {
  const parsedGrants: Record<string, VaultGrantRecord> = {};
  const activeVaultKeys = new Set<string>();
  for (const [key, value] of entries) {
    const parsed = parseVaultGrantRecord(value);
    if (!parsed || parsed.grantId !== key) return null;
    const connection = connections[parsed.connectionId];
    if (!connection || parsed.expiresAt > connection.expiresAt) return null;
    if (parsed.revokedAt === undefined) {
      const compositeKey = `${parsed.connectionId}\u0000${parsed.vaultId}`;
      if (activeVaultKeys.has(compositeKey)) return null;
      activeVaultKeys.add(compositeKey);
    }
    parsedGrants[key] = parsed;
  }
  return parsedGrants;
}

export function parseGrantRegistryState(
  raw: unknown,
): GrantRegistryState | null {
  if (!isPlainObject(raw) || !hasOnlyKeys(raw, REGISTRY_STATE_KEYS)) {
    return null;
  }
  const {
    schemaVersion,
    migratedFromLegacy,
    connections,
    grants,
    syncVersion,
  } = raw;
  if (
    schemaVersion !== 1 ||
    typeof migratedFromLegacy !== "boolean" ||
    !isPlainObject(connections) ||
    !isPlainObject(grants) ||
    !isNonNegativeSafeInt(syncVersion)
  ) {
    return null;
  }

  const connectionEntries = Object.entries(connections);
  const grantEntries = Object.entries(grants);
  if (
    connectionEntries.length > MAX_VAULT_GRANTS ||
    grantEntries.length > MAX_VAULT_GRANTS
  ) {
    return null;
  }

  const parsedConnections = parseRegistryConnections(connectionEntries);
  if (!parsedConnections) return null;
  const parsedGrants = parseRegistryGrants(grantEntries, parsedConnections);
  if (!parsedGrants) return null;

  return {
    schemaVersion: 1,
    migratedFromLegacy,
    connections: parsedConnections,
    grants: parsedGrants,
    syncVersion,
  };
}
