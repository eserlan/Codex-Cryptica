// fallow-ignore-file unused-class-member -- Public OutboundExportStore methods are used via relay.outbound in sibling modules.
import {
  isKnownUnsupportedFormat,
  sanitiseFileName,
  sniffImageMagicBytes,
} from "./image-fetch.js";
import {
  OUTBOUND_CONSENT_REQUIRED_MESSAGE,
  OUTBOUND_TAB_OFFLINE_MESSAGE,
  parseOutboundProbeAckWithReason,
  purgeOutboundForSocket,
} from "./outbound-diagnostics.js";

const MAX_OUTBOUND_EXPORT_RAW_BYTES = 10 * 1024 * 1024;
export const MAX_RESOURCE_EXPORT_RAW_BYTES = 48 * 1024;
const MAX_STAGED_EXPORTS_PER_SESSION = 2;
const MAX_STAGED_EXPORT_BYTES_PER_SESSION = 15 * 1024 * 1024;
const STAGED_EXPORT_TTL_MS = 120_000;
const MAX_EXPORT_FAILED_ATTEMPTS = 3;
export const EXPORT_UPLOAD_HOLD_MS = 15_000;

const RELAY_EXPORT_ID_RE = /^ex_([0-9a-f]{32})_([0-9a-f]{32})$/;
const RELAY_EXPORT_TOKEN_RE = /^[0-9a-f]{64}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

export const OUTBOUND_IMAGE_PROBE = { name: "awake", value: "outbound_image" };

export { OUTBOUND_CONSENT_REQUIRED_MESSAGE };

const MIME_TO_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export const newSecret = () =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

export async function sha256Bytes(value) {
  const bytes =
    value instanceof Uint8Array ? value : new TextEncoder().encode(value);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

async function sha256Hex(bytes) {
  const digest = await sha256Bytes(bytes);
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function hashesMatch(expected, offered) {
  if (expected.byteLength !== offered.byteLength) return false;
  if (typeof crypto.subtle?.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(expected, offered);
  }
  let diff = 0;
  for (let i = 0; i < expected.byteLength; i++) {
    diff |= expected[i] ^ offered[i];
  }
  return diff === 0;
}

export function byteLengthBucket(byteLength) {
  if (!byteLength) return "0";
  if (byteLength <= 32 * 1024) return "<=32KiB";
  if (byteLength <= 256 * 1024) return "<=256KiB";
  if (byteLength <= 1024 * 1024) return "<=1MiB";
  if (byteLength <= 5 * 1024 * 1024) return "<=5MiB";
  return "<=10MiB";
}

export function bytesToBase64(bytes) {
  const CHUNK_SIZE = 0x2000;
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE));
  }
  return btoa(binary);
}

/** Builds a stateless DO-routable `exportId = ex_<32-hex-session>_<32-hex-rand>`. */
export function newExportId(sessionUuid) {
  const cleanSession =
    typeof sessionUuid === "string"
      ? sessionUuid.replace(/-/g, "").toLowerCase()
      : "";
  if (!/^[0-9a-f]{32}$/.test(cleanSession)) {
    throw new Error("Invalid session UUID for exportId");
  }
  const random = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `ex_${cleanSession}_${random}`;
}

/** Extracts the session UUID embedded in a valid `exportId`, or returns null. */
export function parseExportSession(exportId) {
  if (typeof exportId !== "string") return null;
  const match = RELAY_EXPORT_ID_RE.exec(exportId);
  if (!match) return null;
  const hex = match[1];
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Parses the browser's `awake` `outbound_image` probe response. */
export function parseOutboundProbeAck(message) {
  return parseOutboundProbeAckWithReason(message);
}

/** Sanitizes a filename to safe ASCII suitable for `Content-Disposition: attachment`. */
export function sanitiseExportFilename(name, mimeType) {
  const ext = MIME_TO_EXT[mimeType] ?? "bin";
  const cleaned = sanitiseFileName(name)
    ?.replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/-+\./g, ".")
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
  const base = cleaned ? cleaned.slice(0, 80) : `entity-image.${ext}`;
  const lower = base.toLowerCase();
  const hasKnownExt =
    lower.endsWith(".png") ||
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".webp");
  return hasKnownExt ? base : `${base}.${ext}`;
}

