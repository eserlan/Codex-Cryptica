import {
  computeVaultTag,
  isV1RevisionFormat,
  SCOPED_REVISION_PREFIX,
  SCOPED_REVISION_RE,
  type GrantRegistryState,
  type RequestEnvelope,
  type VaultGrantScope,
  type VaultScopeErrorCode,
} from "schema";
import type { CreateRecord } from "./creations";
import type { CommitNote } from "./edits";
import {
  deriveFieldReadRevisionSha,
  deriveTruncatedRevisionSha,
  splitRevisionProofSuffix,
} from "./entity-revision";
import { effectiveGrantScope } from "./grants";
import type { CommitAliases } from "./alias-edits";
import type { CommitLabels } from "./label-edits";
import type { CommitMove } from "./move-edits";
import type { CommitRelationship } from "./relationship-edits";
import type { NoteSource, ShareGrant } from "./types";

export type VaultAvailabilityState =
  | "ready"
  | "paused"
  | "unavailable"
  | "permission_required"
  | "deleted";

export type VaultAccessAvailability = VaultAvailabilityState;

export interface VaultAccessStatus {
  readonly vaultId: string;
  /** Null if vault metadata cannot be read; never expose ungranted vaults. */
  readonly displayName: string | null;
  readonly availability: VaultAvailabilityState;
  readonly reason?: string;
}

/**
 * Seam for opening an authorised vault source by `RequestEnvelope` rather than
 * whichever vault happens to be open in the UI. Implemented in #6702 / #6703.
 */
export interface VaultAccessProvider {
  getAvailability(vaultId: string): Promise<VaultAccessStatus>;
  openScopedSource(envelope: RequestEnvelope): Promise<{
    source: NoteSource;
    commitNote?: CommitNote;
    commitLabels?: CommitLabels;
    commitAliases?: CommitAliases;
    commitMove?: CommitMove;
    commitRelationship?: CommitRelationship;
    createRecord?: CreateRecord;
    release(): void;
  } | null>;
}

export interface ImmutableRequestScope {
  readonly envelope: RequestEnvelope;
  readonly isMultiVault: boolean;
}

export interface ScopeContext {
  readonly envelope?: RequestEnvelope;
  readonly grant?: ShareGrant;
  readonly vaultId?: string;
  readonly grantId?: string;
  readonly scoped?: boolean;
  readonly requireExpectedVaultId?: boolean;
  readonly now?: () => number;
}

export type ScopeValidationResult =
  | { ok: true }
  | { ok: false; errorCode: VaultScopeErrorCode; message: string };

/**
 * Asserts that `expectedVaultId` (if required or provided) matches `actualVaultId`.
 * Fails closed before any read or write side effect.
 */
export function assertExpectedVaultId(options: {
  actualVaultId: string | null | undefined;
  expectedVaultId?: string;
  requireExpectedVaultId?: boolean;
}): ScopeValidationResult {
  const { actualVaultId, expectedVaultId, requireExpectedVaultId } = options;
  if (!actualVaultId) {
    return {
      ok: false,
      errorCode: "no_active_vault",
      message:
        "Nothing was changed. No active vault is authorised for this request.",
    };
  }
  if (requireExpectedVaultId && expectedVaultId === undefined) {
    return {
      ok: false,
      errorCode: "expected_vault_required",
      message:
        "Nothing was changed. expectedVaultId is required for mutations in multi-vault mode.",
    };
  }
  if (expectedVaultId !== undefined && expectedVaultId !== actualVaultId) {
    return {
      ok: false,
      errorCode: "vault_mismatch",
      message: `Nothing was changed. Active vault is ${actualVaultId}, not ${expectedVaultId}.`,
    };
  }
  return { ok: true };
}

/** Checks whether an immutable `RequestEnvelope` is unexpired and meets scope. */
export function isEnvelopeCurrent(
  envelope: RequestEnvelope | undefined,
  now: number,
  requireWrite = false,
): boolean {
  if (!envelope) return false;
  if (now >= envelope.expiresAt) return false;
  if (requireWrite && envelope.scope !== "read_write") return false;
  return true;
}

type ResolvedScopeResult =
  | { ok: true; scope: ImmutableRequestScope }
  | { ok: false; errorCode: VaultScopeErrorCode; message: string };

function resolveEnvelopeScope(
  envelope: RequestEnvelope,
  options: {
    expectedVaultId?: string;
    requireWrite: boolean;
    requireExpectedVaultId?: boolean;
    now: number;
  },
): ResolvedScopeResult {
  if (options.now >= envelope.expiresAt) {
    return {
      ok: false,
      errorCode: "grant_expired",
      message: "Nothing was changed. The vault grant has expired.",
    };
  }
  if (options.requireWrite && envelope.scope !== "read_write") {
    return {
      ok: false,
      errorCode: "insufficient_scope",
      message: "Nothing was changed. The grant for this vault is read-only.",
    };
  }
  const isMultiVault = envelope.contractVersion === 2;
  const expectedCheck = assertExpectedVaultId({
    actualVaultId: envelope.vaultId,
    expectedVaultId: options.expectedVaultId ?? envelope.expectedVaultId,
    requireExpectedVaultId:
      options.requireWrite && (isMultiVault || options.requireExpectedVaultId),
  });
  if (!expectedCheck.ok) return expectedCheck;
  return { ok: true, scope: { envelope, isMultiVault } };
}

