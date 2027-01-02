import {
  getSocketMeta,
  getWorkerMeta,
  parseClientMeta,
} from "./client-meta.js";
import { clientRefusal } from "./relay-protocol.js";
import { renewIfNeeded } from "./relay-session.js";
import { isMultiVaultEnabled } from "./grants.js";
import { isPausedReply } from "./paused.js";
import { parseOutboundProbeAckWithReason } from "./outbound-diagnostics.js";
import { resolveRelayScope } from "./scope.js";
import {
  normalizeSelectionRecord,
  reconcileSelectionRecord,
  resolveEffectiveSelection,
} from "./vaults.js";
import { PROBE_MS, empty } from "./relay-protocol.js";

const WORKER_SEEN_RECENT_MS = 120_000;

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export function activeGrants(relay) {
  return isMultiVaultEnabled(relay.env) ? relay.grants : null;
}

export async function ensureGrantsLoaded(relay) {
  if (isMultiVaultEnabled(relay.env)) {
    await relay.grants.ensureLoaded();
  }
  return relay.activeGrants();
}

export function runSelectionSerialized(relay, fn) {
  const next = relay.selectionQueue.then(fn, fn);
  relay.selectionQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function ensureSelectionLoaded(relay) {
  if (relay.selection !== null) return relay.selection;
  const stored = await relay.ctx.storage.get("selection");
  if (stored !== undefined) {
    relay.selection = normalizeSelectionRecord(stored);
  } else {
    const legacy = await relay.ctx.storage.get("activeVaultId");
    relay.selection = {
      selectedVaultId: typeof legacy === "string" && legacy ? legacy : null,
      selectionVersion: 0,
    };
  }
  relay.activeVaultId = relay.selection.selectedVaultId;
  return relay.selection;
}

export async function reconcileSelection(relay, now = Date.now()) {
  return relay.runSelectionSerialized(async () => {
    const current = await relay.ensureSelectionLoaded();
    if (!isMultiVaultEnabled(relay.env)) {
      return { selection: current, changed: false };
    }
    await relay.grants.ensureLoaded();
    const result = reconcileSelectionRecord(current, relay.grants.cached, now);
    if (result.changed) {
      relay.selection = result.selection;
      relay.activeVaultId = result.selection.selectedVaultId;
      await relay.ctx.storage.put("selection", result.selection);
    }
    return result;
  });
}

export async function ensureActiveVaultId(relay) {
  await relay.reconcileSelection();
  if (isMultiVaultEnabled(relay.env) && relay.grants.version > 0) {
    const { effectiveGrant } = resolveEffectiveSelection(
      relay.selection,
      relay.grants.cached,
    );
    return effectiveGrant?.vaultId ?? null;
  }
  return relay.selection?.selectedVaultId ?? relay.activeVaultId;
}

export async function setActiveVaultId(relay, vaultId) {
  return relay.runSelectionSerialized(async () => {
    const prev = await relay.ensureSelectionLoaded();
    const next = {
      selectedVaultId: vaultId ?? null,
      selectionVersion: prev.selectionVersion + 1,
    };
    relay.selection = next;
    relay.activeVaultId = next.selectedVaultId;
    await relay.ctx.storage.put("selection", next);
    if (next.selectedVaultId) {
      await relay.ctx.storage.put("activeVaultId", next.selectedVaultId);
    }
    return relay.activeVaultId;
  });
}

export async function resolveScopeRoute(relay, body) {
  const session = await relay.live();
  const grants = await relay.ensureGrantsLoaded();
  await relay.reconcileSelection();
  const selection = await selectScopeTarget(relay, body, grants);
  if (selection.response) return selection.response;
  const activeVaultId = selection.activeVaultId;
  const resolved = resolveRelayScope({
    env: relay.env,
    session,
    grantsState: grants?.cached ?? null,
    activeVaultId,
    sessionId: body.sessionId ?? session?.id ?? "",
    clientId: body.client,
    canWrite: body.canWrite === true,
    toolName: body.toolName,
    expectedVaultId: body.expectedVaultId,
    protocolContractVersion: body.protocolContractVersion,
  });
  return Response.json(resolved);
}

export async function vaultContextRoute(relay, { client }) {
  const session = await relay.live();
  const status = clientRefusal(session, client);
  if (status) return empty(status);
  const renewal = renewIfNeeded(relay, session);
  if (renewal) await renewal;
  await relay.ensureGrantsLoaded();
  await relay.reconcileSelection();
  const { activeGrants, effectiveGrant } = resolveEffectiveSelection(
    relay.selection,
    relay.grants.cached,
  );
  return Response.json({
    activeGrants,
    effectiveVaultId: effectiveGrant?.vaultId ?? null,
    selection: relay.selection,
    grantVersion: relay.grants?.version ?? 0,
    hasSocket: !!relay.socket(),
  });
}

function parseDirectProbeAck(message) {
  if (isPausedReply(message)) {
    return {
      ok: true,
      paused: true,
      reason: "open_vault_required",
    };
  }
  if (message?.refused === true) {
    return { ok: false, reason: "probe_refused" };
  }
  if (typeof message?.text !== "string") {
    return { ok: false, reason: "probe_invalid" };
  }
  try {
    const parsed = JSON.parse(message.text);
    const consented = parsed?.directTransferConsented === true;
    const tabLive = parsed?.tabLive === true || parsed?.visible === true;
    const tabVisible =
      typeof parsed?.tabVisible === "boolean"
        ? parsed.tabVisible
        : parsed?.visible === true;
    return {
      ok: true,
      tabLive,
      tabVisible,
      directTransferConsented: consented,
      ...(consented
        ? { wrongVaultActive: parsed?.wrongVaultActive === true }
        : {}),
      ...(parsed?.paused === true
        ? { paused: true, reason: "open_vault_required" }
        : {}),
    };
  } catch {
    return { ok: false, reason: "probe_invalid" };
  }
}

function sendSingleRuntimeProbe(relay, ws, client, kind, envelope) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      relay.pending.delete(id);
      resolve(payload);
    };
    const timer = setTimeout(
      () => finish({ ok: false, reason: "probe_timeout" }),
      PROBE_MS,
    );
    const item = {
      id,
      client,
      command: { name: "awake", value: kind },
      ws,
      sent: false,
      isRuntimeProbe: true,
      done: (statusCode) =>
        finish({
          ok: false,
          reason:
            statusCode === 503 ? "probe_socket_closed" : "probe_unavailable",
        }),
      onRuntimeProbeAck: (message) => {
        if (kind === "direct_image") {
          return finish(parseDirectProbeAck(message));
        }
        if (isPausedReply(message)) {
          return finish({
            ok: true,
            paused: true,
            reason: "open_vault_required",
          });
        }
        const ack = parseOutboundProbeAckWithReason(message);
        if (ack.ok) {
          return finish({
            ok: true,
            tabLive: true,
            tabVisible: ack.tabVisible === true,
            outboundImageConsented: true,
            wrongVaultActive: false,
          });
        }
        return finish({
          ok: false,
          reason: ack.reason ?? "probe_invalid",
        });
      },
    };
    relay.pending.set(id, item);
    try {
      ws.send(
        JSON.stringify({
          type: "read",
          id,
          name: item.command.name,
          value: item.command.value,
          ...(envelope ? { envelope } : {}),
        }),
      );
    } catch {
      finish({ ok: false, reason: "probe_socket_closed" });
    }
  });
}

