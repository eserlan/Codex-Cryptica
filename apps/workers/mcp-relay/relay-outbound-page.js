import {
  byteLengthBucket,
  OUTBOUND_CONSENT_REQUIRED_MESSAGE,
  OUTBOUND_IMAGE_PROBE,
  OUTBOUND_TAB_OFFLINE_MESSAGE,
  parseOutboundProbeAck,
} from "./outbound-export.js";
import { PAUSED, PAUSED_MESSAGE, pausedJson } from "./paused.js";
import { revalidateEnvelope } from "./scope.js";
import {
  IDLE_MS,
  RENEW_STEP_MS,
  HOLD_MS,
  FRONT_CHECK_MS,
  MAX_WAITING,
  empty,
  refusal,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export function revokeOutboundExports(relay) {
  relay.outbound.purgeAll();
  for (const item of [...relay.pending.values()]) {
    if (item.isOutboundProbe) {
      item.onProbeAck?.({
        text: JSON.stringify({
          visible: true,
          outboundImageConsented: false,
        }),
      });
    } else if (item.isOutboundOp) {
      item.done(
        403,
        JSON.stringify({
          status: "unavailable",
          errorCode: "consent_required",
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
  const askedAt = Date.now();
  const requestId = crypto.randomUUID();
  const logTelemetry = (status, hadPage, byteLength = 0, mode) => {
    console.log({
      request: requestId,
      kind,
      status,
      ms: Date.now() - askedAt,
      hadPage,
      byteLengthBucket: byteLengthBucket(byteLength),
      ...(mode ? { mode } : {}),
    });
  };
  const failJson = (status, errorCode, message, hadPage, mode) => {
    logTelemetry(status, hadPage, 0, mode);
    return Response.json(
      {
        status: "unavailable",
        errorCode,
        ...(envelope?.contractVersion === 2
          ? { vaultId: envelope.vaultId }
          : {}),
        message,
      },
      { status },
    );
  };

  const session = await relay.live();
  const grants = await relay.ensureGrantsLoaded();
  const authErr = refusal(
    session,
    { client, command, vaultId: envelope?.vaultId ?? vaultId, envelope },
    grants,
  );
  if (authErr) {
    logTelemetry(authErr, false);
    return { ok: false, response: empty(authErr) };
  }
  if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS) {
    await relay.renew(session);
  }
  return { ok: true, session, logTelemetry, failJson };
}

export async function probeOutbound(relay, client) {
  const ws = relay.socket();
  return ws
    ? relay.probeSocket(
        ws,
        client,
        OUTBOUND_IMAGE_PROBE,
        parseOutboundProbeAck,
        "isOutboundProbe",
      )
    : { ok: false, status: 503, errorCode: "tab_offline" };
}

export async function waitForFront(relay, client, command) {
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
  const until = Date.now() + HOLD_MS;
  relay.pending.set(item.id, item);
  try {
    for (;;) {
      const probe = await relay.probeOutbound(client);
      if (item.ended) return { ok: false, status: item.ended };
      const isAway = !probe.ok && probe.errorCode === "tab_offline";
      const isOver = probe.status === 410 || probe.status === PAUSED;
      if (!isAway || isOver || Date.now() >= until) return probe;
      if (!item.asleep) {
        item.asleep = true;
        void relay.waker.wake(later);
      }
      await new Promise((resolve) => {
        item.wakeUp = resolve;
        later(resolve, FRONT_CHECK_MS);
      });
      if (item.ended) return { ok: false, status: item.ended };
    }
  } finally {
    timers.forEach(clearTimeout);
    relay.pending.delete(item.id);
  }
}

export async function readyOutboundPage(
  relay,
  { client, command },
  failJson,
  mode,
) {
  if (relay.pending.size >= MAX_WAITING)
    return {
      ok: false,
      response: failJson(
        429,
        "transfer_busy",
        "Too many requests are waiting for Codex Cryptica. Wait a moment and try again.",
        !!relay.socket(),
        mode,
      ),
    };
  const probe = await relay.waitForFront(client, command);
  if (probe.ok) return { ok: true };
  if (probe.status === 410) return { ok: false, response: empty(410) };
  if (probe.status === PAUSED)
    return {
      ok: false,
      response: failJson(PAUSED, "vault_paused", PAUSED_MESSAGE, true, mode),
    };
  return {
    ok: false,
    response:
      probe.errorCode === "consent_required"
        ? failJson(
            403,
            "consent_required",
            OUTBOUND_CONSENT_REQUIRED_MESSAGE,
            true,
            mode,
          )
        : failJson(
            503,
            "tab_offline",
            OUTBOUND_TAB_OFFLINE_MESSAGE,
            !!relay.socket(),
            mode,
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
    { client, command: cmdPayload },
    failJson,
  );
  if (!probed.ok) return probed.response;
  const liveSession = await relay.live();
  if (!liveSession) return empty(410);
  if (envelope) {
    const grants = await relay.ensureGrantsLoaded();
    const check = revalidateEnvelope({
      envelope,
      session: liveSession,
      grantsState: grants?.cached,
      toolName: cmdPayload.name,
    });
    if (!check.ok) {
      return failJson(
        check.status,
        check.errorCode,
        "Grant is no longer active.",
        true,
      );
    }
  }
  const liveWs = relay.socket();
  if (!liveWs) {
    return failJson(503, "tab_offline", OUTBOUND_TAB_OFFLINE_MESSAGE, false);
  }
  const outcome = await relay.sendOutboundOp(liveWs, client, cmdPayload, {
    envelope,
  });
  return relay.finishOutboundOutcome(
    outcome,
    logTelemetry,
    undefined,
    envelope,
  );
}

export function finishOutboundOutcome(
  relay,
  outcome,
  logTelemetry,
  mode,
  envelope = null,
) {
  if (outcome.status === 410) {
    logTelemetry(410, true, 0, mode);
    return empty(410);
  }
  if (outcome.status === PAUSED) {
    logTelemetry(PAUSED, true, 0, mode);
    return envelope?.contractVersion === 2
      ? Response.json(
          {
            status: "unavailable",
            errorCode: "vault_paused",
            vaultId: envelope.vaultId,
            message: PAUSED_MESSAGE,
          },
          { status: PAUSED },
        )
      : pausedJson();
  }
  if (outcome.status === 503 && outcome.text === null) {
    logTelemetry(503, !!relay.socket(), 0, mode);
    return Response.json(
      {
        status: "unavailable",
        errorCode: "tab_offline",
        message: OUTBOUND_TAB_OFFLINE_MESSAGE,
      },
      { status: 503 },
    );
  }
  let status = outcome.status;
  let byteLength = 0;
  try {
    const parsed = JSON.parse(outcome.text ?? "");
    if (parsed?.status === "ok") {
      byteLength = Number(parsed.byteLength) || 0;
    } else if (parsed?.errorCode) {
      const map = {
        consent_required: 403,
        tab_offline: 503,
        not_found: 404,
        transfer_busy: 429,
        invalid_image_source: 422,
        unsupported_mime: 422,
        invalid_magic_bytes: 422,
        too_large: 422,
        too_large_for_resource: 422,
        preview_too_large: 422,
      };
      status = map[parsed.errorCode] ?? 503;
    }
  } catch {
    status = 503;
  }
  logTelemetry(status, true, byteLength, mode);
  return new Response(outcome.text, { status });
}
