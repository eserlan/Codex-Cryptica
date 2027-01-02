import { parseClientMeta } from "./client-meta.js";

export const OUTBOUND_TAB_OFFLINE_MESSAGE =
  "Codex Cryptica was not open in a browser tab with the paired vault, so the vault image could not be read or exported. No bytes were stored. The request waits up to 25 seconds for a live tab. Ask the user to keep Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab; on a phone, switch to it briefly), then call this tool again.";

export const OUTBOUND_CONSENT_REQUIRED_MESSAGE =
  "Images are not included in this connection. Ask the user to choose Disconnect in Settings -> AI in Codex Cryptica and connect again.";

export const OUTBOUND_FAILURE_REASONS = Object.freeze({
  NO_SOCKET: "no_socket",
  PROBE_TIMEOUT: "probe_timeout",
  PROBE_SOCKET_CLOSED: "probe_socket_closed",
  PROBE_SEND_FAILED: "probe_send_failed",
  LEGACY_BACKGROUND_TAB: "legacy_background_tab",
  INVALID_PROBE_ACK: "invalid_probe_ack",
  OPERATION_TIMEOUT: "operation_timeout",
  EXPORT_PURGED: "export_purged",
  WRONG_VAULT_ACTIVE: "wrong_vault_active",
  CONSENT_REQUIRED: "consent_required",
  VAULT_PAUSED: "vault_paused",
  TRANSFER_BUSY: "transfer_busy",
  FOREGROUND_REQUIRED: "foreground_required",
});

const ALLOWLISTED_REASONS = new Set(Object.values(OUTBOUND_FAILURE_REASONS));

const OUTBOUND_REASON_MESSAGES = Object.freeze({
  [OUTBOUND_FAILURE_REASONS.NO_SOCKET]: OUTBOUND_TAB_OFFLINE_MESSAGE,
  [OUTBOUND_FAILURE_REASONS.PROBE_TIMEOUT]:
    "Codex Cryptica's browser tab is connected, but did not respond to the readiness probe within 25 seconds (it may be frozen or suspended). No bytes were stored. Ask the user to reload or briefly switch to the Codex Cryptica tab, then call this tool again.",
  [OUTBOUND_FAILURE_REASONS.PROBE_SOCKET_CLOSED]:
    "The Codex Cryptica browser tab connection closed while checking or transferring the image. No bytes were stored. Ask the user to keep the paired vault open in a browser tab and retry.",
  [OUTBOUND_FAILURE_REASONS.PROBE_SEND_FAILED]:
    "The relay could not send the image request to the Codex Cryptica browser tab. No bytes were stored. Ask the user to keep the paired vault open in a browser tab and retry.",
  [OUTBOUND_FAILURE_REASONS.LEGACY_BACKGROUND_TAB]:
    "Codex Cryptica is open in a background tab running an older cached version that cannot serve images while hidden. No bytes were stored. Ask the user to reload every open Codex Cryptica tab (or switch to it briefly), then call this tool again.",
  [OUTBOUND_FAILURE_REASONS.INVALID_PROBE_ACK]:
    "Codex Cryptica returned an unreadable image readiness reply. No bytes were stored. Ask the user to reload the open Codex Cryptica tab, then call this tool again.",
  [OUTBOUND_FAILURE_REASONS.OPERATION_TIMEOUT]:
    "Codex Cryptica did not finish reading, encoding, or uploading the image within 15 seconds. No bytes were stored. Ask the user to retry once; if it repeats, the image may be large or the browser tab may be throttled.",
  [OUTBOUND_FAILURE_REASONS.EXPORT_PURGED]:
    "The staged outbound image export was cleared before finalization (due to revocation, disconnect, or expiry). No bytes remain stored. Call export_entity_image again.",
  [OUTBOUND_FAILURE_REASONS.WRONG_VAULT_ACTIVE]:
    "Codex Cryptica is open on a different vault than the one authorized for this request. No bytes were stored. Ask the user to open or switch to the paired vault in Codex Cryptica, then call this tool again.",
  [OUTBOUND_FAILURE_REASONS.CONSENT_REQUIRED]:
    OUTBOUND_CONSENT_REQUIRED_MESSAGE,
  [OUTBOUND_FAILURE_REASONS.TRANSFER_BUSY]:
    "Too many requests are waiting for Codex Cryptica. Wait a moment and try again.",
  [OUTBOUND_FAILURE_REASONS.FOREGROUND_REQUIRED]:
    "Image transfer, preview, export, and image mutation operations require Codex Cryptica to be open in a browser tab with that vault active.",
});

export function isAllowlistedOutboundReason(reason) {
  return typeof reason === "string" && ALLOWLISTED_REASONS.has(reason);
}

export function outboundFailureMessage(reason) {
  return OUTBOUND_REASON_MESSAGES[reason] ?? OUTBOUND_TAB_OFFLINE_MESSAGE;
}

export function countLiveSockets(relay) {
  if (typeof relay?.ctx?.getWebSockets === "function") {
    return relay.ctx.getWebSockets().filter((ws) => ws.readyState === 1).length;
  }
  return relay?.socket?.("outbound_image") ? 1 : 0;
}