function runtimeContextPayload(relay, multiVault, hasPushSubscription) {
  const liveSockets = relay.ctx
    .getWebSockets()
    .filter((ws) => ws.readyState === 1);
  const primary = relay.socket();
  const clientMeta = primary ? parseClientMeta(getSocketMeta(primary)) : null;
  const workerMeta = parseClientMeta(getWorkerMeta(relay));
  const seenRecently = isWorkerSeenRecently(relay.waker?.arrivedAt ?? 0);

  const grantVersion = multiVault ? (relay.grants?.version ?? 0) : 0;
  const { activeGrants, effectiveGrant } = multiVault
    ? resolveEffectiveSelection(relay.selection, relay.grants.cached)
    : { activeGrants: [], effectiveGrant: null };

  return {
    multiVaultEnabled: multiVault,
    grantVersion,
    activeGrants: multiVault ? activeGrants : [],
    effectiveVaultId: multiVault ? (effectiveGrant?.vaultId ?? null) : null,
    selection: multiVault
      ? relay.selection
      : { selectedVaultId: null, selectionVersion: 0 },
    hasSocket: !!primary,
    socketCount: liveSockets.length,
    clientMeta,
    workerMeta:
      workerMeta.protocolVersion > 0 ||
      workerMeta.clientVersion !== null ||
      workerMeta.capabilities.length > 0
        ? workerMeta
        : null,
    backgroundWorker: {
      pushSubscribed: hasPushSubscription,
      seenRecently,
    },
  };
}

