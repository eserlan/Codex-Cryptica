import { MCP_CONTRACT_VERSION } from "schema/src/chat-bridge-scope";
import { isMultiVaultEnabled } from "./grants.js";

const WRITE_TOOL_NAMES = new Set([
  "update_entity",
  "patch_entity_field",
  "update_entity_labels",
  "update_entity_aliases",
  "move_entity",
  "create_entity",
  "create_relationship",
  "update_relationship",
  "delete_relationship",
  "request_image_transfer",
  "add_entity_image",
  "update_entity_image",
  "detach_entity_image",
  "set_entity_map_image",
]);

function validateSessionClient(session, clientId) {
  if (!session) {
    return {
      ok: false,
      status: 410,
      errorCode: "grant_revoked",
      message: "This connection has ended. Pair again from Codex Cryptica.",
    };
  }
  if (!session.client || session.client.id !== clientId) {
    return {
      ok: false,
      status: 403,
      errorCode: "grant_revoked",
      message: "Client is not authorized for this connection.",
    };
  }
  return null;
}

function resolveLegacyScope(isWrite, clientCanWrite) {
  if (isWrite && !clientCanWrite) {
    return {
      ok: false,
      status: 403,
      errorCode: "insufficient_scope",
      message: "This connection may not make changes.",
    };
  }
  return { ok: true, multiVault: false, envelope: null };
}

function selectActiveGrant(allGrants, activeVaultId, now) {
  const activeGrants = allGrants.filter((g) => g.expiresAt > now);
  const targetVaultId =
    activeVaultId ?? (activeGrants.length > 0 ? activeGrants[0].vaultId : null);

  if (!targetVaultId) {
    const expiredAny = allGrants.some((g) => g.expiresAt <= now);
    return {
      ok: false,
      status: 403,
      errorCode: expiredAny ? "grant_expired" : "grant_revoked",
      message: expiredAny
        ? "All vault grants for this connection have expired."
        : "No active vault grant is available for this connection.",
    };
  }

  const grant = allGrants.find((g) => g.vaultId === targetVaultId);
  if (!grant) {
    return {
      ok: false,
      status: 403,
      errorCode: "grant_revoked",
      vaultId: targetVaultId,
      message: "The grant for the active vault was revoked.",
    };
  }
  if (grant.expiresAt <= now) {
    return {
      ok: false,
      status: 403,
      errorCode: "grant_expired",
      vaultId: targetVaultId,
      message: "The grant for the active vault has expired.",
    };
  }
  return { ok: true, grant, activeGrants };
}

function validateWriteGrant(
  grant,
  effectiveScope,
  contractVersion,
  expectedVaultId,
  isOnlyVault,
) {
  if (effectiveScope !== "read_write") {
    return {
      ok: false,
      status: 403,
      errorCode: "insufficient_scope",
      vaultId: grant.vaultId,
      contractVersion,
      message: "Nothing was changed. The grant for this vault is read-only.",
    };
  }
  if (contractVersion !== MCP_CONTRACT_VERSION) return null;
  if (expectedVaultId === undefined) {
    // With one vault connected there is no other that could be meant.
    if (isOnlyVault) return null;
    return {
      ok: false,
      status: 400,
      errorCode: "expected_vault_required",
      vaultId: grant.vaultId,
      contractVersion,
      message:
        "Nothing was changed. More than one vault is connected, so name the one to change in vaultId. Call list_vaults to see them.",
    };
  }
  if (expectedVaultId !== grant.vaultId) {
    return {
      ok: false,
      status: 409,
      errorCode: "vault_mismatch",
      vaultId: grant.vaultId,
      contractVersion,
      message: `Nothing was changed. Active vault is ${grant.vaultId}, not ${expectedVaultId}.`,
    };
  }
  return null;
}

/**
 * Resolves an immutable `RequestEnvelope` at relay admission from OAuth `props`,
 * DO `session`, DO `grantsState`, and session `activeVaultId`.
 * Tool arguments can never select or override `vaultId`; `expectedVaultId` is
 * strictly an equality assertion.
 */
function resolveUnregisteredGrantsScope(
  expectedVaultId,
  isWrite,
  clientCanWrite,
) {
  if (expectedVaultId !== undefined) {
    return {
      ok: false,
      status: 403,
      errorCode: "no_active_vault",
      message: "No active vault grant is registered for this connection.",
    };
  }
  return resolveLegacyScope(isWrite, clientCanWrite);
}

function validateExpectedVault(grant, contractVersion, expectedVaultId) {
  if (
    contractVersion !== MCP_CONTRACT_VERSION ||
    expectedVaultId === undefined ||
    expectedVaultId === grant.vaultId
  ) {
    return null;
  }
  return {
    ok: false,
    status: 409,
    errorCode: "vault_mismatch",
    vaultId: grant.vaultId,
    contractVersion,
    message: `Export refused. Active vault is ${grant.vaultId}, not ${expectedVaultId}.`,
  };
}

