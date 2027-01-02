import {
  parseGetActiveVaultArgs,
  parseListVaultsArgs,
  parseSwitchVaultArgs,
  parseVaultAvailabilityProbeResponse,
  VAULT_NOT_AUTHORISED_ERROR_CODE,
  VAULT_NOT_AUTHORISED_MESSAGE,
} from "schema/src/chat-bridge-vaults";

const DEFAULT_UNAVAILABLE_REASON = "inactive_vault_access_disabled";

export function normalizeSelectionRecord(raw) {
  if (
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    (raw.selectedVaultId === null ||
      (typeof raw.selectedVaultId === "string" &&
        raw.selectedVaultId.length > 0)) &&
    typeof raw.selectionVersion === "number" &&
    Number.isSafeInteger(raw.selectionVersion) &&
    raw.selectionVersion >= 0
  ) {
    return {
      selectedVaultId: raw.selectedVaultId,
      selectionVersion: raw.selectionVersion,
    };
  }
  return { selectedVaultId: null, selectionVersion: 0 };
}

export function reconcileSelectionRecord(
  selection,
  grantsState,
  now = Date.now(),
) {
  const current = normalizeSelectionRecord(selection);
  const allGrants = Array.isArray(grantsState?.grants)
    ? grantsState.grants
    : [];
  const grantVersion =
    typeof grantsState?.version === "number" ? grantsState.version : 0;
  if (grantVersion === 0 && allGrants.length === 0) {
    return { selection: current, changed: false };
  }
  if (current.selectedVaultId === null) {
    return { selection: current, changed: false };
  }
  const active = allGrants.filter((g) => g.expiresAt > now);
  if (active.some((g) => g.vaultId === current.selectedVaultId)) {
    return { selection: current, changed: false };
  }
  return {
    selection: {
      selectedVaultId: null,
      selectionVersion: current.selectionVersion + 1,
    },
    changed: true,
  };
}

export function resolveEffectiveSelection(
  selection,
  grantsState,
  now = Date.now(),
) {
  const current = normalizeSelectionRecord(selection);
  const allGrants = Array.isArray(grantsState?.grants)
    ? grantsState.grants
    : [];
  const activeGrants = allGrants.filter((g) => g.expiresAt > now);

  if (current.selectedVaultId !== null) {
    const match =
      activeGrants.find((g) => g.vaultId === current.selectedVaultId) ?? null;
    return {
      activeGrants,
      effectiveGrant: match,
      isNoSelection: match === null,
    };
  }

  if (current.selectionVersion === 0 && activeGrants.length === 1) {
    return {
      activeGrants,
      effectiveGrant: activeGrants[0],
      isNoSelection: false,
    };
  }

  return {
    activeGrants,
    effectiveGrant: null,
    isNoSelection: activeGrants.length > 0,
  };
}

function toSelectionState(availability) {
  if (availability === "ready") return "ready";
  if (availability === "paused") return "paused";
  return "unavailable";
}

function effectiveScope(grant, canWrite) {
  return canWrite && grant.scope === "read_write" ? "read_write" : "read";
}

function fallbackAvailability(probeResult) {
  if (!probeResult || probeResult.online === false) {
    return {
      availability: "unavailable",
      reason: "browser_offline",
      displayName: null,
    };
  }
  if (probeResult.paused) {
    return {
      availability: "unavailable",
      reason: "open_vault_required",
      displayName: null,
    };
  }
  return {
    availability: "unavailable",
    reason: DEFAULT_UNAVAILABLE_REASON,
    displayName: null,
  };
}

function statusMapFromProbe(probeResult, allowedVaultIds) {
  const map = new Map();
  const parsed = parseVaultAvailabilityProbeResponse(
    { statuses: probeResult?.statuses ?? [] },
    allowedVaultIds,
  );
  if (parsed) {
    for (const entry of parsed.statuses) {
      map.set(entry.vaultId, entry);
    }
  }
  return map;
}

