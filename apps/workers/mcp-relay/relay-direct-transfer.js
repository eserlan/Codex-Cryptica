import { authorizeTransferCall } from "./relay-requests.js";

import { createTransferTelemetry } from "./relay-protocol.js";
import { fetchBoundedImage } from "./image-fetch.js";

import { PAUSED, PAUSED_MESSAGE, pausedJson } from "./paused.js";
import { revalidateEnvelope } from "./scope.js";
import {
  TAB_OFFLINE_MESSAGE,
  CONSENT_REQUIRED_MESSAGE,
  empty,
  abortedDirectResponse,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export async function probeAndFetchDirectImage(
  relay,
  initialWs,
  client,
  downloadUrl,
  failJson,
  signal,
) {
  const probe = await relay.probeSocket(initialWs, client);
  const abortedAfterProbe = abortedDirectResponse(
    signal,
    failJson,
    !!relay.socket(),
  );
  if (abortedAfterProbe) return abortedAfterProbe;
  if (!probe.ok) return directProbeFailure(probe, failJson);
  if (!(await relay.live())) return { ok: false, status: 410, hadPage: true };
  const abortedAfterLive = abortedDirectResponse(
    signal,
    failJson,
    !!relay.socket(),
  );
  if (abortedAfterLive) return abortedAfterLive;
  if (!relay.socket()) {
    return {
      ok: false,
      response: failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false),
    };
  }
  const fetched = await fetchBoundedImage(downloadUrl, relay.env, fetch, {
    signal,
  });
  const abortedAfterFetch = abortedDirectResponse(
    signal,
    failJson,
    !!relay.socket(),
  );
  if (abortedAfterFetch) return abortedAfterFetch;
  if (!fetched.ok) {
    return {
      ok: false,
      response: failJson(422, fetched.errorCode, fetched.message, true),
    };
  }
  return { ok: true, fetched };
}

export function unwrapDirectFailure(relay, step, logTelemetry) {
  if (step.response) return step.response;
  logTelemetry(step.status, step.hadPage);
  return empty(step.status);
}

export function formatDirectOutcome(relay, outcome) {
  if (outcome.status === 410) return empty(410);
  if (outcome.status === PAUSED) return pausedJson();
  if (outcome.status === 503 && outcome.text === null) {
    return Response.json(
      {
        status: "unavailable",
        transferState: "failed",
        errorCode: "tab_offline",
        message: TAB_OFFLINE_MESSAGE,
      },
      { status: 503 },
    );
  }
  return new Response(outcome.text, { status: outcome.status });
}

export async function runAuthorizedDirectTransfer(
  relay,
  { initialWs, client, command, downloadUrl, fileName, envelope = null },
  { failJson, logTelemetry },
) {
  let inFlightHeld = true;
  const abortController = new AbortController();
  relay.activeDirectTransfers.set(abortController, initialWs);
  relay.inFlightDirectFetches++;
  try {
    const fetchStep = await relay.probeAndFetchDirectImage(
      initialWs,
      client,
      downloadUrl,
      failJson,
      abortController.signal,
    );
    if (!fetchStep.ok)
      return relay.unwrapDirectFailure(fetchStep, logTelemetry);

    const ready = await readyDirectSocket(
      relay,
      envelope,
      abortController.signal,
      { logTelemetry, failJson },
    );
    if (!ready.ok) return ready.response;
    const liveWs = ready.liveWs;

    const staged = await relay.stageAndDispatchDirectTransfer(
      {
        ws: liveWs,
        command,
        fetched: fetchStep.fetched,
        fileName,
        signal: abortController.signal,
        envelope,
      },
      failJson,
    );
    fetchStep.fetched = null;
    if (!staged.ok) return relay.unwrapDirectFailure(staged, logTelemetry);

    relay.inFlightDirectFetches--;
    inFlightHeld = false;
    relay.activeDirectTransfers.delete(abortController);

    const outcome = await relay.sendDirectTransfer(
      liveWs,
      client,
      staged.transferId,
      staged.payloadValue,
      envelope,
    );
    logTelemetry(outcome.status, true, staged.byteLength);
    return relay.formatDirectOutcome(outcome);
  } finally {
    relay.activeDirectTransfers.delete(abortController);
    if (inFlightHeld) relay.inFlightDirectFetches--;
  }
}

export async function directTransfer(
  relay,
  { client, command, downloadUrl, fileName, vaultId, envelope = null },
) {
  const { logTelemetry, failJson } = createTransferTelemetry(
    "direct_image",
    envelope,
    { transferState: "failed" },
  );

  const { status: authErr } = await authorizeTransferCall(relay, {
    client,
    command,
    vaultId,
    envelope,
  });
  if (authErr) {
    logTelemetry(authErr, false);
    return empty(authErr);
  }
  if (!relay.hasTransferCapacity()) {
    return failJson(
      429,
      "transfer_busy",
      "Too many direct image transfers are currently in progress. Wait a moment and try again.",
      !!relay.socket(),
    );
  }

  const initialWs = relay.socket();
  if (!initialWs) {
    return failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false);
  }

  return relay.runAuthorizedDirectTransfer(
    { initialWs, client, command, downloadUrl, fileName, envelope },
    { failJson, logTelemetry },
  );
}

function directProbeFailure(probe, failJson) {
  if (probe.status === 410) {
    return { ok: false, status: 410, hadPage: true };
  }
  if (probe.status === PAUSED)
    return {
      ok: false,
      response: failJson(PAUSED, "vault_paused", PAUSED_MESSAGE, true),
    };
  return {
    ok: false,
    response:
      probe.errorCode === "consent_required"
        ? failJson(403, "consent_required", CONSENT_REQUIRED_MESSAGE, true)
        : failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, true),
  };
}

async function readyDirectSocket(
  relay,
  envelope,
  signal,
  { logTelemetry, failJson },
) {
  const liveSession = await relay.live();
  const liveWs = relay.socket();
  if (!liveSession) {
    logTelemetry(410, !!liveWs);
    return { ok: false, response: empty(410) };
  }
  if (envelope) {
    const grants = await relay.ensureGrantsLoaded();
    const check = revalidateEnvelope({
      envelope,
      session: liveSession,
      grantsState: grants?.cached,
      toolName: "request_image_transfer",
    });
    if (!check.ok) {
      return {
        ok: false,
        response: failJson(
          check.status,
          check.errorCode,
          "Nothing was changed. The vault grant is no longer active.",
          !!liveWs,
        ),
      };
    }
  }
  const aborted = abortedDirectResponse(signal, failJson, !!liveWs);
  if (aborted)
    return {
      ok: false,
      response: relay.unwrapDirectFailure(aborted, logTelemetry),
    };
  if (!liveWs) {
    return {
      ok: false,
      response: failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false),
    };
  }
  return { ok: true, liveWs };
}