function buildAdmittedScopeResult({
  session,
  sessionId,
  clientId,
  grant,
  activeGrants,
  grantVersion,
  clientCanWrite,
  isWrite,
  expectedVaultId,
  protocolContractVersion,
  now,
}) {
  const forceMultiVault =
    activeGrants.length > 1 ||
    expectedVaultId !== undefined ||
    protocolContractVersion !== 1;
  const contractVersion = forceMultiVault ? MCP_CONTRACT_VERSION : 1;
  const effectiveScope =
    clientCanWrite && grant.scope === "read_write" ? "read_write" : "read";

  const scopeError = isWrite
    ? validateWriteGrant(
        grant,
        effectiveScope,
        contractVersion,
        expectedVaultId,
        activeGrants.length === 1,
      )
    : validateExpectedVault(grant, contractVersion, expectedVaultId);
  if (scopeError) return scopeError;

  // The app checks this again, also when the client had no need to name it.
  const checkedVaultId =
    expectedVaultId ??
    (isWrite && contractVersion === MCP_CONTRACT_VERSION
      ? grant.vaultId
      : undefined);
  const envelope = {
    contractVersion,
    requestId: crypto.randomUUID(),
    connectionId: sessionId || session.id || "",
    clientId,
    grantId: grant.grantId,
    vaultId: grant.vaultId,
    scope: effectiveScope,
    ...(checkedVaultId !== undefined
      ? { expectedVaultId: checkedVaultId }
      : {}),
    grantVersion,
    admittedAt: now,
    expiresAt: Math.min(session.until, grant.expiresAt),
  };

  return {
    ok: true,
    multiVault: contractVersion === MCP_CONTRACT_VERSION,
    envelope,
  };
}

export function resolveRelayScope({
  env,
  session,
  grantsState,
  activeVaultId,
  sessionId,
  clientId,
  canWrite,
  toolName,
  expectedVaultId,
  protocolContractVersion,
  now = Date.now(),
}) {
  const sessionError = validateSessionClient(session, clientId);
  if (sessionError) return sessionError;

  const isWrite = WRITE_TOOL_NAMES.has(toolName);
  const clientCanWrite = Boolean(canWrite && session.client.canWrite);

  if (!isMultiVaultEnabled(env)) {
    return resolveLegacyScope(isWrite, clientCanWrite);
  }

  const allGrants = Array.isArray(grantsState?.grants)
    ? grantsState.grants
    : [];
  const grantVersion =
    typeof grantsState?.version === "number" ? grantsState.version : 0;

  if (grantVersion === 0 && allGrants.length === 0) {
    return resolveUnregisteredGrantsScope(
      expectedVaultId,
      isWrite,
      clientCanWrite,
    );
  }

  const selected = selectActiveGrant(allGrants, activeVaultId, now);
  if (!selected.ok) return selected;

  return buildAdmittedScopeResult({
    session,
    sessionId,
    clientId,
    grant: selected.grant,
    activeGrants: selected.activeGrants,
    grantVersion,
    clientCanWrite,
    isWrite,
    expectedVaultId,
    protocolContractVersion,
    now,
  });
}

/**
 * Revalidates a previously admitted `RequestEnvelope` at execution, queue
 * handoff, transfer pull, or export upload/download against live DO grant state.
 */
export function revalidateEnvelope({
  envelope,
  session,
  grantsState,
  toolName,
  now = Date.now(),
}) {
  if (!envelope) return { ok: true };
  if (!session) {
    return {
      ok: false,
      status: 410,
      errorCode: "grant_revoked",
    };
  }
  if (!session.client || session.client.id !== envelope.clientId) {
    return {
      ok: false,
      status: 403,
      errorCode: "grant_revoked",
    };
  }
  if (now >= envelope.expiresAt) {
    return {
      ok: false,
      status: 403,
      errorCode: "grant_expired",
    };
  }
  const allGrants = Array.isArray(grantsState?.grants)
    ? grantsState.grants
    : [];
  const grant = allGrants.find(
    (g) => g.grantId === envelope.grantId && g.vaultId === envelope.vaultId,
  );
  if (!grant) {
    return {
      ok: false,
      status: 403,
      errorCode: "grant_revoked",
    };
  }
  if (grant.expiresAt <= now) {
    return {
      ok: false,
      status: 403,
      errorCode: "grant_expired",
    };
  }
  const isWrite = WRITE_TOOL_NAMES.has(toolName);
  if (
    isWrite &&
    (!session.client.canWrite ||
      grant.scope !== "read_write" ||
      envelope.scope !== "read_write")
  ) {
    return {
      ok: false,
      status: 403,
      errorCode: "insufficient_scope",
    };
  }
  return { ok: true };
}
