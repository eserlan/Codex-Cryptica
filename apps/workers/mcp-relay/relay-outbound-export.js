import {
  bytesToBase64,
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  newExportId,
  newSecret,
  OUTBOUND_CONSENT_REQUIRED_MESSAGE,
  OUTBOUND_TAB_OFFLINE_MESSAGE,
  sanitiseExportFilename,
  sha256Bytes,
} from "./outbound-export.js";
import { revalidateEnvelope } from "./scope.js";
import { empty } from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export async function reserveAndDispatchExport(
  relay,
  { liveWs, client, sessionUuid, parsedCmd, mode, envelope = null },
) {
  const exportId = newExportId(sessionUuid);
  const uploadToken = newSecret();
  const downloadToken = newSecret();
  const [uploadTokenHash, downloadTokenHash] = await Promise.all([
    sha256Bytes(uploadToken),
    sha256Bytes(downloadToken),
  ]);
  const startEpoch = relay.outbound.revocationEpoch;
  relay.outbound.reservePendingUpload({
    exportId,
    uploadTokenHash,
    downloadTokenHash,
    mode,
    ws: liveWs,
    vaultId: envelope?.vaultId,
    grantId: envelope?.grantId,
    envelope,
  });
  const outcome = await relay.sendOutboundOp(
    liveWs,
    client,
    {
      name: "stage_entity_image_export",
      value: JSON.stringify({
        entityId: parsedCmd.entityId,
        imageId: parsedCmd.imageId,
        exportId,
        uploadToken,
        mode,
        ...(envelope?.vaultId ? { vaultId: envelope.vaultId } : {}),
        ...(envelope?.grantId ? { grantId: envelope.grantId } : {}),
      }),
    },
    { exportId, envelope },
  );
  return { exportId, downloadToken, startEpoch, outcome };
}