function isWorkerSeenRecently(workerSeenAt) {
  return workerSeenAt > 0 && Date.now() - workerSeenAt <= WORKER_SEEN_RECENT_MS;
}

export async function runtimeContextRoute(relay, { client }) {
  const session = await relay.live();
  const status = clientRefusal(session, client);
  if (status) return empty(status);
  const renewal = renewIfNeeded(relay, session);
  if (renewal) await renewal;
  const sessionAfterRenew = await relay.live();
  const statusAfterRenew = clientRefusal(sessionAfterRenew, client);
  if (statusAfterRenew) return empty(statusAfterRenew);

  const multiVault = isMultiVaultEnabled(relay.env);
  if (multiVault) {
    await relay.ensureGrantsLoaded();
    await relay.reconcileSelection();
  }
  const hasPushSubscription = await relay.waker.hasSubscription();
  const sessionAfterChecks = await relay.live();
  const statusAfterChecks = clientRefusal(sessionAfterChecks, client);
  if (statusAfterChecks) return empty(statusAfterChecks);
  return Response.json(
    runtimeContextPayload(relay, multiVault, hasPushSubscription),
  );
}

export async function runtimeProbeRoute(relay, { client, vaultId }) {
  const session = await relay.live();
  const status = clientRefusal(session, client);
  if (status) return empty(status);
  const multiVault = isMultiVaultEnabled(relay.env);
  let envelope = null;
  if (multiVault) {
    await relay.ensureGrantsLoaded();
    await relay.reconcileSelection();
    const sessionAfter = await relay.live();
    const statusAfter = clientRefusal(sessionAfter, client);
    if (statusAfter) return empty(statusAfter);
    const { activeGrants, effectiveGrant } = resolveEffectiveSelection(
      relay.selection,
      relay.grants.cached,
    );
    const targetGrant =
      (vaultId && activeGrants.find((g) => g.vaultId === vaultId)) ||
      effectiveGrant;
    if (targetGrant) {
      envelope = {
        contractVersion: 2,
        vaultId: targetGrant.vaultId,
        expectedVaultId: targetGrant.vaultId,
        sessionId: sessionAfter.id ?? "",
        clientId: client,
        grantVersion: relay.grants.version,
        scope: "read",
      };
    }
  }
  const ws = relay.socket();
  if (!ws) {
    return Response.json({ online: false, direct: null, outbound: null });
  }
  const [direct, outbound] = await Promise.all([
    sendSingleRuntimeProbe(relay, ws, client, "direct_image", envelope),
    sendSingleRuntimeProbe(relay, ws, client, "outbound_image", envelope),
  ]);
  const sessionAfterProbe = await relay.live();
  const statusAfterProbe = clientRefusal(sessionAfterProbe, client);
  if (statusAfterProbe) return empty(statusAfterProbe);
  return Response.json({ online: true, direct, outbound });
}