const TOO_LARGE_RESULT = {
  ok: false,
  status: 422,
  errorCode: "too_large",
  message: "Image exceeds the 10 MiB export limit.",
};

const ABORTED_UPLOAD_RESULT = {
  ok: false,
  status: 503,
  errorCode: "tab_offline",
  message: OUTBOUND_TAB_OFFLINE_MESSAGE,
};

function zeroChunks(chunks) {
  for (const chunk of chunks) chunk.fill(0);
  chunks.length = 0;
}

function clearInFlightHandle(inFlightEntry) {
  if (!inFlightEntry) return;
  inFlightEntry.cancel = null;
  inFlightEntry.bytes = null;
}

function attachInFlightBytes(inFlightEntry, bytes) {
  if (!inFlightEntry) return;
  inFlightEntry.bytes = bytes;
  inFlightEntry.cancel = () => {
    inFlightEntry.bytes?.fill(0);
    inFlightEntry.bytes = null;
  };
}

function isDeclaredOversize(request) {
  const declaredLength = request.headers.get("Content-Length");
  if (!declaredLength) return false;
  const parsedLength = Number(declaredLength);
  return (
    Number.isFinite(parsedLength) &&
    parsedLength > MAX_OUTBOUND_EXPORT_RAW_BYTES
  );
}

async function readChunksLoop(reader, chunks, inFlightEntry, cancelNow) {
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (inFlightEntry?.invalidated) {
      if (value instanceof Uint8Array) value.fill(0);
      await cancelNow();
      return { ok: false, result: ABORTED_UPLOAD_RESULT };
    }
    if (done) return { ok: true, total };
    if (!value || value.byteLength === 0) continue;
    total += value.byteLength;
    if (total > MAX_OUTBOUND_EXPORT_RAW_BYTES) {
      value.fill(0);
      await cancelNow();
      return { ok: false, result: TOO_LARGE_RESULT };
    }
    chunks.push(value);
  }
}

async function collectReaderChunks(reader, inFlightEntry = null) {
  const chunks = [];
  let assembled = null;
  let handedOff = false;
  let cancelPromise = null;
  const cancelNow = () => {
    zeroChunks(chunks);
    assembled?.fill(0);
    if (!cancelPromise) {
      try {
        cancelPromise = Promise.resolve(
          reader.cancel("owner_socket_closed"),
        ).catch(() => {});
      } catch {
        cancelPromise = Promise.resolve();
      }
    }
    return cancelPromise;
  };
  if (inFlightEntry) {
    inFlightEntry.cancel = () => {
      void cancelNow();
    };
  }
  try {
    if (inFlightEntry?.invalidated) {
      await cancelNow();
      return ABORTED_UPLOAD_RESULT;
    }
    let loopRes;
    try {
      loopRes = await readChunksLoop(reader, chunks, inFlightEntry, cancelNow);
    } catch {
      await cancelNow();
      return inFlightEntry?.invalidated
        ? ABORTED_UPLOAD_RESULT
        : {
            ok: false,
            status: 400,
            errorCode: "unavailable",
            message: "Failed to read outbound image upload stream.",
          };
    }
    if (!loopRes.ok) return loopRes.result;
    if (inFlightEntry?.invalidated) {
      await cancelNow();
      return ABORTED_UPLOAD_RESULT;
    }
    const bytes = new Uint8Array(loopRes.total);
    assembled = bytes;
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    zeroChunks(chunks);
    if (inFlightEntry?.invalidated) {
      bytes.fill(0);
      await cancelNow();
      return ABORTED_UPLOAD_RESULT;
    }
    // Keep a synchronous wipe handle registered for the assembled buffer across
    // subsequent awaits (sha256Hex, revalidateScope, liveSession) until cleanup or staging.
    attachInFlightBytes(inFlightEntry, bytes);
    handedOff = true;
    return { ok: true, bytes };
  } finally {
    zeroChunks(chunks);
    if (!handedOff) {
      assembled?.fill(0);
      assembled = null;
    }
    if (cancelPromise) await cancelPromise;
    if (!handedOff) clearInFlightHandle(inFlightEntry);
  }
}