const askSessionDo = (env, session, path, body) =>
  env.SESSIONS.get(env.SESSIONS.idFromName(session)).fetch(
    "https://relay" + path,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );

async function probeAvailability(env, props, vaultIds) {
  if (!vaultIds.length) {
    return { online: true, statuses: [] };
  }
  try {
    const res = await askSessionDo(env, props.session, "/vault-availability", {
      client: props.client,
      vaultIds,
    });
    if (!res.ok) {
      return { online: false, statuses: [] };
    }
    return await res.json();
  } catch {
    return { online: false, statuses: [] };
  }
}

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

const notAuthorisedResult = () =>
  textResult(
    {
      status: "unavailable",
      errorCode: VAULT_NOT_AUTHORISED_ERROR_CODE,
      message: VAULT_NOT_AUTHORISED_MESSAGE,
    },
    true,
  );

async function handleListVaultsTool(env, props, rawArgs) {
  if (parseListVaultsArgs(rawArgs) === null) return rpcInvalidArgs();

  const ctxRes = await askSessionDo(env, props.session, "/vault-context", {
    client: props.client,
  });
  if (ctxRes.status === 410 || ctxRes.status === 403) {
    return endedResult();
  }
  const ctx = await ctxRes.json();
  const activeGrants = Array.isArray(ctx.activeGrants) ? ctx.activeGrants : [];
  const effectiveVaultId = ctx.effectiveVaultId ?? null;

  const probeResult =
    activeGrants.length > 0 && ctx.hasSocket
      ? await probeAvailability(
          env,
          props,
          activeGrants.map((g) => g.vaultId),
        )
      : { online: false, statuses: [] };

  const allowedSet = new Set(activeGrants.map((g) => g.vaultId));
  const statusMap = statusMapFromProbe(probeResult, allowedSet);
  const fallback = fallbackAvailability(probeResult);

  const vaults = activeGrants.map((grant) => {
    const entry = statusMap.get(grant.vaultId);
    const availability = entry?.availability ?? fallback.availability;
    const reason =
      availability !== "ready"
        ? (entry?.reason ?? fallback.reason)
        : entry?.reason;
    const displayName = entry?.displayName ?? grant.vaultId;
    return {
      vaultId: grant.vaultId,
      displayName,
      scope: effectiveScope(grant, props.canWrite === true),
      availability,
      ...(reason ? { reason } : {}),
      active: effectiveVaultId === grant.vaultId,
      expiresAt: grant.expiresAt,
    };
  });

  const activeItem = effectiveVaultId
    ? vaults.find((v) => v.vaultId === effectiveVaultId)
    : undefined;
  const grantVersion =
    typeof ctx.grantVersion === "number" ? ctx.grantVersion : 0;
  const isLegacyUnregistered = grantVersion === 0 && activeGrants.length === 0;
  const selectionState = activeItem
    ? toSelectionState(activeItem.availability)
    : isLegacyUnregistered
      ? "legacy_single_vault"
      : "no_selection";

  return textResult({
    vaults,
    activeVaultId: activeItem ? effectiveVaultId : null,
    selectionState,
    ...(isLegacyUnregistered
      ? { reason: "legacy_single_vault_unregistered" }
      : {}),
  });
}

function formatUnselectedVaultReply(activeGrants, grantVersion = 0) {
  if (grantVersion === 0 && activeGrants.length === 0) {
    return textResult({
      selected: false,
      vaultId: null,
      displayName: null,
      scope: null,
      state: "legacy_single_vault",
      reason: "legacy_single_vault_unregistered",
    });
  }
  return textResult({
    selected: false,
    vaultId: null,
    displayName: null,
    scope: null,
    state: "no_selection",
    reason:
      activeGrants.length === 0
        ? "No authorised vaults on this connection."
        : "No vault selected; call list_vaults then switch_vault.",
  });
}

