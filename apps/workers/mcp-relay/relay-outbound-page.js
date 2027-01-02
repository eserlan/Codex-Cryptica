import { getSocketMeta } from "./client-meta.js";
import { authorizeTransferCall } from "./relay-requests.js";

import { createTransferTelemetry } from "./relay-protocol.js";
import {
  buildOutboundDiagnostics,
  countLiveSockets,
  isAllowlistedOutboundReason,
  OUTBOUND_FAILURE_REASONS,
  outboundFailureMessage,
  parseOutboundProbeAckWithReason,
} from "./outbound-diagnostics.js";
import {
  OUTBOUND_CONSENT_REQUIRED_MESSAGE,
  OUTBOUND_IMAGE_PROBE,
} from "./outbound-export.js";
import { PAUSED, PAUSED_MESSAGE, pausedJson } from "./paused.js";
import { revalidateEnvelope } from "./scope.js";
import {
  HOLD_MS,
  PROBE_MS,
  FRONT_CHECK_MS,
  MAX_WAITING,
  empty,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export function revokeOutboundExports(relay) {
  relay.outbound.purgeAll();
  for (const item of [...relay.pending.values()]) {
    if (item.isOutboundProbe) {
      item.onProbeAck?.({
        text: JSON.stringify({
          visible: true,
          tabLive: true,
          outboundImageConsented: false,
        }),
      });
    } else if (item.isOutboundOp) {
      item.done(
        403,
        JSON.stringify({
          status: "unavailable",
          errorCode: "consent_required",
          reason: OUTBOUND_FAILURE_REASONS.CONSENT_REQUIRED,
          message: OUTBOUND_CONSENT_REQUIRED_MESSAGE,
        }),
      );
    }
  }
}

export async function prepareOutboundCall(
  relay,
  { client, command, vaultId, envelope = null },
  kind,
) {
  const { logTelemetry, failJson } = createTransferTelemetry(kind, envelope);
  const { session, status: authErr } = await authorizeTransferCall(relay, {
    client,
    command,
    vaultId,
    envelope,
  });
  if (authErr) {
    logTelemetry(authErr, false);
    return { ok: false, response: empty(authErr) };
  }
  return { ok: true, session, logTelemetry, failJson };
}

export async function probeOutbound(relay, client, options = {}) {
  const ws = relay.socket("outbound_image");
  const socketCount = countLiveSockets(relay);
  if (!ws) {
    return {
      ok: false,
      status: 503,
      errorCode: "tab_offline",
      reason: OUTBOUND_FAILURE_REASONS.NO_SOCKET,
      hadSocket: false,
      socketCount: 0,
    };
  }
  const probe = await relay.probeSocket(
    ws,
    client,
    OUTBOUND_IMAGE_PROBE,
    parseOutboundProbeAckWithReason,
    "isOutboundProbe",
    options,
  );
  return {
    ...probe,
    hadSocket: true,
    socketCount: Math.max(1, socketCount),
  };
}

export async function waitForFront(
  relay,
  client,
  command,
  { envelope = null } = {},
) {
  const item = {
    id: crypto.randomUUID(),
    client,
    command,
    ws: null,
    waitsForFront: true,
    done: (status) => {
      item.ended ??= status;
      item.wakeUp?.();
    },
  };
  const timers = [];
  const later = (run, ms) => timers.push(setTimeout(run, ms));
  const startedAt = Date.now();
  const until = startedAt + HOLD_MS;
  let lastProbe = null;
  relay.pending.set(item.id, item);
  try {
    for (;;) {
      const remaining = until - Date.now();
      if (remaining <= 0 && lastProbe) {
        return { ...lastProbe, waitedMs: Math.max(0, Date.now() - startedAt) };
      }
      const timeoutMs = Math.min(PROBE_MS, Math.max(1, remaining));
      const probe = await relay.probeOutbound(client, { timeoutMs, envelope });
      lastProbe = probe;
      if (item.ended) {
        return {
          ok: false,
          status: item.ended,
          waitedMs: Math.max(0, Date.now() - startedAt),
        };
      }
      if (!shouldWaitForFront(probe, until)) {
        return { ...probe, waitedMs: Math.max(0, Date.now() - startedAt) };
      }
      if (!item.asleep) {
        item.asleep = true;
        void relay.waker.wake(later);
      }
      const waitRemaining = until - Date.now();
      if (waitRemaining <= 0) {
        return { ...probe, waitedMs: Math.max(0, Date.now() - startedAt) };
      }
      await new Promise((resolve) => {
        item.wakeUp = resolve;
        later(resolve, Math.min(FRONT_CHECK_MS, waitRemaining));
      });
      if (item.ended) {
        return {
          ok: false,
          status: item.ended,
          waitedMs: Math.max(0, Date.now() - startedAt),
        };
      }
    }
  } finally {
    timers.forEach(clearTimeout);
    relay.pending.delete(item.id);
  }
}

export async function readyOutboundPage(
  relay,
  { client, command, envelope = null },
  failJson,
  mode,
) {
  if (relay.pending.size >= MAX_WAITING) {
    const socketCount = countLiveSockets(relay);
    return {
      ok: false,
      response: failJson(
        429,
        "transfer_busy",
        outboundFailureMessage(OUTBOUND_FAILURE_REASONS.TRANSFER_BUSY),
        socketCount > 0,
        mode,
        {
          reason: OUTBOUND_FAILURE_REASONS.TRANSFER_BUSY,
          diagnostics: buildOutboundDiagnostics({
            hadSocket: socketCount > 0,
            socketCount,
            waitedMs: 0,
          }),
        },
      ),
    };
  }
  const waitStartedAt = Date.now();
  const probe = await relay.waitForFront(client, command, { envelope });
  const waitedMs = probe.waitedMs ?? Math.max(0, Date.now() - waitStartedAt);
  if (probe.ok) {
    return {
      ok: true,
      waitedMs,
      responderMeta: probe.responderMeta ?? null,
      socketCount: probe.socketCount,
      tabVisible: probe.tabVisible,
    };
  }
  if (probe.status === 410) return { ok: false, response: empty(410) };

  const socketCountNow = countLiveSockets(relay);
  const hadSocket = probe.hadSocket ?? socketCountNow > 0;
  const diagnostics = buildOutboundDiagnostics({
    hadSocket,
    socketCount: probe.socketCount ?? socketCountNow,
    tabVisible: probe.tabVisible,
    responderMeta: probe.responderMeta ?? null,
    waitedMs,
  });

  if (probe.status === PAUSED) {
    return {
      ok: false,
      response: failJson(PAUSED, "vault_paused", PAUSED_MESSAGE, true, mode, {
        reason: OUTBOUND_FAILURE_REASONS.VAULT_PAUSED,
        diagnostics,
      }),
    };
  }
  if (probe.errorCode === "consent_required") {
    return {
      ok: false,
      response: failJson(
        403,
        "consent_required",
        OUTBOUND_CONSENT_REQUIRED_MESSAGE,
        true,
        mode,
        {
          reason: OUTBOUND_FAILURE_REASONS.CONSENT_REQUIRED,
          diagnostics,
        },
      ),
    };
  }
  const reason = isAllowlistedOutboundReason(probe.reason)
    ? probe.reason
    : hadSocket
      ? OUTBOUND_FAILURE_REASONS.PROBE_TIMEOUT
      : OUTBOUND_FAILURE_REASONS.NO_SOCKET;
  return {
    ok: false,
    response: failJson(
      503,
      "tab_offline",
      outboundFailureMessage(reason),
      hadSocket,
      mode,
      { reason, diagnostics },
    ),
  };
}

export async function outboundPreview(relay, { client, command, vaultId }) {
  const envelope = command?.envelope ?? null;
  const cmdPayload = { name: command.name, value: command.value };
  const prep = await relay.prepareOutboundCall(
    { client, command: cmdPayload, vaultId, envelope },
    "outbound_preview",
  );
  if (!prep.ok) return prep.response;
  const { logTelemetry, failJson } = prep;
  const probed = await relay.readyOutboundPage(
    { client, command: cmdPayload, envelope },
    failJson,
  );
  if (!probed.ok) return probed.response;
  const liveSession = await relay.live();
  if (!liveSession) return empty(410);
  if (envelope) {
    const error = await checkOutboundEnvelope(
      relay,
      liveSession,
      envelope,
      cmdPayload.name,
      failJson,
    );
    if (error) return error;
  }
  const liveWs = relay.socket("outbound_image");
  if (!liveWs) {
    return failJson(
      503,
      "tab_offline",
      outboundFailureMessage(OUTBOUND_FAILURE_REASONS.NO_SOCKET),
      false,
      undefined,
      {
        reason: OUTBOUND_FAILURE_REASONS.NO_SOCKET,
        diagnostics: buildOutboundDiagnostics({
          hadSocket: false,
          socketCount: 0,
          waitedMs: probed.waitedMs ?? 0,
        }),
      },
    );
  }
  const opStartedAt = Date.now();
  const responderMeta = getSocketMeta(liveWs);
  const outcome = await relay.sendOutboundOp(liveWs, client, cmdPayload, {
    envelope,
  });
  return relay.finishOutboundOutcome(
    outcome,
    logTelemetry,
    undefined,
    envelope,
    { responderMeta, startedAt: opStartedAt },
  );
}

function buildPausedOutcomeResponse(envelope) {
  if (envelope?.contractVersion !== 2) return pausedJson();
  return Response.json(
    {
      status: "unavailable",
      errorCode: "vault_paused",
      reason: OUTBOUND_FAILURE_REASONS.VAULT_PAUSED,
      vaultId: envelope.vaultId,
      message: PAUSED_MESSAGE,
    },
    { status: PAUSED },
  );
}

function resolveMissingTextReason(outcome, hasSocket) {
  if (isAllowlistedOutboundReason(outcome.reason)) return outcome.reason;
  return hasSocket
    ? OUTBOUND_FAILURE_REASONS.OPERATION_TIMEOUT
    : OUTBOUND_FAILURE_REASONS.NO_SOCKET;
}

function buildMissingTextOutcomeResponse(
  relay,
  outcome,
  logTelemetry,
  mode,
  envelope,
  context,
) {
  const socketCount = countLiveSockets(relay);
  const hasSocket = socketCount > 0;
  const reason = resolveMissingTextReason(outcome, hasSocket);
  const waitedMs =
    context?.startedAt !== undefined
      ? Math.max(0, Date.now() - context.startedAt)
      : (context?.waitedMs ?? 0);
  const hadSocket =
    hasSocket ||
    reason === OUTBOUND_FAILURE_REASONS.OPERATION_TIMEOUT ||
    reason === OUTBOUND_FAILURE_REASONS.PROBE_SOCKET_CLOSED;
  const diagnostics = buildOutboundDiagnostics({
    hadSocket,
    socketCount,
    responderMeta: context?.responderMeta ?? null,
    waitedMs,
  });
  logTelemetry(503, hasSocket, 0, mode, reason);
  return Response.json(
    {
      status: "unavailable",
      errorCode: "tab_offline",
      reason,
      ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
      message: outboundFailureMessage(reason),
      diagnostics,
    },
    { status: 503 },
  );
}

export function finishOutboundOutcome(
  relay,
  outcome,
  logTelemetry,
  mode,
  envelope = null,
  context = {},
) {
  if (outcome.status === 410) {
    logTelemetry(410, true, 0, mode);
    return empty(410);
  }
  if (outcome.status === PAUSED) {
    logTelemetry(PAUSED, true, 0, mode);
    return buildPausedOutcomeResponse(envelope);
  }
  if (outcome.status === 503 && outcome.text === null) {
    return buildMissingTextOutcomeResponse(
      relay,
      outcome,
      logTelemetry,
      mode,
      envelope,
      context,
    );
  }
  const { status, byteLength, reason } = outboundResultDetails(outcome);
  if (reason) logTelemetry(status, true, byteLength, mode, reason);
  else logTelemetry(status, true, byteLength, mode);
  return new Response(outcome.text, { status });
}

function shouldWaitForFront(probe, until) {
  if (probe.ok) return false;
  if (probe.status === 410 || probe.status === PAUSED) return false;
  if (probe.errorCode !== "tab_offline") return false;
  if (probe.reason === OUTBOUND_FAILURE_REASONS.WRONG_VAULT_ACTIVE) {
    return false;
  }
  return Date.now() < until;
}

const OUTBOUND_ERROR_STATUS_MAP = Object.freeze({
  consent_required: 403,
  tab_offline: 503,
  not_found: 404,
  map_not_found: 404,
  no_map_image: 422,
  stale_revision: 409,
  transfer_busy: 429,
  invalid_image_source: 422,
  unsupported_mime: 422,
  invalid_magic_bytes: 422,
  too_large: 422,
  too_large_for_resource: 422,
  preview_too_large: 422,
});

function outboundResultDetails(outcome) {
  let parsed;
  try {
    parsed = JSON.parse(outcome.text ?? "");
  } catch {
    return { status: 503, byteLength: 0 };
  }
  if (parsed?.status === "ok") {
    return {
      status: outcome.status,
      byteLength: Number(parsed.byteLength) || 0,
    };
  }
  if (parsed?.errorCode) {
    const status = OUTBOUND_ERROR_STATUS_MAP[parsed.errorCode] ?? 503;
    const reason = isAllowlistedOutboundReason(parsed.reason)
      ? parsed.reason
      : undefined;
    return { status, byteLength: 0, reason };
  }
  return { status: outcome.status, byteLength: 0 };
}

export async function checkOutboundEnvelope(
  relay,
  session,
  envelope,
  toolName,
  failJson,
  mode,
) {
  const grants = await relay.ensureGrantsLoaded();
  const check = revalidateEnvelope({
    envelope,
    session,
    grantsState: grants?.cached,
    toolName,
  });
  return check.ok
    ? null
    : failJson(
        check.status,
        check.errorCode,
        "Grant is no longer active.",
        true,
        mode,
      );
}