async function readUploadStream(request, inFlightEntry = null) {
  if (inFlightEntry?.invalidated) {
    await request.body?.cancel?.("owner_socket_closed").catch(() => {});
    return ABORTED_UPLOAD_RESULT;
  }
  if (isDeclaredOversize(request)) {
    await request.body?.cancel?.().catch(() => {});
    return TOO_LARGE_RESULT;
  }
  if (!request.body) {
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (inFlightEntry?.invalidated) {
      bytes.fill(0);
      return ABORTED_UPLOAD_RESULT;
    }
    if (bytes.byteLength > MAX_OUTBOUND_EXPORT_RAW_BYTES) {
      bytes.fill(0);
      return TOO_LARGE_RESULT;
    }
    attachInFlightBytes(inFlightEntry, bytes);
    return { ok: true, bytes };
  }
  return collectReaderChunks(request.body.getReader(), inFlightEntry);
}

/** Validates uploaded export bytes (`<= 10 MiB`, PNG/JPEG/WebP magic bytes, SHA-256). */
async function readBoundedExportUpload(
  request,
  expectedSha256,
  inFlightEntry = null,
) {
  if (inFlightEntry?.invalidated) {
    await request.body?.cancel?.("owner_socket_closed").catch(() => {});
    return ABORTED_UPLOAD_RESULT;
  }
  if (
    typeof expectedSha256 !== "string" ||
    !SHA256_HEX_RE.test(expectedSha256)
  ) {
    await request.body?.cancel?.().catch(() => {});
    return {
      ok: false,
      status: 422,
      errorCode: "invalid_magic_bytes",
      message: "Missing or invalid X-Export-Sha256 header.",
    };
  }
  const streamRes = await readUploadStream(request, inFlightEntry);
  if (!streamRes.ok) return streamRes;
  const { bytes } = streamRes;
  let ok = false;
  try {
    if (inFlightEntry?.invalidated) {
      return ABORTED_UPLOAD_RESULT;
    }
    if (bytes.byteLength === 0) {
      return {
        ok: false,
        status: 422,
        errorCode: "invalid_magic_bytes",
        message: "Uploaded image is empty.",
      };
    }
    const mimeType = sniffImageMagicBytes(bytes);
    if (!mimeType) {
      return isKnownUnsupportedFormat(bytes)
        ? {
            ok: false,
            status: 422,
            errorCode: "unsupported_mime",
            message: "Only PNG, JPEG, and WebP images are supported.",
          }
        : {
            ok: false,
            status: 422,
            errorCode: "invalid_magic_bytes",
            message:
              "Uploaded bytes do not match a valid PNG, JPEG, or WebP image.",
          };
    }
    const actualSha256 = await sha256Hex(bytes);
    if (inFlightEntry?.invalidated) {
      return ABORTED_UPLOAD_RESULT;
    }
    if (actualSha256 !== expectedSha256.toLowerCase()) {
      return {
        ok: false,
        status: 422,
        errorCode: "invalid_magic_bytes",
        message: "Uploaded image SHA-256 did not match X-Export-Sha256.",
      };
    }
    ok = true;
    return { ok: true, bytes, mimeType, sha256: actualSha256 };
  } finally {
    if (!ok) {
      bytes.fill(0);
      clearInFlightHandle(inFlightEntry);
    }
  }
}

function failJson(status, errorCode, message) {
  return Response.json(
    { status: "unavailable", errorCode, message },
    { status },
  );
}

/**
 * Ephemeral in-memory manager for outbound image previews & file exports.
 * Zero DO storage, KV, or R2 writes; every byte buffer is wiped synchronously
 * on first consumption, expiry, revocation, disconnect, or alarm.
 */
export class OutboundExportStore {
  pendingExportUploads = new Map();
  stagedExports = new Map();
  inFlightUploads = new Map();
  stagedExportBytes = 0;
  revocationEpoch = 0;

  hasCapacity(extraBytes = 0) {
    const activeCount =
      this.pendingExportUploads.size +
      this.stagedExports.size +
      this.inFlightUploads.size;
    return (
      activeCount < MAX_STAGED_EXPORTS_PER_SESSION &&
      this.stagedExportBytes + extraBytes <= MAX_STAGED_EXPORT_BYTES_PER_SESSION
    );
  }

  purgePendingUpload(exportId) {
    const pending = this.pendingExportUploads.get(exportId);
    if (!pending) return false;
    pending.aborted = true;
    clearTimeout(pending.timer);
    this.pendingExportUploads.delete(exportId);
    return true;
  }

