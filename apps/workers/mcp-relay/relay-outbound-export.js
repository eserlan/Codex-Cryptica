import { getSocketMeta } from "./client-meta.js";
import { checkOutboundEnvelope } from "./relay-outbound-page.js";
import {
  buildOutboundDiagnostics,
  countLiveSockets,
  OUTBOUND_FAILURE_REASONS,
  outboundFailureMessage,
} from "./outbound-diagnostics.js";
import {
  bytesToBase64,
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  newExportId,
  newSecret,
  OUTBOUND_CONSENT_REQUIRED_MESSAGE,
  sanitiseExportFilename,
  sha256Bytes,
} from "./outbound-export.js";
import { revalidateEnvelope } from "./scope.js";
import { empty } from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

function buildStageBrowserCommand(
  toolName,
  parsedCmd,
  exportId,
  uploadToken,
  mode,
  envelope,
) {
  const scopeFields = {
    ...(envelope?.vaultId ? { vaultId: envelope.vaultId } : {}),
    ...(envelope?.grantId ? { grantId: envelope.grantId } : {}),
  };
  if (toolName === "export_map_image") {
    return {
      name: "stage_map_image_export",
      value: JSON.stringify({
        mapId: parsedCmd.mapId,
        ...(parsedCmd.expectedRevision !== undefined
          ? { expectedRevision: parsedCmd.expectedRevision }
          : {}),
        exportId,
        uploadToken,
        mode,
        ...scopeFields,
      }),
    };
  }
  return {
    name: "stage_entity_image_export",
    value: JSON.stringify({
      entityId: parsedCmd.entityId,
      imageId: parsedCmd.imageId,
      exportId,
      uploadToken,
      mode,
      ...scopeFields,
    }),
  };
}