export function finalizeResourceExport(
  relay,
  exportId,
  parsedCmd,
  reply,
  { failJson, logTelemetry, envelope = null },
) {
  const taken = relay.outbound.takeStagedExport(exportId);
  if (!taken) {
    return failJson(
      503,
      "tab_offline",
      OUTBOUND_TAB_OFFLINE_MESSAGE,
      !!relay.socket(),
      "resource",
    );
  }
  if (taken.byteLength > MAX_RESOURCE_EXPORT_RAW_BYTES) {
    taken.bytes.fill(0);
    return failJson(
      422,
      "too_large_for_resource",
      'Image exceeds the 48 KiB limit for embedded resource mode. Retry export_entity_image with mode: "url".',
      true,
      "resource",
    );
  }
  logTelemetry(200, true, taken.byteLength, "resource");
  const blob = bytesToBase64(taken.bytes);
  taken.bytes.fill(0);
  return Response.json({
    status: "ok",
    ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
    mode: "resource",
    exportId,
    entityId: parsedCmd.entityId,
    imageId: parsedCmd.imageId,
    sha256: taken.sha256,
    mimeType: taken.mimeType,
    width: reply.width,
    height: reply.height,
    byteLength: taken.byteLength,
    ...(reply.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
    blob,
  });
}

export function finalizeUrlExport(
  relay,
  exportId,
  downloadToken,
  parsedCmd,
  reply,
  { failJson, logTelemetry, envelope = null },
) {
  const staged = relay.outbound.stagedExports.get(exportId);
  if (!staged) {
    return failJson(
      503,
      "tab_offline",
      OUTBOUND_TAB_OFFLINE_MESSAGE,
      !!relay.socket(),
      "url",
    );
  }
  staged.fileName = sanitiseExportFilename(reply.fileName, staged.mimeType);
  logTelemetry(200, true, staged.byteLength, "url");
  return Response.json({
    status: "ok",
    ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
    exportId,
    entityId: parsedCmd.entityId,
    imageId: parsedCmd.imageId,
    sha256: staged.sha256,
    mimeType: staged.mimeType,
    width: reply.width,
    height: reply.height,
    byteLength: staged.byteLength,
    fileName: staged.fileName,
    expiresAt: staged.expiresAt,
    downloadUrl: `${relay.env.ORIGIN}/export/${exportId}?token=${downloadToken}`,
    ...(reply.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
  });
}

export function parseStagedReply(relay, text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function verifyReadyForExport(
  relay,
  client,
  command,
  mode,
  vaultId,
  envelope = null,
) {
  const prep = await relay.prepareOutboundCall(
    { client, command, vaultId, envelope },
    "outbound_export",
  );
  if (!prep.ok) return prep;
  const { failJson } = prep;
  if (!relay.outbound.hasCapacity()) {
    return {
      ok: false,
      response: failJson(
        429,
        "transfer_busy",
        "Too many outbound image exports are currently in progress. Wait a moment and try again.",
        true,
        mode,
      ),
    };
  }
  const probed = await relay.readyOutboundPage(
    { client, command },
    failJson,
    mode,
  );
  if (!probed.ok) return probed;
  const liveSession = await relay.live();
  if (!liveSession) return { ok: false, response: empty(410) };
  if (envelope) {
    const grants = await relay.ensureGrantsLoaded();
    const check = revalidateEnvelope({
      envelope,
      session: liveSession,
      grantsState: grants?.cached,
      toolName: command.name,
    });
    if (!check.ok) {
      return {
        ok: false,
        response: failJson(
          check.status,
          check.errorCode,
          "Grant is no longer active.",
          true,
          mode,
        ),
      };
    }
  }
  const liveWs = relay.socket();
  if (!liveWs) {
    return {
      ok: false,
      response: failJson(
        503,
        "tab_offline",
        OUTBOUND_TAB_OFFLINE_MESSAGE,
        false,
        mode,
      ),
    };
  }
  if (!relay.outbound.hasCapacity()) {
    return {
      ok: false,
      response: failJson(
        429,
        "transfer_busy",
        "Too many outbound image exports are currently in progress. Wait a moment and try again.",
        true,
        mode,
      ),
    };
  }
  return { ...prep, liveWs };
}

export async function revalidateExportEnvelope(
  relay,
  envelope,
  toolName,
  exportId,
  mode,
  failJson,
) {
  if (!envelope) return null;
  const grants = await relay.ensureGrantsLoaded();
  const check = revalidateEnvelope({
    envelope,
    session: await relay.live(),
    grantsState: grants?.cached,
    toolName,
  });
  if (check.ok) return null;
  relay.outbound.purgeStagedExport(exportId);
  return failJson(
    check.status,
    check.errorCode,
    "Grant is no longer active.",
    true,
    mode,
  );
}

export async function verifyStagedExportOutcome(
  relay,
  {
    exportId,
    startEpoch,
    outcome,
    mode,
    envelope,
    toolName,
    logTelemetry,
    failJson,
  },
) {
  if (outcome.status !== 200 || !outcome.text) {
    relay.outbound.purgeStagedExport(exportId);
    return {
      ok: false,
      response: relay.finishOutboundOutcome(
        outcome,
        logTelemetry,
        mode,
        envelope,
      ),
    };
  }
  const reply = relay.parseStagedReply(outcome.text);
  if (!reply || reply.status !== "staged") {
    relay.outbound.purgeStagedExport(exportId);
    return {
      ok: false,
      response: reply
        ? relay.finishOutboundOutcome(outcome, logTelemetry, mode, envelope)
        : (logTelemetry(503, true, 0, mode), empty(503)),
    };
  }
  if (relay.outbound.revocationEpoch !== startEpoch) {
    relay.outbound.purgeStagedExport(exportId);
    return {
      ok: false,
      response: failJson(
        403,
        "consent_required",
        OUTBOUND_CONSENT_REQUIRED_MESSAGE,
        true,
        mode,
      ),
    };
  }
  const envelopeError = await relay.revalidateExportEnvelope(
    envelope,
    toolName,
    exportId,
    mode,
    failJson,
  );
  if (envelopeError) return { ok: false, response: envelopeError };
  return { ok: true, reply };
}

export async function outboundExport(
  relay,
  { client, session: reqSession, command, vaultId },
) {
  const envelope = command?.envelope ?? null;
  const cmdPayload = { name: command.name, value: command.value };
  const parsedCmd = relay.parseStagedReply(cmdPayload.value);
  if (!parsedCmd) return empty(400);
  const mode = parsedCmd.mode === "resource" ? "resource" : "url";
  const ready = await relay.verifyReadyForExport(
    client,
    cmdPayload,
    mode,
    vaultId,
    envelope,
  );
  if (!ready.ok) return ready.response;

  const { session, liveWs, logTelemetry, failJson } = ready;
  const sessionUuid =
    typeof reqSession === "string" && reqSession
      ? reqSession
      : (session.id ?? crypto.randomUUID());
  const { exportId, downloadToken, startEpoch, outcome } =
    await relay.reserveAndDispatchExport({
      liveWs,
      client,
      sessionUuid,
      parsedCmd,
      mode,
      envelope,
    });
  const verified = await relay.verifyStagedExportOutcome({
    exportId,
    startEpoch,
    outcome,
    mode,
    envelope,
    toolName: cmdPayload.name,
    logTelemetry,
    failJson,
  });
  if (!verified.ok) return verified.response;

  const opts = { failJson, logTelemetry, envelope };
  return mode === "resource"
    ? relay.finalizeResourceExport(exportId, parsedCmd, verified.reply, opts)
    : relay.finalizeUrlExport(
        exportId,
        downloadToken,
        parsedCmd,
        verified.reply,
        opts,
      );
}