function buildSyntheticEnvelope(
  grant: ShareGrant,
  effectiveScope: VaultGrantScope,
  options: {
    expectedVaultId?: string;
    requireExpectedVaultId?: boolean;
    now: number;
  },
): RequestEnvelope {
  return {
    contractVersion: options.requireExpectedVaultId ? 2 : 1,
    requestId: "",
    connectionId: grant.connectionId ?? "",
    clientId: grant.clientId ?? "",
    grantId: grant.grantId ?? "",
    vaultId: grant.vaultId,
    scope: effectiveScope,
    ...(options.expectedVaultId !== undefined
      ? { expectedVaultId: options.expectedVaultId }
      : {}),
    grantVersion: 0,
    admittedAt: options.now,
    expiresAt: grant.expiresAt,
  };
}

function resolveGrantScope(
  grant: ShareGrant,
  options: {
    expectedVaultId?: string;
    requireWrite: boolean;
    requireExpectedVaultId?: boolean;
    now: number;
  },
): ResolvedScopeResult {
  if (options.now >= grant.expiresAt) {
    return {
      ok: false,
      errorCode: "grant_expired",
      message: "Nothing was changed. The vault grant has expired.",
    };
  }
  const effectiveScope: VaultGrantScope = grant.scope ?? "read_write";
  if (options.requireWrite && effectiveScope !== "read_write") {
    return {
      ok: false,
      errorCode: "insufficient_scope",
      message: "Nothing was changed. The grant for this vault is read-only.",
    };
  }
  const expectedCheck = assertExpectedVaultId({
    actualVaultId: grant.vaultId,
    expectedVaultId: options.expectedVaultId,
    requireExpectedVaultId:
      options.requireWrite && options.requireExpectedVaultId,
  });
  if (!expectedCheck.ok) return expectedCheck;

  const syntheticEnvelope = buildSyntheticEnvelope(
    grant,
    effectiveScope,
    options,
  );
  return {
    ok: true,
    scope: {
      envelope: syntheticEnvelope,
      isMultiVault: syntheticEnvelope.contractVersion === 2,
    },
  };
}

/** Resolves and validates an immutable request scope from an envelope or legacy grant. */
export function resolveRequestScope(options: {
  envelope?: RequestEnvelope;
  grant?: ShareGrant;
  expectedVaultId?: string;
  requireWrite?: boolean;
  requireExpectedVaultId?: boolean;
  now?: number;
}): ResolvedScopeResult {
  const ctx = {
    expectedVaultId: options.expectedVaultId,
    requireWrite: options.requireWrite === true,
    requireExpectedVaultId: options.requireExpectedVaultId,
    now: options.now ?? Date.now(),
  };
  if (options.envelope) return resolveEnvelopeScope(options.envelope, ctx);
  if (!options.grant) {
    return {
      ok: false,
      errorCode: "no_active_vault",
      message: "Nothing was changed. No vault grant is active.",
    };
  }
  return resolveGrantScope(options.grant, ctx);
}

/**
 * Produces an idempotency receipt key isolated to `(vaultId, grantId, requestId)`
 * when scoped, falling back to `requestId` only in legacy single-vault mode.
 */
export function makeScopedReceiptKey(
  requestId: string,
  scope?: { vaultId?: string; grantId?: string; scoped?: boolean },
): string {
  if (!scope) return requestId;
  if (
    scope.scoped ||
    scope.vaultId !== undefined ||
    scope.grantId !== undefined
  ) {
    return `${scope.vaultId ?? ""}\0${scope.grantId ?? ""}\0${requestId}`;
  }
  return requestId;
}

/** Formats a vault-scoped revision token `v2:<vaultTag16>:<contentSha256>`. */
export async function makeScopedRevision(
  vaultId: string,
  contentSha256: string,
): Promise<string> {
  const tag = await computeVaultTag(vaultId);
  return `${SCOPED_REVISION_PREFIX}${tag}:${contentSha256.toLowerCase()}`;
}

/**
 * Verifies a presented revision against the target vault and expected content hash.
 * In multi-vault mode (`allowLegacyV1 = false`), unscoped v1 revisions and
 * wrong-vault `v2:` revisions are always rejected with zero fallback.
 */
