import { EXPORT_UPLOAD_HOLD_MS } from "./outbound-export.js";
import { isPausedReply, PAUSED } from "./paused.js";
import {
  PROBE_MS,
  PULL_HOLD_MS,
  DIRECT_IMAGE_PROBE,
  parseDirectProbeAck,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export function probeSocket(
  relay,
  ws,
  client,
  probeCommand = DIRECT_IMAGE_PROBE,
  parseAck = parseDirectProbeAck,
  flagName = "isDirectProbe",
) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    let settled = false;
    const finish = (ok, status = 503, errorCode = "tab_offline") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      relay.pending.delete(id);
      resolve({ ok, status, errorCode });
    };
    const timer = setTimeout(() => finish(false, 503), PROBE_MS);
    const item = {
      id,
      client,
      command: probeCommand,
      ws,
      sent: false,
      [flagName]: true,
      done: (status) => finish(false, status),
      onProbeAck: (message) => {
        const ack = isPausedReply(message)
          ? { ok: false, status: PAUSED, errorCode: "vault_paused" }
          : parseAck(message);
        finish(ack.ok, ack.status, ack.errorCode);
      },
    };
    relay.pending.set(id, item);
    try {
      ws.send(JSON.stringify({ type: "read", id, ...probeCommand }));
    } catch {
      finish(false, 503);
    }
  });
}

export function notifyCancelDirectTransfer(relay, ws, transferId) {
  if (ws?.readyState !== 1) return;
  try {
    ws.send(JSON.stringify({ type: "cancel_direct_transfer", transferId }));
  } catch {
    // Best effort: browser enforces a matching deadline locally too.
  }
}

export function notifyCancelOutboundExport(relay, ws, exportId) {
  if (ws?.readyState !== 1) return;
  try {
    ws.send(JSON.stringify({ type: "cancel_outbound_export", exportId }));
  } catch {
    // Best effort: browser enforces matching deadline locally.
  }
}

export function sendOutboundOp(
  relay,
  ws,
  client,
  command,
  { exportId = null, envelope = null } = {},
) {
  return sendForegroundOperation(relay, ws, client, command, {
    envelope,
    flags: { isOutboundOp: true },
    timeoutMs: EXPORT_UPLOAD_HOLD_MS,
    onTimeout: () => {
      if (exportId) relay.notifyCancelOutboundExport(ws, exportId);
    },
    onDone: () => {
      if (exportId) relay.outbound.purgePendingUpload(exportId);
    },
  });
}

export function sendDirectTransfer(
  relay,
  ws,
  client,
  transferId,
  payloadValue,
  envelope = null,
) {
  return sendForegroundOperation(
    relay,
    ws,
    client,
    { name: "ingest_image_transfer", value: payloadValue },
    {
      envelope,
      flags: { isDirectTransfer: true, transferId },
      timeoutMs: PULL_HOLD_MS,
      onTimeout: () => relay.notifyCancelDirectTransfer(ws, transferId),
      onDone: () => relay.purgeTransfer(transferId),
    },
  );
}

function sendForegroundOperation(
  relay,
  ws,
  client,
  command,
  { envelope, flags, timeoutMs, onTimeout, onDone },
) {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    let settled = false;
    const item = {
      id,
      client,
      command,
      envelope,
      ws,
      sent: true,
      ...flags,
      done: (status, text = null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        relay.pending.delete(id);
        onDone();
        resolve({ status, text });
      },
    };
    const timer = setTimeout(() => {
      onTimeout();
      relay.fail(item, 503);
    }, timeoutMs);
    relay.pending.set(id, item);
    try {
      ws.send(
        JSON.stringify({
          type: "read",
          id,
          ...command,
          ...(envelope ? { envelope } : {}),
        }),
      );
    } catch {
      relay.fail(item, 503);
    }
  });
}
