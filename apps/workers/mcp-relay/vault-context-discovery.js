import {
  parseGetVaultContextArgs,
  parseVaultAvailabilityProbeResponse,
} from "schema/src/chat-bridge-vaults";
import { hasRequiredCapability, parseClientMeta } from "./client-meta.js";

const RELAY_SERVER_NAME = "codex-cryptica-vault";
const RELAY_SERVER_VERSION = "0.1.0";
const SUPPORTED_MCP_PROTOCOLS = ["2025-03-26", "2025-06-18", "2025-11-25"];
const EXPECTED_BRIDGE_PROTOCOL_VERSION = 2;
const ALLOWLISTED_OAUTH_SCOPES = ["vault:read", "vault:write"];

const DIAGNOSTIC_COMMANDS = ["audit_vault", "analyze_graph", "search_entities"];
const OUTBOUND_CAPABILITY_COMMANDS = ["outbound_image"];
const REQUIRED_CAPABILITY_TOKENS = [
  "audit_vault",
  "analyze_graph",
  "search_graph",
  "tab_live_media",
];

const askSessionDo = (env, session, path, body) =>
  env.SESSIONS.get(env.SESSIONS.idFromName(session)).fetch(
    "https://relay" + path,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );

const textResult = (payload, isError = false) => ({
  result: {
    isError,
    content: [{ type: "text", text: JSON.stringify(payload) }],
  },
});

const rpcInvalidArgs = () => ({
  error: { code: -32602, message: "Invalid arguments" },
});

const endedResult = () =>
  textResult(
    {
      status: "unavailable",
      errorCode: "grant_revoked",
      message: "This connection has ended. Pair again from Codex Cryptica.",
    },
    true,
  );

function sanitizeOauthScopes(scopes) {
  if (!Array.isArray(scopes)) return ["vault:read"];
  const allowed = ALLOWLISTED_OAUTH_SCOPES.filter((scope) =>
    scopes.includes(scope),
  );
  return allowed.length > 0 ? allowed : ["vault:read"];
}

function effectiveGrantScope(grant, canWrite) {
  if (!grant) return canWrite ? "read_write" : "read";
  return canWrite && grant.scope === "read_write" ? "read_write" : "read";
}

function computeMissingCapabilities(foregroundMeta, backgroundMeta) {
  const best = foregroundMeta ?? backgroundMeta;
  if (!best) return [];
  const caps = new Set(parseClientMeta(best).capabilities);
  return REQUIRED_CAPABILITY_TOKENS.filter((token) => !caps.has(token));
}

function classifyCompatibility(hasSocket, foregroundMeta, backgroundMeta) {
  const meta = foregroundMeta ?? backgroundMeta;
  if (!hasSocket && !meta) return "offline";
  if (!meta) return "unknown";
  const parsed = parseClientMeta(meta);
  if (parsed.protocolVersion === 0) return "outdated";
  const missing = computeMissingCapabilities(foregroundMeta, backgroundMeta);
  if (missing.length > 0) return "outdated";
  return "current";
}

function supportsCommandGroup(meta, commands) {
  if (!meta) return false;
  return commands.every((cmd) => hasRequiredCapability(meta, cmd));
}

function derivePausedState(directProbe, outboundProbe, availabilityEntry) {
  if (
    directProbe?.paused === true ||
    outboundProbe?.paused === true ||
    availabilityEntry?.availability === "paused"
  ) {
    return true;
  }
  return false;
}

function deriveWrongVaultActive(directProbe, outboundProbe) {
  // Consent-first privacy: only surface wrongVaultActive when the probe itself
  // confirmed consent for that kind (runtimeProbeRoute already omits it otherwise).
  const directWrong =
    directProbe?.directTransferConsented === true &&
    directProbe?.wrongVaultActive === true;
  const outboundWrong =
    outboundProbe?.outboundImageConsented === true &&
    outboundProbe?.wrongVaultActive === true;
  return directWrong || outboundWrong;
}