async function resolveSelectedVaultReply(env, props, ctx, activeGrant) {
  const probeResult = ctx.hasSocket
    ? await probeAvailability(env, props, [activeGrant.vaultId])
    : { online: false, statuses: [] };
  const statusMap = statusMapFromProbe(
    probeResult,
    new Set([activeGrant.vaultId]),
  );
  const entry = statusMap.get(activeGrant.vaultId);
  const fallback = fallbackAvailability(probeResult);
  const availability = entry?.availability ?? fallback.availability;
  const reason =
    availability !== "ready"
      ? (entry?.reason ?? fallback.reason)
      : entry?.reason;

  return textResult({
    selected: true,
    vaultId: activeGrant.vaultId,
    displayName: entry?.displayName ?? null,
    scope: effectiveScope(activeGrant, props.canWrite === true),
    state: toSelectionState(availability),
    ...(reason ? { reason } : {}),
  });
}

async function handleGetActiveVaultTool(env, props, rawArgs) {
  if (parseGetActiveVaultArgs(rawArgs) === null) return rpcInvalidArgs();

  const ctxRes = await askSessionDo(env, props.session, "/vault-context", {
    client: props.client,
  });
  if (ctxRes.status === 410 || ctxRes.status === 403) {
    return endedResult();
  }
  const ctx = await ctxRes.json();
  const activeGrants = Array.isArray(ctx.activeGrants) ? ctx.activeGrants : [];
  const effectiveVaultId = ctx.effectiveVaultId ?? null;
  const activeGrant = effectiveVaultId
    ? (activeGrants.find((g) => g.vaultId === effectiveVaultId) ?? null)
    : null;
  const grantVersion =
    typeof ctx.grantVersion === "number" ? ctx.grantVersion : 0;

  if (!activeGrant)
    return formatUnselectedVaultReply(activeGrants, grantVersion);
  return resolveSelectedVaultReply(env, props, ctx, activeGrant);
}

async function handleSwitchVaultTool(env, props, rawArgs) {
  const parsed = parseSwitchVaultArgs(rawArgs);
  if (!parsed) return rpcInvalidArgs();

  const selectRes = await askSessionDo(env, props.session, "/select-vault", {
    client: props.client,
    vaultId: parsed.vaultId,
  });
  if (selectRes.status === 410) return endedResult();
  if (
    selectRes.status === 403 &&
    selectRes.headers.get("Content-Type") === null
  ) {
    return endedResult();
  }
  const selectBody = await selectRes.json().catch(() => null);
  if (!selectRes.ok || !selectBody?.ok) {
    return notAuthorisedResult();
  }

  const { grant, selection, hasSocket } = selectBody;
  const probeResult = hasSocket
    ? await probeAvailability(env, props, [grant.vaultId])
    : { online: false, statuses: [] };
  const statusMap = statusMapFromProbe(probeResult, new Set([grant.vaultId]));
  const entry = statusMap.get(grant.vaultId);
  const fallback = fallbackAvailability(probeResult);
  const availability = entry?.availability ?? fallback.availability;
  const reason =
    availability !== "ready"
      ? (entry?.reason ?? fallback.reason)
      : entry?.reason;

  return textResult({
    switched: true,
    vaultId: grant.vaultId,
    displayName: entry?.displayName ?? null,
    scope: effectiveScope(grant, props.canWrite === true),
    availability,
    selectionVersion: selection.selectionVersion,
    ...(reason ? { reason } : {}),
  });
}

export function dispatchVaultContextTool(env, props, name, rawArgs) {
  if (name === "list_vaults") {
    return handleListVaultsTool(env, props, rawArgs);
  }
  if (name === "get_active_vault") {
    return handleGetActiveVaultTool(env, props, rawArgs);
  }
  if (name === "switch_vault") {
    return handleSwitchVaultTool(env, props, rawArgs);
  }
  return { error: { code: -32602, message: "Unknown tool" } };
}