export async function selectVaultRoute(relay, { client, vaultId }) {
  const session = await relay.live();
  const status = clientRefusal(session, client);
  if (status) return empty(status);
  const renewal = renewIfNeeded(relay, session);
  if (renewal) await renewal;
  return relay.runSelectionSerialized(async () => {
    const now = Date.now();
    await relay.ensureGrantsLoaded();
    const prev = await relay.ensureSelectionLoaded();
    const reconciled = reconcileSelectionRecord(prev, relay.grants.cached, now);
    if (reconciled.changed) {
      relay.selection = reconciled.selection;
      relay.activeVaultId = reconciled.selection.selectedVaultId;
      await relay.ctx.storage.put("selection", reconciled.selection);
    }
    const allGrants = Array.isArray(relay.grants.cached?.grants)
      ? relay.grants.cached.grants
      : [];
    const activeGrants = allGrants.filter((g) => g.expiresAt > now);
    const targetGrant = activeGrants.find((g) => g.vaultId === vaultId);
    if (!targetGrant) {
      return Response.json(
        { ok: false, errorCode: "vault_not_authorised" },
        { status: 403 },
      );
    }
    const next = {
      selectedVaultId: targetGrant.vaultId,
      selectionVersion: relay.selection.selectionVersion + 1,
    };
    relay.selection = next;
    relay.activeVaultId = next.selectedVaultId;
    await relay.ctx.storage.put("selection", next);
    await relay.ctx.storage.put("activeVaultId", next.selectedVaultId);
    relay.broadcastState(session);
    return Response.json({
      ok: true,
      grant: targetGrant,
      selection: next,
      hasSocket: !!relay.socket(),
    });
  });
}

export async function vaultAvailabilityRoute(relay, { client, vaultIds }) {
  const session = await relay.live();
  const status = clientRefusal(session, client);
  if (status) return empty(status);
  await relay.ensureGrantsLoaded();
  const now = Date.now();
  const activeSet = new Set(
    (relay.grants.cached?.grants ?? [])
      .filter((g) => g.expiresAt > now)
      .map((g) => g.vaultId),
  );
  const filtered = Array.isArray(vaultIds)
    ? [...new Set(vaultIds)].filter((id) => activeSet.has(id))
    : [];
  const ws = relay.socket();
  if (!ws || filtered.length === 0) {
    return Response.json({ online: !!ws, statuses: [] });
  }
  const result = await new Promise((resolve) => {
    const id = crypto.randomUUID();
    let settled = false;
    const finish = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      relay.pending.delete(id);
      resolve(payload);
    };
    const timer = setTimeout(
      () => finish({ online: false, statuses: [] }),
      PROBE_MS,
    );
    const item = {
      id,
      client,
      command: {
        name: "vault_availability",
        value: JSON.stringify({ vaultIds: filtered }),
      },
      ws,
      sent: false,
      isAvailabilityProbe: true,
      done: () => finish({ online: false, statuses: [] }),
      onAvailabilityAck: (message) => {
        if (isPausedReply(message)) {
          return finish({ online: true, paused: true, statuses: [] });
        }
        if (message?.refused === true) {
          return finish({ online: true, unsupported: true, statuses: [] });
        }
        if (typeof message?.text === "string") {
          try {
            const parsed = JSON.parse(message.text);
            return finish({
              online: true,
              statuses: Array.isArray(parsed?.statuses) ? parsed.statuses : [],
            });
          } catch {
            return finish({ online: true, unsupported: true, statuses: [] });
          }
        }
        return finish({ online: false, statuses: [] });
      },
    };
    relay.pending.set(id, item);
    try {
      ws.send(
        JSON.stringify({
          type: "read",
          id,
          name: item.command.name,
          value: item.command.value,
        }),
      );
    } catch {
      finish({ online: false, statuses: [] });
    }
  });
  return Response.json(result);
}

async function selectScopeTarget(relay, body, grants) {
  if (!isMultiVaultEnabled(relay.env) || !(grants?.version > 0)) {
    return { activeVaultId: await relay.ensureActiveVaultId() };
  }
  return selectGrantedTarget(relay.selection, body, grants.cached);
}

function selectGrantedTarget(selection, body, grantsState) {
  const { activeGrants, effectiveGrant, isNoSelection } =
    resolveEffectiveSelection(selection, grantsState);
  if (isNoSelection && activeGrants.length > 0) {
    return {
      response: Response.json({
        ok: false,
        status: 403,
        errorCode: "no_active_vault",
        message:
          "No vault is currently selected. Call list_vaults then switch_vault to select an authorised vault.",
      }),
    };
  }
  const activeVaultId =
    activeGrants.length === 0
      ? (body.expectedVaultId ?? null)
      : (effectiveGrant?.vaultId ?? null);
  return { activeVaultId };
}