export function buildCapabilityMap({
  multiVaultEnabled,
  grantsRegistered,
  authorisedVaultCount,
  effectiveScope,
  canWrite,
  hasSocket,
  tabLive,
  paused,
  compatibility,
  foregroundMeta,
  backgroundMeta,
  pushSubscribed,
  directProbe,
  outboundProbe,
}) {
  const requiresVaultId =
    multiVaultEnabled && grantsRegistered && authorisedVaultCount > 1;
  const writeReqs = requiresVaultId
    ? ["vault:write", "vault_id_argument"]
    : ["vault:write"];
  const hasRead = effectiveScope === "read" || effectiveScope === "read_write";
  const hasWrite = canWrite && effectiveScope === "read_write";

  const reads = (() => {
    if (!hasRead) {
      return {
        available: false,
        status: "scope_required",
        requires: ["vault:read"],
        reason: "no_active_vault",
      };
    }
    if (paused) {
      return {
        available: false,
        status: "paused",
        requires: ["vault:read"],
        reason: "open_vault_required",
      };
    }
    if (hasSocket) {
      return { available: true, status: "ready", requires: ["vault:read"] };
    }
    if (pushSubscribed) {
      return {
        available: true,
        status: "background_only",
        requires: ["vault:read"],
      };
    }
    return {
      available: false,
      status: "tab_offline",
      requires: ["vault:read"],
      reason: "browser_offline",
    };
  })();

  const diagnosticsReqs = [
    "vault:read",
    "client_capabilities:audit_vault,analyze_graph,search_graph",
  ];
  const diagnostics = (() => {
    if (!hasRead) {
      return {
        available: false,
        status: "scope_required",
        requires: diagnosticsReqs,
        reason: "no_active_vault",
      };
    }
    if (paused) {
      return {
        available: false,
        status: "paused",
        requires: diagnosticsReqs,
        reason: "open_vault_required",
      };
    }
    const meta = foregroundMeta ?? backgroundMeta;
    if (meta && !supportsCommandGroup(meta, DIAGNOSTIC_COMMANDS)) {
      return {
        available: false,
        status: "outdated",
        requires: diagnosticsReqs,
        reason: "app_outdated",
      };
    }
    if (hasSocket) {
      return { available: true, status: "ready", requires: diagnosticsReqs };
    }
    if (pushSubscribed) {
      return {
        available: true,
        status: "background_only",
        requires: diagnosticsReqs,
      };
    }
    return {
      available: false,
      status: "tab_offline",
      requires: diagnosticsReqs,
      reason: "browser_offline",
    };
  })();

  const writes = (() => {
    if (!hasWrite) {
      return {
        available: false,
        status: "scope_required",
        requires: writeReqs,
        reason: canWrite ? "grant_read_only" : "missing_write_scope",
      };
    }
    if (paused) {
      return {
        available: false,
        status: "paused",
        requires: writeReqs,
        reason: "open_vault_required",
      };
    }
    if (hasSocket) {
      return { available: true, status: "ready", requires: writeReqs };
    }
    if (pushSubscribed) {
      return {
        available: true,
        status: "background_only",
        requires: writeReqs,
      };
    }
    return {
      available: false,
      status: "tab_offline",
      requires: writeReqs,
      reason: "browser_offline",
    };
  })();

  const fgWriteReqs = requiresVaultId
    ? ["vault:write", "live_tab", "vault_id_argument"]
    : ["vault:write", "live_tab"];
  const foregroundWrites = (() => {
    if (!hasWrite) {
      return {
        available: false,
        status: "scope_required",
        requires: fgWriteReqs,
        reason: canWrite ? "grant_read_only" : "missing_write_scope",
      };
    }
    if (paused) {
      return {
        available: false,
        status: "paused",
        requires: fgWriteReqs,
        reason: "open_vault_required",
      };
    }
    if (!hasSocket || !tabLive) {
      return {
        available: false,
        status: "tab_offline",
        requires: fgWriteReqs,
        reason: directProbe?.reason ?? outboundProbe?.reason ?? "tab_offline",
      };
    }
    return { available: true, status: "ready", requires: fgWriteReqs };
  })();

  const directReqs = requiresVaultId
    ? ["vault:write", "live_tab", "direct_image_consent", "vault_id_argument"]
    : ["vault:write", "live_tab", "direct_image_consent"];
  const directImageTransfer = (() => {
    if (!hasWrite) {
      return {
        available: false,
        status: "scope_required",
        requires: directReqs,
        reason: canWrite ? "grant_read_only" : "missing_write_scope",
      };
    }
    if (paused) {
      return {
        available: false,
        status: "paused",
        requires: directReqs,
        reason: "open_vault_required",
      };
    }
    if (!hasSocket) {
      return {
        available: false,
        status: "tab_offline",
        requires: directReqs,
        reason: "tab_offline",
      };
    }
    if (!directProbe || directProbe.ok !== true) {
      return {
        available: false,
        status: "unknown",
        requires: directReqs,
        reason: directProbe?.reason ?? "probe_unavailable",
      };
    }
    const consented = directProbe.directTransferConsented === true;
    if (!consented) {
      return {
        available: false,
        status: "consent_required",
        consented: false,
        requires: directReqs,
        reason: "direct_image_consent_required",
      };
    }
    if (directProbe.tabLive !== true) {
      return {
        available: false,
        status: "tab_offline",
        consented: true,
        requires: directReqs,
        reason: "tab_offline",
      };
    }
    return {
      available: true,
      status: "ready",
      consented: true,
      requires: directReqs,
    };
  })();

  const outboundReqs = ["vault:read", "live_tab", "outbound_image_consent"];
  const outboundImages = (() => {
    if (!hasRead) {
      return {
        available: false,
        status: "scope_required",
        requires: outboundReqs,
        reason: "no_active_vault",
      };
    }
    if (paused) {
      return {
        available: false,
        status: "paused",
        requires: outboundReqs,
        reason: "open_vault_required",
      };
    }
    if (
      compatibility === "outdated" &&
      foregroundMeta &&
      !supportsCommandGroup(foregroundMeta, OUTBOUND_CAPABILITY_COMMANDS)
    ) {
      return {
        available: false,
        status: "outdated",
        requires: outboundReqs,
        reason: "app_outdated",
      };
    }
    if (!hasSocket) {
      return {
        available: false,
        status: "tab_offline",
        requires: outboundReqs,
        reason: "tab_offline",
      };
    }
    if (!outboundProbe || outboundProbe.ok !== true) {
      return {
        available: false,
        status: "unknown",
        requires: outboundReqs,
        reason: outboundProbe?.reason ?? "probe_unavailable",
      };
    }
    const consented = outboundProbe.outboundImageConsented === true;
    if (!consented) {
      return {
        available: false,
        status: "consent_required",
        consented: false,
        requires: outboundReqs,
        reason: "outbound_image_consent_required",
      };
    }
    if (outboundProbe.tabLive !== true) {
      return {
        available: false,
        status: "tab_offline",
        consented: true,
        requires: outboundReqs,
        reason: "tab_offline",
      };
    }
    return {
      available: true,
      status: "ready",
      consented: true,
      requires: outboundReqs,
    };
  })();

  const switchingReqs = ["multi_vault_enabled", "registered_grants"];
  const vaultSwitching = (() => {
    if (!multiVaultEnabled) {
      return {
        available: false,
        status: "disabled",
        requires: switchingReqs,
        reason: "multi_vault_disabled",
      };
    }
    if (!grantsRegistered) {
      return {
        available: false,
        status: "unavailable",
        requires: switchingReqs,
        reason: "legacy_single_vault_unregistered",
      };
    }
    return {
      available: true,
      status: "ready",
      requires: switchingReqs,
    };
  })();

  return {
    reads,
    diagnostics,
    writes,
    foregroundWrites,
    directImageTransfer,
    outboundImages,
    vaultSwitching,
  };
}

