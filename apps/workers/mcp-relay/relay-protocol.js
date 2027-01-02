import { byteLengthBucket } from "./outbound-export.js";
import { sha256Bytes } from "./outbound-export.js";
import {
  isAllowlistedOutboundReason,
  sanitizeOutboundDiagnostics,
} from "./outbound-diagnostics.js";
import { revalidateEnvelope } from "./scope.js";

// Until a client pairs. Nothing is shared yet.
export const UNPAIRED_MS = 4 * 60 * 60 * 1000;
/** A pairing ends after this long without a request from its client. */
export const IDLE_MS = 30 * 24 * 60 * 60 * 1000;
// Moves the end at most this often, so that a busy hour costs one write.
export const RENEW_STEP_MS = 60 * 60 * 1000;
// Keep above MAX_REPLY_CHARS in packages/chat-bridge-engine.
export const MAX_MESSAGE_CHARS = 65_536;
export const CODE_MS = 10 * 60 * 1000;
// Long enough for the user to switch to a tab that the phone has frozen.
export const HOLD_MS = 25_000;
// Short awake probe before fetching OpenAI signed URLs into DO RAM.
export const PROBE_MS = 2_000;
// How often a waiting picture request asks whether the app is in front yet.
export const FRONT_CHECK_MS = 500;
// Maximum time to wait for the paired tab to pull and validate staged bytes.
export const PULL_HOLD_MS = 15_000;
// Hard safety ceiling for any orphaned in-memory staged buffer.
export const STAGED_TRANSFER_TTL_MS = 120_000;
export const MAX_STAGED_TRANSFERS_PER_SESSION = 2;
export const MAX_STAGED_TRANSFER_BYTES_PER_SESSION = 15 * 1024 * 1024;
export const DIRECT_TRANSFER_ID_RE = /^tr_[0-9a-f]{32}$/;
export const DIRECT_TRANSFER_TOKEN_RE = /^[0-9a-f]{64}$/;
// An awake page answers well within this. After it, the phone is woken.
export const GRACE_MS = 1500;
// ChatGPT may ask for a whole batch at once. A page answers them in order.
export const MAX_WAITING = 40;
export const READS = new Set([
  "get_entity",
  "list_relationships",
  "get_entity_field",
  "search_entities",
  "list_labels",
  "list_entity_images",
  "list_entity_maps",
  "audit_vault",
  "analyze_graph",
  "get_subgraph",
  "get_image_transfer_status",
]);
// Binary image commits require live tab memory (`InMemoryTransferSessionStore`)
// and must never be queued into the service worker's `changes` store.
const FOREGROUND_WRITES = new Set([
  "patch_entity_field",
  "add_entity_image",
  "update_entity_image",
  "detach_entity_image",
  "set_entity_map_image",
]);
// Outbound image probes/exports are read-scoped (`vault:read` allowed) and
// strictly foreground-only (never queued to background service-worker `/take` or `/answer`).
const FOREGROUND_READS = new Set([
  "get_entity_image_preview",
  "get_map_preview",
  "export_map_image",
  "export_entity_image",
]);

export function partitionTakeItems(items, wantsChanges) {
  const reads = [];
  const workerWrites = [];
  const pageWrites = [];
  const pictures = [];
  for (const item of items) {
    if (FOREGROUND_READS.has(item.command.name)) pictures.push(item);
    else if (READS.has(item.command.name)) reads.push(item);
    else if (wantsChanges && !FOREGROUND_WRITES.has(item.command.name))
      workerWrites.push(item);
    else pageWrites.push(item);
  }
  return { reads, workerWrites, pageWrites, pictures };
}
// No tab knows this name, so an awake one refuses it and changes nothing.
export const PROBE = { name: "awake", value: "" };
// Direct image transfers require an affirmative live-tab + consent probe reply.
// Accept `tabLive === true` (new app, including live background tabs) or legacy
// `visible === true` (old app in foreground; old app in background sends neither).
export const DIRECT_IMAGE_PROBE = { name: "awake", value: "direct_image" };
export const TAB_OFFLINE_MESSAGE =
  "Codex Cryptica is not open in a browser tab with the paired vault, so the image could not be transferred directly. No bytes were stored. Ask the user to keep Codex Cryptica open in a browser tab with the paired vault (it may be behind another tab) and retry, or call request_image_transfer without file for a manual handoff.";
