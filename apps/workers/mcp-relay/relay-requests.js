import { diagnosticHeaders } from "./client-meta.js";
import { renewIfNeeded } from "./relay-session.js";
import { isMultiVaultEnabled } from "./grants.js";
import { resolveRelayScope } from "./scope.js";
import { resolveEffectiveSelection } from "./vaults.js";
import {
  HOLD_MS,
  GRACE_MS,
  MAX_WAITING,
  READS,
  PROBE,
  empty,
  refusal,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export async function read(
  relay,
  { client, command, vaultId, envelope = null },
) {
  const session = await relay.live();
  const grants = await relay.ensureGrantsLoaded();
  let effectiveEnvelope = envelope;
  if (needsReadScope(relay, grants, envelope)) {
    await relay.reconcileSelection();
    const resolved = resolveReadEnvelope(relay, session, grants, {
      client,
      command,
      vaultId,
    });
    if (!resolved.ok) return empty(resolved.status);
    effectiveEnvelope = resolved.envelope;
  }
  const status = refusal(
    session,
    {
      client,
      command,
      vaultId: effectiveEnvelope?.vaultId ?? vaultId,
      envelope: effectiveEnvelope,
    },
    grants,
  );
  if (status) return empty(status);
  // Only the paired client's own requests keep a session alive.
  const renewal = renewIfNeeded(relay, session);
  if (renewal) await renewal;
  if (relay.pending.size >= MAX_WAITING) return empty(429);
  return holdRequest(relay, client, command, vaultId, effectiveEnvelope);
}

function holdRequest(relay, client, command, vaultId, effectiveEnvelope) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    // `sent` means a write has gone out, so it may have run.
    const item = {
      id,
      client,
      command,
      vaultId: effectiveEnvelope?.vaultId ?? vaultId,
      envelope: effectiveEnvelope,
      ws: null,
      sent: false,
    };
    const timers = [];
    const later = (run, ms) => timers.push(setTimeout(run, ms));
    later(() => relay.fail(item, 503), HOLD_MS);
    const askedAt = Date.now();
    const hadPage = !!relay.socket(command.name);
    item.done = (status, text = null) => {
      const headers = buildErrorDiagnosticHeaders(item, status, hadPage);
      // For `wrangler tail` only, which stores nothing. Never add names,
      // entry IDs or text: this may show how it went, not what it was.
      console.log({
        request: id,
        kind: READS.has(command.name) ? "read" : "write",
        status,
        ms: Date.now() - askedAt,
        hadPage,
        neededWorker: item.asleep === true,
        ...(item.responder ? { responder: item.responder } : {}),
        ...(item.responderMeta?.clientVersion
          ? { clientVersion: item.responderMeta.clientVersion }
          : {}),
        ...(item.responderMeta
          ? { protocolVersion: item.responderMeta.protocolVersion }
          : {}),
        ...(item.responderReason ? { errorReason: item.responderReason } : {}),
        // Tells a lost wake-up from a worker that came but could not answer.
        ...(item.asleep
          ? {
              push: relay.waker.lastPush,
              workerCame:
                item.answered === true || relay.waker.arrivedAt >= askedAt,
            }
          : {}),
      });
      timers.forEach(clearTimeout);
      relay.pending.delete(id);
      resolve(new Response(text, { status, headers }));
    };
    relay.pending.set(id, item);
    const ws = relay.socket(command.name);
    // Before the offer, because an answer clears the timers.
    later(
      () => {
        // The page is awake and saving, so there is nobody to wake.
        if (item.sent) return;
        item.asleep = true;
        void relay.waker.wake(later);
      },
      ws ? GRACE_MS : 0,
    );
    if (ws) relay.offer(item, ws);
  });
}

export function fail(relay, item, status) {
  item.done(
    item.sent && !item.isDirectTransfer && !item.isOutboundOp ? 504 : status,
  );
}

export function offer(relay, item, ws) {
  item.ws = ws;
  const isRead = READS.has(item.command.name);
  const command = isRead ? item.command : PROBE;
  try {
    ws.send(
      JSON.stringify({
        type: "read",
        id: item.id,
        ...command,
        ...(isRead && item.envelope ? { envelope: item.envelope } : {}),
      }),
    );
  } catch {
    item.ws = null;
  }
}

export async function sendWrite(relay, item) {
  // Set before waiting, so that nothing can send it a second time.
  item.sent = true;
  const grants = await relay.ensureGrantsLoaded();
  const status = refusal(await relay.live(), item, grants);
  if (!relay.pending.has(item.id)) return;
  if (status) return item.done(status);
  try {
    item.ws.send(
      JSON.stringify({
        type: "read",
        id: item.id,
        ...item.command,
        ...(item.envelope ? { envelope: item.envelope } : {}),
      }),
    );
  } catch {
    relay.fail(item, 503);
  }
}

function errorReasonAndResponder(item, hadPage) {
  const reason = item.workerOutdated
    ? "app_outdated"
    : hadPage
      ? "timeout"
      : "no_capable_responder";
  const responder =
    item.workerOutdated || item.workerRefused
      ? "background"
      : hadPage
        ? "foreground"
        : "none";
  return { reason, responder };
}

function buildErrorDiagnosticHeaders(item, status, hadPage) {
  if (status !== 404 && status !== 503) return undefined;
  const meta = item.responderMeta ?? item.workerMeta ?? null;
  if (status === 404) {
    return diagnosticHeaders({
      responder: item.responder ?? "none",
      meta,
      reason: item.responderReason ?? "legacy_refusal",
    });
  }
  return diagnosticHeaders({ ...errorReasonAndResponder(item, hadPage), meta });
}

function needsReadScope(relay, grants, envelope) {
  return !envelope && isMultiVaultEnabled(relay.env) && grants?.version > 0;
}

function resolveReadEnvelope(
  relay,
  session,
  grants,
  { client, command, vaultId },
) {
  const { activeGrants, effectiveGrant, isNoSelection } =
    resolveEffectiveSelection(relay.selection, grants.cached);
  if (isNoSelection && activeGrants.length > 0 && !vaultId) {
    return { ok: false, status: 403 };
  }
  return resolveSelectedRead(relay, session, grants, effectiveGrant, {
    client,
    command,
    vaultId,
  });
}

function resolveSelectedRead(
  relay,
  session,
  grants,
  effectiveGrant,
  { client, command, vaultId },
) {
  const activeVaultId = effectiveGrant?.vaultId ?? null;
  return resolveRelayScope({
    env: relay.env,
    session,
    grantsState: grants.cached,
    activeVaultId: vaultId ?? activeVaultId,
    sessionId: session?.id ?? "",
    clientId: client,
    canWrite: session?.client?.canWrite === true,
    toolName: command.name,
    expectedVaultId: vaultId,
  });
}

/** Shared authorisation before image operations can probe or move bytes. */
export async function authorizeTransferCall(
  relay,
  { client, command, vaultId, envelope },
) {
  const session = await relay.live();
  const grants = await relay.ensureGrantsLoaded();
  const status = refusal(
    session,
    { client, command, vaultId: envelope?.vaultId ?? vaultId, envelope },
    grants,
  );
  if (status) return { session, status };
  const renewal = renewIfNeeded(relay, session);
  if (renewal) await renewal;
  return { session, status: null };
}