async function runAvailabilityProbe(env, props, vaultId) {
  try {
    const res = await askSessionDo(env, props.session, "/vault-availability", {
      client: props.client,
      vaultIds: [vaultId],
    });
    if (!res.ok) return null;
    const data = await res.json();
    const parsed = parseVaultAvailabilityProbeResponse(
      { statuses: data?.statuses ?? [] },
      new Set([vaultId]),
    );
    return parsed?.statuses?.[0] ?? null;
  } catch {
    return null;
  }
}

async function runRuntimeProbe(env, props, vaultId) {
  try {
    const res = await askSessionDo(env, props.session, "/runtime-probe", {
      client: props.client,
      ...(vaultId ? { vaultId } : {}),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function handleGetVaultContextTool(env, props, rawArgs) {
  if (parseGetVaultContextArgs(rawArgs) === null) return rpcInvalidArgs();

  const ctxRes = await askSessionDo(env, props.session, "/runtime-context", {
    client: props.client,
  });
  if (ctxRes.status === 410 || ctxRes.status === 403) return endedResult();
  if (!ctxRes.ok) {
    return textResult(
      {
        status: "unavailable",
        errorCode: "vault_unavailable",
        message: "Could not read runtime vault context.",
      },
      true,
    );
  }

  const ctx = await ctxRes.json();
  const multiVaultEnabled = ctx.multiVaultEnabled === true;
  const grantVersion =
    typeof ctx.grantVersion === "number" ? ctx.grantVersion : 0;
  const activeGrants = Array.isArray(ctx.activeGrants) ? ctx.activeGrants : [];
  const grantsRegistered = multiVaultEnabled && grantVersion > 0;
  const effectiveVaultId = ctx.effectiveVaultId ?? null;
  const activeGrant = effectiveVaultId
    ? (activeGrants.find((g) => g.vaultId === effectiveVaultId) ?? null)
    : null;
  const canWrite = props.canWrite === true;
  const oauthScopes = sanitizeOauthScopes(props.oauthScopes);

  const effectiveScope = multiVaultEnabled
    ? grantsRegistered
      ? activeGrant
        ? effectiveGrantScope(activeGrant, canWrite)
        : "none"
      : canWrite
        ? "read_write"
        : "read"
    : canWrite
      ? "read_write"
      : "read";

  const hasSocket = ctx.hasSocket === true;
  const shouldProbe =
    hasSocket && (!multiVaultEnabled || !grantsRegistered || !!activeGrant);

  const [availabilityEntry, runtimeProbe] = shouldProbe
    ? await Promise.all([
        grantsRegistered && activeGrant
          ? runAvailabilityProbe(env, props, activeGrant.vaultId)
          : Promise.resolve(null),
        runRuntimeProbe(env, props, activeGrant?.vaultId ?? null),
      ])
    : [null, null];

  const directProbe = runtimeProbe?.direct ?? null;
  const outboundProbe = runtimeProbe?.outbound ?? null;
  const paused = derivePausedState(
    directProbe,
    outboundProbe,
    availabilityEntry,
  );
  const tabLive =
    hasSocket &&
    !paused &&
    (directProbe?.tabLive === true || outboundProbe?.tabLive === true);
  const tabVisible =
    directProbe?.tabVisible === true || outboundProbe?.tabVisible === true;
  const wrongVaultActive = deriveWrongVaultActive(directProbe, outboundProbe);

  const foregroundMeta = ctx.clientMeta ?? null;
  const backgroundMeta = ctx.workerMeta ?? null;
  const missingCapabilities = computeMissingCapabilities(
    foregroundMeta,
    backgroundMeta,
  );
  const compatibility = classifyCompatibility(
    hasSocket,
    foregroundMeta,
    backgroundMeta,
  );
  const pushSubscribed = ctx.backgroundWorker?.pushSubscribed === true;
  const seenRecently = ctx.backgroundWorker?.seenRecently === true;

  const selectionState = !multiVaultEnabled
    ? paused
      ? "paused"
      : "single_vault"
    : !grantsRegistered
      ? "legacy_single_vault"
      : activeGrant
        ? paused
          ? "paused"
          : (availabilityEntry?.availability ??
            (hasSocket ? "ready" : "unavailable"))
        : "no_selection";

  const activeVault =
    grantsRegistered && activeGrant
      ? {
          vaultId: activeGrant.vaultId,
          displayName: availabilityEntry?.displayName ?? null,
          scope: effectiveGrantScope(activeGrant, canWrite),
          availability: paused
            ? "paused"
            : (availabilityEntry?.availability ??
              (hasSocket ? "ready" : "unavailable")),
          expiresAt: activeGrant.expiresAt,
          ...(availabilityEntry?.reason
            ? { reason: availabilityEntry.reason }
            : {}),
        }
      : null;

  const capabilities = buildCapabilityMap({
    multiVaultEnabled,
    grantsRegistered,
    authorisedVaultCount: multiVaultEnabled ? activeGrants.length : 1,
    effectiveScope,
    canWrite,
    hasSocket,
    tabLive,
    paused,
    compatibility,
    foregroundMeta,
    backgroundMeta,
    pushSubscribed,
    directProbe,
    outboundProbe,
  });

  return textResult({
    mode: multiVaultEnabled ? "multi_vault" : "single_vault",
    multiVaultEnabled,
    grantsRegistered,
    authorisedVaultCount: multiVaultEnabled ? activeGrants.length : 1,
    selectionState,
    ...(multiVaultEnabled && !grantsRegistered
      ? { reason: "legacy_single_vault_unregistered" }
      : {}),
    selectionVersion: ctx.selection?.selectionVersion ?? 0,
    grantVersion,
    selectedVaultId: grantsRegistered
      ? (ctx.selection?.selectedVaultId ?? null)
      : null,
    activeVault,
    oauth: {
      scopes: oauthScopes,
      canWrite,
      effectiveScope,
    },
    relay: {
      name: RELAY_SERVER_NAME,
      version: RELAY_SERVER_VERSION,
      supportedMcpProtocolVersions: SUPPORTED_MCP_PROTOCOLS,
      expectedBridgeProtocolVersion: EXPECTED_BRIDGE_PROTOCOL_VERSION,
    },
    clientRuntime: {
      tabOnline: hasSocket,
      socketCount: typeof ctx.socketCount === "number" ? ctx.socketCount : 0,
      tabLive,
      tabVisible,
      paused,
      ...(paused ? { reason: "open_vault_required" } : {}),
      wrongVaultActive,
      foregroundMeta,
      backgroundMeta,
      backgroundWorker: {
        pushSubscribed,
        seenRecently,
      },
      compatibility,
      missingCapabilities,
    },
    capabilities,
  });
}