export const CONSENT_REQUIRED_MESSAGE =
  "Images are not included in this connection. Ask the user to choose Disconnect in Settings -> AI in Codex Cryptica and connect again, or call request_image_transfer without file for a browser-local handoff.";

export function parseDirectProbeAck(message) {
  if (typeof message?.text !== "string") {
    return { ok: false, status: 503, errorCode: "tab_offline" };
  }
  try {
    const parsed = JSON.parse(message.text);
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, status: 503, errorCode: "tab_offline" };
    }
    if (parsed.tabLive !== true && parsed.visible !== true) {
      return { ok: false, status: 503, errorCode: "tab_offline" };
    }
    if (parsed.directTransferConsented !== true) {
      return { ok: false, status: 403, errorCode: "consent_required" };
    }
    return { ok: true, status: 200 };
  } catch {
    return { ok: false, status: 503, errorCode: "tab_offline" };
  }
}
export const CREDENTIAL =
  /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([0-9a-f]{64})$/;

export const newTransferId = () =>
  "tr_" +
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
export async function hash(value) {
  return [...(await sha256Bytes(value))].join();
}

export const empty = (status) => new Response(null, { status });

/** A client credential must belong to the live pairing. */
export function clientRefusal(session, client) {
  if (!session) return 410;
  return !session.client || session.client.id !== client ? 403 : null;
}

function permitsCommand(client, name) {
  return client.canWrite || READS.has(name) || FOREGROUND_READS.has(name);
}

/** Why this client may not run this command now, as a status, or null. */
export function refusal(
  session,
  { client, command, vaultId, envelope },
  grants = null,
) {
  const clientStatus = clientRefusal(session, client);
  if (clientStatus) return clientStatus;
  if (!permitsCommand(session.client, command.name)) return 403;
  const targetVaultId = envelope?.vaultId ?? vaultId;
  if (grants && !grants.allowsSync(command, targetVaultId)) {
    return 403;
  }
  if (envelope) {
    const check = revalidateEnvelope({
      envelope,
      session,
      grantsState: grants?.cached,
      toolName: command.name,
    });
    if (!check.ok) return check.status;
  }
  return null;
}

export function abortedDirectResponse(signal, failJson, hasSocket) {
  if (!signal?.aborted) return null;
  if (signal.reason === "gone") {
    return { ok: false, status: 410, hadPage: hasSocket };
  }
  if (signal.reason === "consent_revoked") {
    return {
      ok: false,
      response: failJson(
        403,
        "consent_required",
        CONSENT_REQUIRED_MESSAGE,
        hasSocket,
      ),
    };
  }
  return {
    ok: false,
    response: failJson(503, "tab_offline", TAB_OFFLINE_MESSAGE, false),
  };
}

export function createTransferTelemetry(kind, envelope, failureFields = {}) {
  const askedAt = Date.now();
  const requestId = crypto.randomUUID();
  const logTelemetry = (status, hadPage, byteLength = 0, mode, reason) => {
    const safeReason = isAllowlistedOutboundReason(reason) ? reason : undefined;
    console.log({
      request: requestId,
      kind,
      status,
      ms: Date.now() - askedAt,
      hadPage,
      byteLengthBucket: byteLengthBucket(byteLength),
      ...(mode ? { mode } : {}),
      ...(safeReason ? { reason: safeReason } : {}),
    });
  };
  const failJson = (
    status,
    errorCode,
    message,
    hadPage,
    mode,
    extra = undefined,
  ) => {
    const safeReason = isAllowlistedOutboundReason(extra?.reason)
      ? extra.reason
      : undefined;
    const safeDiagnostics = sanitizeOutboundDiagnostics(extra?.diagnostics);
    logTelemetry(status, hadPage, 0, mode, safeReason);
    return Response.json(
      {
        status: "unavailable",
        ...failureFields,
        errorCode,
        ...(safeReason ? { reason: safeReason } : {}),
        ...(envelope?.contractVersion === 2
          ? { vaultId: envelope.vaultId }
          : {}),
        message,
        ...(safeDiagnostics ? { diagnostics: safeDiagnostics } : {}),
      },
      { status },
    );
  };

  return { logTelemetry, failJson };
}