  purgeStagedExport(exportId) {
    const entry = this.stagedExports.get(exportId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.stagedExports.delete(exportId);
    this.stagedExportBytes = Math.max(
      0,
      this.stagedExportBytes - entry.byteLength,
    );
    entry.bytes?.fill(0);
    entry.bytes = null;
    return true;
  }

  takeStagedExport(exportId) {
    const entry = this.stagedExports.get(exportId);
    if (!entry) return null;
    clearTimeout(entry.timer);
    this.stagedExports.delete(exportId);
    this.stagedExportBytes = Math.max(
      0,
      this.stagedExportBytes - entry.byteLength,
    );
    const bytes = entry.bytes;
    entry.bytes = null;
    if (!bytes) return null;
    return {
      bytes,
      byteLength: entry.byteLength,
      mimeType: entry.mimeType,
      sha256: entry.sha256,
      fileName: entry.fileName,
    };
  }

  purgeAll() {
    this.revocationEpoch++;
    for (const exportId of [...this.pendingExportUploads.keys()]) {
      this.purgePendingUpload(exportId);
    }
    for (const entry of this.inFlightUploads.values()) {
      entry.invalidated = true;
      entry.cancel?.();
      entry.bytes?.fill(0);
      entry.bytes = null;
    }
    for (const exportId of [...this.stagedExports.keys()]) {
      this.purgeStagedExport(exportId);
    }
  }

  purgeForSocket(ws, hasOtherSocket) {
    purgeOutboundForSocket(this, ws, hasOtherSocket);
  }

  reservePendingUpload({
    exportId,
    uploadTokenHash,
    downloadTokenHash,
    mode,
    toolName = "export_entity_image",
    ws,
    vaultId,
    grantId,
    envelope,
  }) {
    const timer = setTimeout(
      () => this.purgePendingUpload(exportId),
      EXPORT_UPLOAD_HOLD_MS,
    );
    this.pendingExportUploads.set(exportId, {
      uploadTokenHash,
      downloadTokenHash,
      mode,
      toolName,
      ws,
      ownerWs: ws,
      ...(vaultId ? { vaultId } : {}),
      ...(grantId ? { grantId } : {}),
      ...(envelope ? { envelope } : {}),
      expiresAt: Date.now() + EXPORT_UPLOAD_HOLD_MS,
      timer,
      aborted: false,
    });
  }

  async authorizeUpload(request, exportId, liveSession) {
    const reject = async (response) => {
      await request.body?.cancel?.().catch(() => {});
      return { ok: false, response };
    };
    if (!RELAY_EXPORT_ID_RE.test(exportId)) {
      return reject(failJson(404, "not_found", "Invalid export ID."));
    }
    const session = await liveSession();
    if (!session) {
      this.purgeAll();
      return reject(new Response(null, { status: 410 }));
    }
    const secret = request.headers.get("X-Browser-Secret") ?? "";
    const expectedSecret = Uint8Array.from(
      session.browser.split(",").map(Number),
    );
    if (!secret || !hashesMatch(expectedSecret, await sha256Bytes(secret))) {
      return reject(new Response(null, { status: 403 }));
    }
    const pending = this.pendingExportUploads.get(exportId);
    if (!pending || Date.now() >= pending.expiresAt || pending.aborted) {
      this.purgePendingUpload(exportId);
      return reject(new Response(null, { status: 404 }));
    }
    const uploadToken =
      request.headers.get("X-Relay-Export-Upload-Token") ?? "";
    const tokenOk =
      RELAY_EXPORT_TOKEN_RE.test(uploadToken) &&
      hashesMatch(pending.uploadTokenHash, await sha256Bytes(uploadToken));
    if (!tokenOk) {
      this.purgePendingUpload(exportId);
      return reject(new Response(null, { status: 403 }));
    }
    if (
      this.pendingExportUploads.get(exportId) !== pending ||
      pending.aborted
    ) {
      return reject(new Response(null, { status: 404 }));
    }
    // Consume upload reservation synchronously so uploadToken is strictly single-use,
    // and track owner-scoped in-flight state before reading the request body.
    const inFlightEntry = {
      ownerWs: pending.ownerWs ?? null,
      invalidated: false,
      cancel: null,
      bytes: null,
    };
    this.inFlightUploads.set(exportId, inFlightEntry);
    this.purgePendingUpload(exportId);
    return { ok: true, pending, inFlightEntry };
  }

  isInFlightStale(exportId, inFlightEntry) {
    if (!inFlightEntry) return false;
    return (
      inFlightEntry.invalidated ||
      this.inFlightUploads.get(exportId) !== inFlightEntry
    );
  }

  staleUploadResponse(exportId, startEpoch, inFlightEntry) {
    if (this.revocationEpoch !== startEpoch) {
      return failJson(
        403,
        "consent_required",
        OUTBOUND_CONSENT_REQUIRED_MESSAGE,
      );
    }
    if (this.isInFlightStale(exportId, inFlightEntry)) {
      return failJson(503, "tab_offline", OUTBOUND_TAB_OFFLINE_MESSAGE);
    }
    return null;
  }

  rejectStageAttempt(
    exportId,
    pending,
    read,
    startEpoch,
    { isLive, hasSocket, inFlightEntry },
  ) {
    if (!isLive) {
      this.purgeAll();
      return new Response(null, { status: 410 });
    }
    const stale = this.staleUploadResponse(exportId, startEpoch, inFlightEntry);
    if (stale) return stale;
    if (!hasSocket()) {
      return failJson(503, "tab_offline", OUTBOUND_TAB_OFFLINE_MESSAGE);
    }
    if (
      pending.mode === "resource" &&
      read.bytes.byteLength > MAX_RESOURCE_EXPORT_RAW_BYTES
    ) {
      const retryTool = pending.toolName ?? "export_entity_image";
      return failJson(
        422,
        "too_large_for_resource",
        `Image exceeds the 48 KiB limit for embedded resource mode. Retry ${retryTool} with mode: "url".`,
      );
    }
    const overSlots = this.stagedExports.size >= MAX_STAGED_EXPORTS_PER_SESSION;
    const overBytes =
      this.stagedExportBytes + read.bytes.byteLength >
      MAX_STAGED_EXPORT_BYTES_PER_SESSION;
    if (overSlots || overBytes) {
      return failJson(
        429,
        "transfer_busy",
        "Too many outbound image exports are currently staged. Wait a moment and try again.",
      );
    }
    return null;
  }

  async checkUploadScope(
    revalidateScope,
    envelope,
    toolName,
    exportId,
    startEpoch,
    inFlightEntry,
  ) {
    if (!envelope || !revalidateScope) return null;
    const check = await revalidateScope(
      envelope,
      toolName ?? "export_entity_image",
    );
    if (!check.ok) {
      return failJson(
        check.status ?? 403,
        check.errorCode ?? "grant_revoked",
        "Export upload rejected because the vault grant is no longer active.",
      );
    }
    return this.staleUploadResponse(exportId, startEpoch, inFlightEntry);
  }

  async stageValidatedUpload(
    exportId,
    pending,
    read,
    startEpoch,
    { liveSession, hasSocket, inFlightEntry = null },
  ) {
    let staged = false;
    try {
      if (inFlightEntry) inFlightEntry.bytes ??= read.bytes;
      if (
        this.revocationEpoch === startEpoch &&
        this.isInFlightStale(exportId, inFlightEntry)
      ) {
        return failJson(503, "tab_offline", OUTBOUND_TAB_OFFLINE_MESSAGE);
      }
      const isLive = Boolean(await liveSession());
      const rejected = this.rejectStageAttempt(
        exportId,
        pending,
        read,
        startEpoch,
        { isLive, hasSocket, inFlightEntry },
      );
      if (rejected) return rejected;
      const expiresAt = Date.now() + STAGED_EXPORT_TTL_MS;
      const timer = setTimeout(
        () => this.purgeStagedExport(exportId),
        STAGED_EXPORT_TTL_MS,
      );
      this.stagedExports.set(exportId, {
        bytes: read.bytes,
        byteLength: read.bytes.byteLength,
        mimeType: read.mimeType,
        sha256: read.sha256,
        downloadTokenHash: pending.downloadTokenHash,
        toolName: pending.toolName,
        ownerWs: pending.ownerWs ?? null,
        ...(pending.vaultId ? { vaultId: pending.vaultId } : {}),
        ...(pending.grantId ? { grantId: pending.grantId } : {}),
        ...(pending.envelope ? { envelope: pending.envelope } : {}),
        fileName: undefined,
        expiresAt,
        failedAttempts: 0,
        timer,
      });
      this.stagedExportBytes += read.bytes.byteLength;
      staged = true;
      return new Response(null, { status: 204 });
    } finally {
      if (!staged) read.bytes.fill(0);
      clearInFlightHandle(inFlightEntry);
    }
  }

  async handleUpload(
    request,
    exportId,
    { liveSession, hasSocket, revalidateScope },
  ) {
    const auth = await this.authorizeUpload(request, exportId, liveSession);
    if (!auth.ok) return auth.response;

    const startEpoch = this.revocationEpoch;
    let activeBytes = null;
    let staged = false;
    try {
      const preReadErr = await this.checkUploadScope(
        revalidateScope,
        auth.pending.envelope,
        auth.pending.toolName,
        exportId,
        startEpoch,
        auth.inFlightEntry,
      );
      if (preReadErr) {
        await request.body?.cancel?.().catch(() => {});
        return preReadErr;
      }

      const read = await readBoundedExportUpload(
        request,
        request.headers.get("X-Export-Sha256"),
        auth.inFlightEntry,
      );
      if (!read.ok) {
        return failJson(read.status, read.errorCode, read.message);
      }
      activeBytes = read.bytes;
      const postReadErr = await this.checkUploadScope(
        revalidateScope,
        auth.pending.envelope,
        auth.pending.toolName,
        exportId,
        startEpoch,
        auth.inFlightEntry,
      );
      if (postReadErr) return postReadErr;

      const response = await this.stageValidatedUpload(
        exportId,
        auth.pending,
        read,
        startEpoch,
        { liveSession, hasSocket, inFlightEntry: auth.inFlightEntry },
      );
      staged = response.status === 204;
      return response;
    } finally {
      if (!staged) activeBytes?.fill(0);
      clearInFlightHandle(auth.inFlightEntry);
      if (this.inFlightUploads.get(exportId) === auth.inFlightEntry) {
        this.inFlightUploads.delete(exportId);
      }
    }
  }

  async verifyDownloadEntry(exportId, token, liveSession) {
    if (!RELAY_EXPORT_ID_RE.test(exportId)) return { status: 404 };
    if (!(await liveSession())) {
      this.purgeAll();
      return { status: 404 };
    }
    const entry = this.stagedExports.get(exportId);
    if (!entry) return { status: 404 };
    if (Date.now() >= entry.expiresAt) {
      this.purgeStagedExport(exportId);
      return { status: 404 };
    }
    const validToken =
      typeof token === "string" &&
      RELAY_EXPORT_TOKEN_RE.test(token) &&
      hashesMatch(entry.downloadTokenHash, await sha256Bytes(token));
    if (!validToken) {
      if (this.stagedExports.get(exportId) === entry) {
        entry.failedAttempts += 1;
        if (entry.failedAttempts >= MAX_EXPORT_FAILED_ATTEMPTS) {
          this.purgeStagedExport(exportId);
        }
      }
      return { status: 403 };
    }
    if (this.stagedExports.get(exportId) !== entry || !entry.bytes) {
      return { status: 404 };
    }
    return { status: 200 };
  }

  async handleDownload(exportId, token, liveSession, revalidateScope) {
    const check = await this.verifyDownloadEntry(exportId, token, liveSession);
    if (check.status !== 200)
      return new Response(null, { status: check.status });
    const entry = this.stagedExports.get(exportId);
    if (entry?.envelope && revalidateScope) {
      const scopeCheck = await revalidateScope(
        entry.envelope,
        entry.toolName ?? "export_entity_image",
      );
      if (!scopeCheck.ok) {
        this.purgeStagedExport(exportId);
        return new Response(null, { status: scopeCheck.status ?? 403 });
      }
    }
    const taken = this.takeStagedExport(exportId);
    if (!taken) return new Response(null, { status: 404 });

    const safeName = sanitiseExportFilename(taken.fileName, taken.mimeType);
    return new Response(taken.bytes, {
      status: 200,
      headers: {
        "Content-Type": taken.mimeType,
        "Content-Length": String(taken.byteLength),
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
}