function parseProbeJson(message) {
  if (typeof message?.text !== "string") return null;
  try {
    const parsed = JSON.parse(message.text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function extractTabVisible(parsed) {
  if (typeof parsed.tabVisible === "boolean") return parsed.tabVisible;
  if (typeof parsed.visible === "boolean") return parsed.visible;
  return undefined;
}

function classifyParsedProbeAck(parsed, visibilityField) {
  // Consent-first: an open tab would not help without outbound consent.
  if (parsed.outboundImageConsented === false) {
    return {
      ok: false,
      status: 403,
      errorCode: "consent_required",
      reason: OUTBOUND_FAILURE_REASONS.CONSENT_REQUIRED,
      ...visibilityField,
    };
  }
  if (
    parsed.wrongVaultActive === true ||
    parsed.reason === OUTBOUND_FAILURE_REASONS.WRONG_VAULT_ACTIVE
  ) {
    return {
      ok: false,
      status: 503,
      errorCode: "tab_offline",
      reason: OUTBOUND_FAILURE_REASONS.WRONG_VAULT_ACTIVE,
      ...visibilityField,
    };
  }
  if (parsed.tabLive !== true && parsed.visible !== true) {
    const isLegacyHidden =
      parsed.visible === false && typeof parsed.tabLive !== "boolean";
    return {
      ok: false,
      status: 503,
      errorCode: "tab_offline",
      reason: isLegacyHidden
        ? OUTBOUND_FAILURE_REASONS.LEGACY_BACKGROUND_TAB
        : OUTBOUND_FAILURE_REASONS.INVALID_PROBE_ACK,
      ...visibilityField,
    };
  }
  if (parsed.outboundImageConsented !== true) {
    return {
      ok: false,
      status: 403,
      errorCode: "consent_required",
      reason: OUTBOUND_FAILURE_REASONS.CONSENT_REQUIRED,
      ...visibilityField,
    };
  }
  return { ok: true, status: 200, ...visibilityField };
}

/**
 * Parses the browser's `awake` `outbound_image` probe response and classifies
 * failures into allowlisted, privacy-safe diagnostic reasons while preserving
 * consent-first ordering and legacy `{ visible: true }` compatibility.
 */
export function parseOutboundProbeAckWithReason(message) {
  const parsed = parseProbeJson(message);
  if (!parsed) {
    return {
      ok: false,
      status: 503,
      errorCode: "tab_offline",
      reason: OUTBOUND_FAILURE_REASONS.INVALID_PROBE_ACK,
    };
  }
  const tabVisible = extractTabVisible(parsed);
  const visibilityField = tabVisible !== undefined ? { tabVisible } : {};
  return classifyParsedProbeAck(parsed, visibilityField);
}

export function buildOutboundDiagnostics({
  hadSocket = false,
  socketCount,
  tabVisible,
  responderMeta = null,
  responderProtocolVersion,
  responderClientVersion,
  waitedMs = 0,
} = {}) {
  const safeHadSocket = Boolean(hadSocket);
  const safeSocketCount =
    Number.isInteger(socketCount) && socketCount >= 0
      ? socketCount
      : safeHadSocket
        ? 1
        : 0;
  const safeWaitedMs =
    typeof waitedMs === "number" && Number.isFinite(waitedMs) && waitedMs >= 0
      ? Math.round(waitedMs)
      : 0;
  const meta =
    responderMeta !== null && responderMeta !== undefined
      ? parseClientMeta(responderMeta)
      : responderProtocolVersion !== undefined ||
          responderClientVersion !== undefined
        ? parseClientMeta({
            protocolVersion: responderProtocolVersion,
            clientVersion: responderClientVersion,
          })
        : null;

  const diagnostics = {
    hadSocket: safeHadSocket,
    socketCount: safeSocketCount,
    ...(typeof tabVisible === "boolean" ? { tabVisible } : {}),
    ...(meta
      ? {
          responderProtocolVersion: meta.protocolVersion,
          ...(meta.clientVersion
            ? { responderClientVersion: meta.clientVersion }
            : {}),
        }
      : {}),
    waitedMs: safeWaitedMs,
  };
  return diagnostics;
}

export function sanitizeOutboundDiagnostics(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  return buildOutboundDiagnostics(raw);
}

/**
 * Purges outbound export state owned by `ws`. When another live socket remains
 * connected (for example, after tab replacement), preserves the newer socket's
 * active exports and leaves `revocationEpoch` unchanged.
 */
export function purgeOutboundForSocket(store, ws, hasOtherSocket) {
  if (!hasOtherSocket) {
    store.purgeAll();
    return;
  }
  for (const [exportId, entry] of [...store.pendingExportUploads.entries()]) {
    if ((entry.ownerWs ?? entry.ws) === ws) {
      store.purgePendingUpload(exportId);
    }
  }
  for (const entry of store.inFlightUploads.values()) {
    if (entry.ownerWs === ws) {
      entry.invalidated = true;
      entry.cancel?.();
      entry.bytes?.fill(0);
      entry.bytes = null;
    }
  }
  for (const [exportId, entry] of [...store.stagedExports.entries()]) {
    if (entry.ownerWs === ws) {
      store.purgeStagedExport(exportId);
    }
  }
}