export async function verifyScopedRevision(options: {
  presented: string;
  vaultId: string;
  expectedContentSha256: string;
  allowLegacyV1?: boolean;
}): Promise<boolean> {
  const {
    presented,
    vaultId,
    expectedContentSha256,
    allowLegacyV1 = false,
  } = options;
  const { base, mask, fieldRead, isV1FieldProof, invalidCombination } =
    splitRevisionProofSuffix(presented);
  if (invalidCombination) return false;
  const expectedSha = fieldRead
    ? await deriveFieldReadRevisionSha(expectedContentSha256, fieldRead)
    : mask
      ? await deriveTruncatedRevisionSha(expectedContentSha256, mask)
      : expectedContentSha256.toLowerCase();
  if (isV1FieldProof) {
    return allowLegacyV1 && base.toLowerCase() === expectedSha;
  }
  const v2Match = SCOPED_REVISION_RE.exec(base);
  if (v2Match) {
    const [, presentedTag, presentedSha] = v2Match;
    if (!vaultId) return false;
    const expectedTag = await computeVaultTag(vaultId);
    return (
      presentedTag.toLowerCase() === expectedTag &&
      presentedSha.toLowerCase() === expectedSha
    );
  }
  if (allowLegacyV1 && !fieldRead && isV1RevisionFormat(base)) {
    return base.toLowerCase() === expectedSha;
  }
  return false;
}

function findConnectionBySessionKey(
  registry: GrantRegistryState,
  sessionKey: string | undefined,
) {
  if (!sessionKey) return undefined;
  const prefix = sessionKey.split(".")[0];
  return Object.values(registry.connections).find(
    (conn) => conn.sessionKey === sessionKey || conn.connectionId === prefix,
  );
}

function findStoredGrantAndConnection(
  registry: GrantRegistryState,
  vaultId: string,
  now: number,
  grantId?: string,
  sessionKey?: string,
) {
  let grant = grantId ? registry.grants[grantId] : undefined;
  let connection = grant
    ? registry.connections[grant.connectionId]
    : findConnectionBySessionKey(registry, sessionKey);

  if (!grant && connection) {
    const connId = connection.connectionId;
    grant = Object.values(registry.grants).find(
      (g) =>
        g.connectionId === connId &&
        g.vaultId === vaultId &&
        g.revokedAt === undefined,
    );
  }

  if (!grant && !grantId && !sessionKey) {
    grant = Object.values(registry.grants).find((g) => {
      if (g.vaultId !== vaultId || g.revokedAt !== undefined) return false;
      const conn = registry.connections[g.connectionId];
      return conn ? effectiveGrantScope(g, conn, now) !== null : false;
    });
    if (grant) connection = registry.connections[grant.connectionId];
  }

  return { grant, connection };
}

function validateConnectionForGrant(
  connection: GrantRegistryState["connections"][string] | undefined,
  now: number,
): ScopeValidationResult | null {
  if (!connection) {
    return {
      ok: false,
      errorCode: "grant_revoked",
      message: "The connection for this queued change no longer exists.",
    };
  }
  if (connection.revokedAt !== undefined) {
    return {
      ok: false,
      errorCode: "grant_revoked",
      message: "The connection for this queued change was revoked.",
    };
  }
  if (now >= connection.expiresAt) {
    return {
      ok: false,
      errorCode: "grant_expired",
      message: "The connection for this queued change has expired.",
    };
  }
  return null;
}

function validateGrantRecord(
  grant: GrantRegistryState["grants"][string] | undefined,
  connection: GrantRegistryState["connections"][string],
  vaultId: string,
  now: number,
  requireWrite: boolean,
): ScopeValidationResult {
  if (!grant || grant.vaultId !== vaultId) {
    return {
      ok: false,
      errorCode: "grant_revoked",
      message: "No matching active vault grant exists for this queued change.",
    };
  }
  if (grant.revokedAt !== undefined) {
    return {
      ok: false,
      errorCode: "grant_revoked",
      message: "The vault grant for this queued change was revoked.",
    };
  }
  if (now >= grant.expiresAt) {
    return {
      ok: false,
      errorCode: "grant_expired",
      message: "The vault grant for this queued change has expired.",
    };
  }
  const effective = effectiveGrantScope(grant, connection, now);
  if (!effective) {
    return {
      ok: false,
      errorCode: "grant_revoked",
      message: "The vault grant for this queued change is no longer active.",
    };
  }
  if (requireWrite && effective !== "read_write") {
    return {
      ok: false,
      errorCode: "insufficient_scope",
      message: "The vault grant was downgraded to read-only.",
    };
  }
  return { ok: true };
}

/**
 * Validates that a queued/stored change's originating grant and connection remain
 * active, unexpired, and authorized for the target `vaultId` and `scope`.
 */
export function verifyStoredChangeGrant(options: {
  registry: GrantRegistryState | null;
  sessionKey?: string;
  vaultId: string;
  grantId?: string;
  now: number;
  requireWrite?: boolean;
}): ScopeValidationResult {
  const {
    registry,
    sessionKey,
    vaultId,
    grantId,
    now,
    requireWrite = true,
  } = options;
  if (!registry) {
    return grantId !== undefined
      ? {
          ok: false,
          errorCode: "grant_revoked",
          message:
            "Queued change grant cannot be verified without a grant registry.",
        }
      : { ok: true };
  }

  const { grant, connection } = findStoredGrantAndConnection(
    registry,
    vaultId,
    now,
    grantId,
    sessionKey,
  );
  const connError = validateConnectionForGrant(connection, now);
  if (connError) return connError;
  return validateGrantRecord(grant, connection!, vaultId, now, requireWrite);
}