function buildExportTargetFields(parsedCmd, reply) {
  if (typeof parsedCmd.mapId === "string") {
    return {
      mapId: parsedCmd.mapId,
      name: reply.name,
      revision: reply.revision,
      hiddenFromPlayers: Boolean(reply.hiddenFromPlayers),
      coordinateSpace: reply.coordinateSpace,
    };
  }
  return {
    entityId: parsedCmd.entityId,
    imageId: parsedCmd.imageId,
    ...(reply.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
  };
}

export async function reserveAndDispatchExport(
  relay,
  {
    liveWs,
    client,
    sessionUuid,
    parsedCmd,
    mode,
    toolName = "export_entity_image",
    envelope = null,
  },
) {
  const exportId = newExportId(sessionUuid);
  const uploadToken = newSecret();
  const downloadToken = newSecret();
  const [uploadTokenHash, downloadTokenHash] = await Promise.all([
    sha256Bytes(uploadToken),
    sha256Bytes(downloadToken),
  ]);
  const startEpoch = relay.outbound.revocationEpoch;
  const startedAt = Date.now();
  relay.outbound.reservePendingUpload({
    exportId,
    uploadTokenHash,
    downloadTokenHash,
    mode,
    toolName,
    ws: liveWs,
    vaultId: envelope?.vaultId,
    grantId: envelope?.grantId,
    envelope,
  });
  const outcome = await relay.sendOutboundOp(
    liveWs,
    client,
    buildStageBrowserCommand(
      toolName,
      parsedCmd,
      exportId,
      uploadToken,
      mode,
      envelope,
    ),
    { exportId, envelope },
  );
  return { exportId, downloadToken, startEpoch, startedAt, outcome };
}

function missingStagedExportFailure(relay, failJson, mode, context = {}) {
  const socketCount = countLiveSockets(relay);
  const hasSocket = socketCount > 0;
  const reason = hasSocket
    ? OUTBOUND_FAILURE_REASONS.EXPORT_PURGED
    : OUTBOUND_FAILURE_REASONS.NO_SOCKET;
  return failJson(
    503,
    "tab_offline",
    outboundFailureMessage(reason),
    hasSocket,
    mode,
    {
      reason,
      diagnostics: buildOutboundDiagnostics({
        hadSocket: hasSocket,
        socketCount,
        responderMeta: context?.responderMeta ?? null,
        waitedMs:
          context?.startedAt !== undefined
            ? Math.max(0, Date.now() - context.startedAt)
            : (context?.waitedMs ?? 0),
      }),
    },
  );
}

export function finalizeResourceExport(
  relay,
  exportId,
  parsedCmd,
  reply,
  { failJson, logTelemetry, envelope = null, responderMeta = null, startedAt },
) {
  const taken = relay.outbound.takeStagedExport(exportId);
  if (!taken) {
    return missingStagedExportFailure(relay, failJson, "resource", {
      responderMeta,
      startedAt,
    });
  }
  if (taken.byteLength > MAX_RESOURCE_EXPORT_RAW_BYTES) {
    taken.bytes.fill(0);
    const retryTool =
      typeof parsedCmd.mapId === "string"
        ? "export_map_image"
        : "export_entity_image";
    return failJson(
      422,
      "too_large_for_resource",
      `Image exceeds the 48 KiB limit for embedded resource mode. Retry ${retryTool} with mode: "url".`,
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
    ...buildExportTargetFields(parsedCmd, reply),
    sha256: taken.sha256,
    mimeType: taken.mimeType,
    width: reply.width,
    height: reply.height,
    byteLength: taken.byteLength,
    blob,
  });
}

export function finalizeUrlExport(
  relay,
  exportId,
  downloadToken,
  parsedCmd,
  reply,
  { failJson, logTelemetry, envelope = null, responderMeta = null, startedAt },
) {
  const staged = relay.outbound.stagedExports.get(exportId);
  if (!staged) {
    return missingStagedExportFailure(relay, failJson, "url", {
      responderMeta,
      startedAt,
    });
  }
  staged.fileName = sanitiseExportFilename(reply.fileName, staged.mimeType);
  logTelemetry(200, true, staged.byteLength, "url");
  return Response.json({
    status: "ok",
    ...(envelope?.contractVersion === 2 ? { vaultId: envelope.vaultId } : {}),
    exportId,
    ...buildExportTargetFields(parsedCmd, reply),
    sha256: staged.sha256,
    mimeType: staged.mimeType,
    width: reply.width,
    height: reply.height,
    byteLength: staged.byteLength,
    fileName: staged.fileName,
    expiresAt: staged.expiresAt,
    downloadUrl: `${relay.env.ORIGIN}/export/${exportId}?token=${downloadToken}`,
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
    return exportCapacityFailure(failJson, mode, relay);
  }
  const probed = await relay.readyOutboundPage(
    { client, command, envelope },
    failJson,
    mode,
  );
  if (!probed.ok) return probed;
  const liveSession = await relay.live();
  if (!liveSession) return { ok: false, response: empty(410) };
  if (envelope) {
    const response = await checkOutboundEnvelope(
      relay,
      liveSession,
      envelope,
      command.name,
      failJson,
      mode,
    );
    if (response) return { ok: false, response };
  }
  const liveWs = relay.socket("outbound_image");
  if (!liveWs) {
    return {
      ok: false,
      response: failJson(
        503,
        "tab_offline",
        outboundFailureMessage(OUTBOUND_FAILURE_REASONS.NO_SOCKET),
        false,
        mode,
        {
          reason: OUTBOUND_FAILURE_REASONS.NO_SOCKET,
          diagnostics: buildOutboundDiagnostics({
            hadSocket: false,
            socketCount: 0,
            waitedMs: probed.waitedMs ?? 0,
          }),
        },
      ),
    };
  }
  if (!relay.outbound.hasCapacity()) {
    return exportCapacityFailure(failJson, mode, relay);
  }
  return { ...prep, liveWs, responderMeta: getSocketMeta(liveWs) };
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
    startedAt,
    responderMeta = null,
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
        { responderMeta, startedAt },
      ),
    };
  }
  const reply = relay.parseStagedReply(outcome.text);
  if (!reply || reply.status !== "staged") {
    relay.outbound.purgeStagedExport(exportId);
    return {
      ok: false,
      response: reply
        ? relay.finishOutboundOutcome(outcome, logTelemetry, mode, envelope, {
            responderMeta,
            startedAt,
          })
        : (logTelemetry(503, true, 0, mode), empty(503)),
    };
  }
  if (relay.outbound.revocationEpoch !== startEpoch) {
    relay.outbound.purgeStagedExport(exportId);
    const socketCount = countLiveSockets(relay);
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
          diagnostics: buildOutboundDiagnostics({
            hadSocket: socketCount > 0,
            socketCount,
            responderMeta,
            waitedMs:
              startedAt !== undefined ? Math.max(0, Date.now() - startedAt) : 0,
          }),
        },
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

  const { session, liveWs, responderMeta, logTelemetry, failJson } = ready;
  const sessionUuid =
    typeof reqSession === "string" && reqSession
      ? reqSession
      : (session.id ?? crypto.randomUUID());
  const { exportId, downloadToken, startEpoch, startedAt, outcome } =
    await relay.reserveAndDispatchExport({
      liveWs,
      client,
      sessionUuid,
      parsedCmd,
      mode,
      toolName: cmdPayload.name,
      envelope,
    });
  const verified = await relay.verifyStagedExportOutcome({
    exportId,
    startEpoch,
    startedAt,
    responderMeta,
    outcome,
    mode,
    envelope,
    toolName: cmdPayload.name,
    logTelemetry,
    failJson,
  });
  if (!verified.ok) return verified.response;

  return finalizeVerifiedExport(
    relay,
    exportId,
    downloadToken,
    parsedCmd,
    verified.reply,
    mode,
    { failJson, logTelemetry, envelope, responderMeta, startedAt },
  );
}

function exportCapacityFailure(failJson, mode, relay) {
  const socketCount = countLiveSockets(relay);
  return {
    ok: false,
    response: failJson(
      429,
      "transfer_busy",
      "Too many outbound image exports are currently in progress. Wait a moment and try again.",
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

function finalizeVerifiedExport(
  relay,
  exportId,
  downloadToken,
  parsedCmd,
  reply,
  mode,
  opts,
) {
  return mode === "resource"
    ? relay.finalizeResourceExport(exportId, parsedCmd, reply, opts)
    : relay.finalizeUrlExport(exportId, downloadToken, parsedCmd, reply, opts);
}
