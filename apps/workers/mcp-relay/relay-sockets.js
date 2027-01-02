import {
  compareClientCapability,
  getSocketConnSeq,
  getSocketMeta,
  isOutdatedReplyText,
  parseClientMeta,
  setSocketMeta,
  socketSupportsCommand,
} from "./client-meta.js";
import { isMultiVaultEnabled } from "./grants.js";
import { isPausedReply, PAUSED } from "./paused.js";
import { MAX_MESSAGE_CHARS, READS, refusal } from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export function broadcastState(relay, session) {
  for (const ws of relay.ctx.getWebSockets()) {
    if (ws.readyState === 1) relay.announce(ws, session);
  }
}

export function adopt(relay, server, session, clientMeta = null) {
  const incomingMeta = parseClientMeta(clientMeta);
  const existingSockets = relay.ctx.getWebSockets();
  const liveSockets = existingSockets.filter((ws) => ws.readyState === 1);
  if (
    liveSockets.some(
      (old) => compareClientCapability(incomingMeta, getSocketMeta(old)) < 0,
    )
  ) {
    // Send "Replaced" (never an unknown reason) so legacy tabs do not call /revoke.
    relay.ctx.acceptWebSocket(server);
    relay.dismiss(server, "Replaced", "newer_client_active");
    return;
  }
  const maxSeq = existingSockets.reduce(
    (max, ws) => Math.max(max, getSocketConnSeq(ws)),
    0,
  );
  // The same tab coming back after a drop we have not noticed yet.
  for (const [controller, ownerWs] of [...relay.activeDirectTransfers]) {
    if (ownerWs !== server) controller.abort("tab_offline");
  }
  for (const old of existingSockets) relay.dismiss(old, "Replaced");
  relay.ctx.acceptWebSocket(server);
  setSocketMeta(server, incomingMeta, { connSeq: maxSeq + 1 });
  relay.announce(server, session);
  for (const item of [...relay.pending.values()]) {
    adoptPendingItem(relay, item, server, session);
  }
}

export function dismiss(relay, ws, reason, detail = null) {
  // Clients can report a close late, so say it in a message first.
  if (ws.readyState === 1)
    ws.send(
      JSON.stringify({
        type: "ended",
        reason,
        ...(detail ? { detail } : {}),
      }),
    );
  ws.close(4001, reason);
}

function newestSocket(sockets) {
  let best;
  let bestSeq = -1;
  for (let i = sockets.length - 1; i >= 0; i--) {
    const ws = sockets[i];
    const seq = getSocketConnSeq(ws);
    if (seq > bestSeq) {
      best = ws;
      bestSeq = seq;
    }
  }
  return best;
}

export function socket(relay, commandName = null) {
  const liveSockets = relay.ctx
    .getWebSockets()
    .filter((ws) => ws.readyState === 1);
  if (liveSockets.length === 0) return undefined;
  if (!commandName) return newestSocket(liveSockets);
  const capable = liveSockets.filter((ws) =>
    socketSupportsCommand(ws, commandName),
  );
  return capable.length > 0 ? newestSocket(capable) : newestSocket(liveSockets);
}

export function announce(relay, ws, { client, until }) {
  ws.send(
    JSON.stringify({
      type: "state",
      pings: true,
      client: client?.name ?? null,
      ...(client?.canWrite ? { canWrite: true } : {}),
      ...(isMultiVaultEnabled(relay.env)
        ? {
            grantVersion: relay.grants.version,
            selectedVaultId: relay.selection?.selectedVaultId ?? null,
          }
        : {}),
      expiresAt: until,
    }),
  );
}

export function handlePendingReply(relay, item, message) {
  if (item.isAvailabilityProbe) return item.onAvailabilityAck(message);
  if (item.isRuntimeProbe) return item.onRuntimeProbeAck(message);
  if (item.isDirectProbe || item.isOutboundProbe)
    return item.onProbeAck(message);
  // The app says this only when it is certain that nothing was changed.
  if (isPausedReply(message)) return item.done(PAUSED);
  if (!item.sent && !READS.has(item.command.name)) return relay.sendWrite(item);
  if (typeof message.text === "string") {
    item.responder = "foreground";
    item.responderMeta = getSocketMeta(item.ws);
    if (isOutdatedReplyText(message.text))
      item.responderReason = "app_outdated";
    item.done(200, message.text);
  } else if (message.refused === true) {
    item.responder = "foreground";
    item.responderMeta = getSocketMeta(item.ws);
    item.responderReason = "legacy_refusal";
    item.done(404);
  }
}

export function webSocketMessage(relay, ws, data) {
  const message = parseSocketMessage(data);
  if (message === undefined) return;
  if (handleRevocation(relay, ws, message)) return;
  const item = relay.pending.get(message?.id);
  if (item?.ws === ws) relay.handlePendingReply(item, message);
}

export function webSocketClose(relay, ws) {
  relay.release(ws);
  // Completes the closing handshake, so that the tab notices at once.
  ws.close();
}

export function release(relay, ws) {
  for (const [controller, ownerWs] of [...relay.activeDirectTransfers]) {
    if (ownerWs === ws) controller.abort("tab_offline");
  }
  const hasOtherSocket = relay.ctx
    .getWebSockets()
    .some((other) => other !== ws && other.readyState === 1);
  relay.outbound.purgeForSocket(ws, hasOtherSocket);
  for (const item of [...relay.pending.values()]) {
    if (item.ws !== ws) continue;
    if (mustFailOnDisconnect(item)) {
      if (item.isOutboundProbe || item.isOutboundOp) {
        item.failureReason ??= "probe_socket_closed";
      }
      relay.fail(item, 503);
    } else {
      item.ws = null;
    }
  }
}

export function webSocketError(relay, ws) {
  relay.release(ws);
}

function adoptPendingItem(relay, item, server, session) {
  const status = refusal(session, item, relay.activeGrants());
  // It asks the new socket by itself.
  if (item.waitsForFront) return;
  // The service worker is storing this one, and will answer for it.
  if (item.taken && !status) return;
  // A write that went out may have run, so it is never sent again.
  if (status || mustFailOnDisconnect(item)) relay.fail(item, status ?? 503);
  else relay.offer(item, server);
}

function mustFailOnDisconnect(item) {
  return (
    item.sent ||
    item.isDirectProbe ||
    item.isDirectTransfer ||
    item.isOutboundProbe ||
    item.isOutboundOp ||
    item.isAvailabilityProbe ||
    item.isRuntimeProbe
  );
}

function parseSocketMessage(data) {
  if (typeof data !== "string" || data.length > MAX_MESSAGE_CHARS) return;
  let message;
  try {
    message = JSON.parse(data);
  } catch {
    return;
  }
  return message;
}

function handleRevocation(relay, ws, message) {
  if (message?.type === "revoke_direct_image_transfer") {
    if (relay.socket() === ws) relay.revokeDirectTransfers();
    return true;
  }
  if (message?.type === "revoke_outbound_image_export") {
    if (relay.socket() === ws) relay.revokeOutboundExports();
    return true;
  }
  return false;
}
