import {
  MAX_IMAGE_PREVIEW_BASE64_CHARS,
  MAX_IMAGE_PREVIEW_EDGE_PX,
  MAX_IMAGE_PREVIEW_RAW_BYTES,
  MAX_OUTBOUND_EXPORT_RAW_BYTES,
  MAX_RESOURCE_EXPORT_RAW_BYTES,
  parseGetEntityImagePreview,
  parseStageEntityImageExport,
  PREVIEW_IMAGE_MIME_TYPES,
  type MapReadErrorCode,
  type OutboundImageErrorCode,
  type RequestEnvelope,
} from "schema";
import { isGrantCurrent } from "./answer";
import { attachVaultIdToReply } from "./edits";
import {
  validateImageIntakeBytes,
  type ValidatedImageMeta,
} from "./image-validation";
import { OUTBOUND_TAB_OFFLINE_MESSAGE } from "./outbound-readiness";
import type {
  EncodedPreviewImage,
  NoteSource,
  OutboundEntityImageAsset,
  OutboundImageReader,
  PreviewImageEncoder,
  ShareGrant,
} from "./types";

const OUTBOUND_CONSENT_REQUIRED_MESSAGE =
  "Images are not included in this connection. Ask the user to choose Disconnect in Settings -> AI in Codex Cryptica and connect again.";

type PreviewErrorCode = OutboundImageErrorCode | MapReadErrorCode;

const MAX_PREVIEW_REPLY_JSON_CHARS = 45_500;
const OUTBOUND_EXPORT_TIMEOUT_MS = 15_000;

export interface OutboundImageDependencies {
  source: NoteSource;
  getGrant: () => ShareGrant;
  now: () => number;
  current: () => boolean;
  isConsentAllowed: () => boolean;
  /** Optional diagnostic signal; no longer gates live open-tab operations. */
  isForeground?: () => boolean;
  readEntityImageForExport?: OutboundImageReader;
  encodePreviewImage?: PreviewImageEncoder;
  signal?: AbortSignal;
  envelope?: RequestEnvelope;
  includeVaultId?: boolean;
}

export interface StageOutboundExportDependencies extends OutboundImageDependencies {
  relayUrl: string;
  sessionKey: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

export function errorReply(
  errorCode: PreviewErrorCode | "scope_mismatch",
  message: string,
  vaultId?: string,
): string {
  return JSON.stringify({
    status: "unavailable",
    errorCode,
    ...(vaultId ? { vaultId } : {}),
    message,
  });
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x2000;
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function raceWithAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<{ aborted: true } | { aborted: false; value: T }> {
  if (!signal) return { aborted: false, value: await promise };
  if (signal.aborted) return { aborted: true };
  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<{ aborted: true }>((resolve) => {
    onAbort = () => resolve({ aborted: true });
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([
      promise.then((value) => ({ aborted: false as const, value })),
      abortPromise,
    ]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

export function createOutboundGuard(
  deps: OutboundImageDependencies,
  timeoutMs?: number,
) {
  const controller = new AbortController();
  let abortReason:
    | "consent_required"
    | "tab_offline"
    | "timeout"
    | "cancelled"
    | null = null;
  const responseVaultId =
    deps.envelope?.contractVersion === 2 || deps.includeVaultId
      ? (deps.envelope?.vaultId ?? deps.getGrant().vaultId)
      : undefined;

  const abortWith = (
    reason: "consent_required" | "tab_offline" | "timeout" | "cancelled",
  ) => {
    if (abortReason !== null) return;
    abortReason = reason;
    controller.abort(reason);
  };

  const checkAllowed = (): boolean => {
    if (controller.signal.aborted) return false;
    if (!deps.isConsentAllowed()) {
      abortWith("consent_required");
      return false;
    }
    if (
      !deps.current() ||
      !isGrantCurrent(deps.getGrant(), deps.source, deps.now(), deps.envelope)
    ) {
      abortWith("cancelled");
      return false;
    }
    return true;
  };

  const onExternalAbort = () => {
    const reason = deps.signal?.reason;
    abortWith(
      reason === "consent_revoked"
        ? "consent_required"
        : reason === "tab_offline"
          ? "tab_offline"
          : reason === "timeout"
            ? "timeout"
            : "cancelled",
    );
  };

  if (deps.signal?.aborted) onExternalAbort();
  else deps.signal?.addEventListener("abort", onExternalAbort, { once: true });

  const timer =
    typeof timeoutMs === "number"
      ? setTimeout(() => abortWith("timeout"), timeoutMs)
      : undefined;

  return {
    signal: controller.signal,
    checkAllowed,
    abortReply: (): string => {
      if (abortReason === "consent_required") {
        return errorReply(
          "consent_required",
          OUTBOUND_CONSENT_REQUIRED_MESSAGE,
          responseVaultId,
        );
      }
      if (abortReason === "tab_offline") {
        return errorReply(
          "tab_offline",
          OUTBOUND_TAB_OFFLINE_MESSAGE,
          responseVaultId,
        );
      }
      if (abortReason === "timeout") {
        return errorReply(
          "unavailable",
          "Timed out while preparing the vault image.",
          responseVaultId,
        );
      }
      return errorReply(
        "unavailable",
        "The vault share or outbound image request was cancelled.",
        responseVaultId,
      );
    },
    dispose: () => {
      if (timer !== undefined) clearTimeout(timer);
      deps.signal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

async function readAndValidateOutboundAsset(
  entityId: string,
  imageId: string,
  deps: OutboundImageDependencies,
  guard: ReturnType<typeof createOutboundGuard>,
  responseVaultId?: string,
): Promise<
  | { ok: true; asset: OutboundEntityImageAsset; validated: ValidatedImageMeta }
  | { ok: false; reply: string }
> {
  if (!deps.readEntityImageForExport) {
    return {
      ok: false,
      reply: errorReply(
        "unavailable",
        "Outbound image reading is not available on this device.",
        responseVaultId,
      ),
    };
  }
  const read = deps.readEntityImageForExport;
  const targetVaultId = deps.envelope?.vaultId ?? deps.getGrant().vaultId;
  return readAndValidate(
    () => read(entityId, imageId, guard.signal, targetVaultId),
    guard,
    responseVaultId,
  );
}

/** Reads one image from the vault and checks its size and real format. */
export async function readAndValidate<T extends { bytes: Uint8Array }>(
  read: () => Promise<
    | { ok: true; asset: T }
    | { ok: false; errorCode: PreviewErrorCode; message: string }
  >,
  guard: ReturnType<typeof createOutboundGuard>,
  responseVaultId?: string,
): Promise<
  | { ok: true; asset: T; validated: ValidatedImageMeta }
  | { ok: false; reply: string }
> {
  const readStep = await raceWithAbort(read(), guard.signal);
  if (readStep.aborted || !guard.checkAllowed()) {
    return { ok: false, reply: guard.abortReply() };
  }
  const readRes = readStep.value;
  if (!readRes.ok) {
    return {
      ok: false,
      reply: errorReply(readRes.errorCode, readRes.message, responseVaultId),
    };
  }

  const { asset } = readRes;
  if (asset.bytes.byteLength > MAX_OUTBOUND_EXPORT_RAW_BYTES) {
    return {
      ok: false,
      reply: errorReply(
        "too_large",
        "Image exceeds the 10 MiB export limit.",
        responseVaultId,
      ),
    };
  }

  const validationStep = await raceWithAbort(
    validateImageIntakeBytes(asset.bytes),
    guard.signal,
  );
  if (validationStep.aborted || !guard.checkAllowed()) {
    return { ok: false, reply: guard.abortReply() };
  }
  const validated = validationStep.value;
  if (!validated.ok) {
    return {
      ok: false,
      reply: errorReply(
        validated.errorCode === "too_many_pixels" ||
          validated.errorCode === "converted_exceeds_backup_limit"
          ? "too_large"
          : validated.errorCode === "decode_failed"
            ? "invalid_magic_bytes"
            : validated.errorCode,
        validated.message,
        responseVaultId,
      ),
    };
  }
  return { ok: true, asset, validated };
}

export function resolveOutboundResponseVaultId(
  deps: OutboundImageDependencies,
): string | undefined {
  if (deps.envelope?.contractVersion === 2 || deps.includeVaultId) {
    return deps.envelope?.vaultId ?? deps.getGrant().vaultId;
  }
  return undefined;
}

function isPreviewWithinBounds(preview: {
  mimeType: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}): boolean {
  const validMime = (PREVIEW_IMAGE_MIME_TYPES as readonly string[]).includes(
    preview.mimeType,
  );
  const validBytes =
    preview.bytes.byteLength > 0 &&
    preview.bytes.byteLength <= MAX_IMAGE_PREVIEW_RAW_BYTES;
  const validDimensions =
    preview.width >= 1 &&
    preview.height >= 1 &&
    Math.max(preview.width, preview.height) <= MAX_IMAGE_PREVIEW_EDGE_PX;
  return validMime && validBytes && validDimensions;
}

function buildPreviewReply(
  entityId: string,
  imageId: string,
  asset: { role: string; hiddenFromPlayers?: boolean },
  validated: { width: number; height: number; sourceSha256: string },
  preview: EncodedPreviewImage,
  responseVaultId: string | undefined,
): string {
  return finishPreviewReply(
    {
      status: "ok",
      ...(responseVaultId ? { vaultId: responseVaultId } : {}),
      entityId,
      imageId,
      role: asset.role,
      width: preview.width,
      height: preview.height,
      sourceWidth: validated.width,
      sourceHeight: validated.height,
      mimeType: preview.mimeType,
      byteLength: preview.bytes.byteLength,
      sourceSha256: validated.sourceSha256,
      ...(asset.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
    },
    preview,
    responseVaultId,
  );
}

/** Adds the picture to a reply, or refuses when either is too large. */
export function finishPreviewReply(
  fields: Record<string, unknown>,
  preview: EncodedPreviewImage,
  responseVaultId: string | undefined,
): string {
  if (!isPreviewWithinBounds(preview)) {
    return errorReply(
      "preview_too_large",
      "Image preview exceeded the 512 px / 32 KiB safety bound.",
      responseVaultId,
    );
  }
  const previewBase64 = uint8ArrayToBase64(preview.bytes);
  if (previewBase64.length > MAX_IMAGE_PREVIEW_BASE64_CHARS) {
    return errorReply(
      "preview_too_large",
      "Encoded image preview exceeded the 44,000-character limit.",
      responseVaultId,
    );
  }
  const reply = JSON.stringify({ ...fields, previewBase64 });
  if (reply.length > MAX_PREVIEW_REPLY_JSON_CHARS) {
    return errorReply(
      "preview_too_large",
      "Serialized image preview payload exceeded the WebSocket safety limit.",
      responseVaultId,
    );
  }
  return reply;
}

/** Shrinks a checked image to the size a reply can carry. */
export async function encodePreview(
  {
    asset,
    validated,
  }: { asset: { bytes: Uint8Array }; validated: ValidatedImageMeta },
  deps: Pick<OutboundImageDependencies, "encodePreviewImage">,
  guard: ReturnType<typeof createOutboundGuard>,
  responseVaultId?: string,
): Promise<
  { ok: true; preview: EncodedPreviewImage } | { ok: false; reply: string }
> {
  if (!deps.encodePreviewImage) {
    return {
      ok: false,
      reply: errorReply(
        "unavailable",
        "Outbound image preview encoding is not available on this device.",
        responseVaultId,
      ),
    };
  }
  const step = await raceWithAbort(
    deps.encodePreviewImage(asset.bytes, validated, guard.signal),
    guard.signal,
  );
  if (step.aborted || !guard.checkAllowed()) {
    return { ok: false, reply: guard.abortReply() };
  }
  const encoded = step.value;
  return encoded.ok
    ? encoded
    : {
        ok: false,
        reply: errorReply(encoded.errorCode, encoded.message, responseVaultId),
      };
}

/**
 * Reads and encodes a bounded visual preview (`<= 512 px`, `<= 32 KiB` JPEG/WebP)
 * for `get_entity_image_preview`.
 */
export async function handleGetEntityImagePreview(
  rawValue: string,
  deps: OutboundImageDependencies,
): Promise<string> {
  const responseVaultId = resolveOutboundResponseVaultId(deps);
  const parsed = parseGetEntityImagePreview(parseJson(rawValue));
  if (!parsed) {
    return errorReply(
      "invalid_image_source",
      "Invalid arguments for get_entity_image_preview.",
      responseVaultId,
    );
  }
  const guard = createOutboundGuard(deps, OUTBOUND_EXPORT_TIMEOUT_MS);
  try {
    if (!guard.checkAllowed()) return guard.abortReply();
    if (!deps.encodePreviewImage) {
      return errorReply(
        "unavailable",
        "Outbound image preview encoding is not available on this device.",
        responseVaultId,
      );
    }

    const loaded = await readAndValidateOutboundAsset(
      parsed.entityId,
      parsed.imageId,
      deps,
      guard,
      responseVaultId,
    );
    if (!loaded.ok) return loaded.reply;

    const encoded = await encodePreview(loaded, deps, guard, responseVaultId);
    if (!encoded.ok) return encoded.reply;

    return buildPreviewReply(
      parsed.entityId,
      parsed.imageId,
      loaded.asset,
      loaded.validated,
      encoded.preview,
      responseVaultId,
    );
  } finally {
    guard.dispose();
  }
}

function mapUploadFailure(
  status: number,
  bodyText: string,
): { errorCode: OutboundImageErrorCode; message: string } {
  const parsed = parseJson(bodyText);
  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    typeof (parsed as { errorCode?: unknown }).errorCode === "string" &&
    typeof (parsed as { message?: unknown }).message === "string"
  ) {
    return {
      errorCode: (parsed as { errorCode: OutboundImageErrorCode }).errorCode,
      message: (parsed as { message: string }).message,
    };
  }
  if (status === 403) {
    return {
      errorCode: "consent_required",
      message: OUTBOUND_CONSENT_REQUIRED_MESSAGE,
    };
  }
  if (status === 429) {
    return {
      errorCode: "transfer_busy",
      message: "Too many outbound image exports are currently active.",
    };
  }
  if (status === 422) {
    return {
      errorCode: "invalid_magic_bytes",
      message: "Relay rejected the uploaded image bytes.",
    };
  }
  return {
    errorCode: "unavailable",
    message: "Failed to upload the image to the temporary relay buffer.",
  };
}

export function verifyOutboundExportScope(
  parsed: { vaultId?: string; grantId?: string },
  deps: Pick<
    OutboundImageDependencies,
    "envelope" | "getGrant" | "includeVaultId"
  >,
):
  | { ok: true; targetVaultId: string; responseVaultId: string | undefined }
  | { ok: false; reply: string } {
  const grant = deps.getGrant();
  const targetVaultId = deps.envelope?.vaultId ?? grant.vaultId;
  const targetGrantId = deps.envelope?.grantId ?? grant.grantId;
  const responseVaultId = resolveOutboundResponseVaultId(
    deps as OutboundImageDependencies,
  );
  if (hasExportScopeMismatch(parsed, targetVaultId, targetGrantId)) {
    return {
      ok: false,
      reply: errorReply(
        "scope_mismatch",
        "Nothing was changed. Export scope did not match the authorised vault.",
        responseVaultId,
      ),
    };
  }
  return { ok: true, targetVaultId, responseVaultId };
}
function hasExportScopeMismatch(
  parsed: { vaultId?: string; grantId?: string },
  targetVaultId: string,
  targetGrantId: string | undefined,
): boolean {
  if (parsed.vaultId !== undefined && parsed.vaultId !== targetVaultId) {
    return true;
  }
  return (
    parsed.grantId !== undefined &&
    targetGrantId !== undefined &&
    parsed.grantId !== targetGrantId
  );
}

/**
 * Streams raw validated bytes to single-use `POST /outbound/:exportId`,
 * zeroing the temporary upload copy afterwards and returning either `{ ok: true }`
 * or `{ ok: false, reply }` on abort / relay rejection.
 */
export async function uploadOutboundExportBytes(
  target: { exportId: string; uploadToken: string },
  bytes: Uint8Array,
  sourceSha256: string,
  deps: Pick<
    StageOutboundExportDependencies,
    "fetch" | "relayUrl" | "sessionKey"
  >,
  guard: ReturnType<typeof createOutboundGuard>,
  responseVaultId: string | undefined,
): Promise<{ ok: true } | { ok: false; reply: string }> {
  const uploadCopy = new Uint8Array(bytes.byteLength);
  uploadCopy.set(bytes);
  try {
    const uploadStep = await raceWithAbort(
      deps.fetch(`${deps.relayUrl}/outbound/${target.exportId}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Browser-Secret": deps.sessionKey,
          "X-Relay-Export-Upload-Token": target.uploadToken,
          "X-Export-Sha256": sourceSha256,
        },
        body: uploadCopy,
        credentials: "omit",
        signal: guard.signal,
      }),
      guard.signal,
    );
    if (uploadStep.aborted || !guard.checkAllowed()) {
      return { ok: false, reply: guard.abortReply() };
    }
    const response = uploadStep.value;
    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      const mapped = mapUploadFailure(response.status, bodyText);
      return {
        ok: false,
        reply: errorReply(mapped.errorCode, mapped.message, responseVaultId),
      };
    }
    return { ok: true };
  } finally {
    uploadCopy.fill(0);
  }
}

async function uploadStagedExportBytes(
  parsed: NonNullable<ReturnType<typeof parseStageEntityImageExport>>,
  asset: {
    bytes: Uint8Array;
    role: string;
    fileName?: string;
    hiddenFromPlayers?: boolean;
  },
  validated: {
    mimeType: string;
    width: number;
    height: number;
    bytes: number;
    sourceSha256: string;
  },
  deps: StageOutboundExportDependencies,
  guard: ReturnType<typeof createOutboundGuard>,
  responseVaultId: string | undefined,
): Promise<string> {
  const uploaded = await uploadOutboundExportBytes(
    parsed,
    asset.bytes,
    validated.sourceSha256,
    deps,
    guard,
    responseVaultId,
  );
  if (!uploaded.ok) return uploaded.reply;

  return attachVaultIdToReply(
    JSON.stringify({
      status: "staged",
      exportId: parsed.exportId,
      entityId: parsed.entityId,
      imageId: parsed.imageId,
      role: asset.role,
      mimeType: validated.mimeType,
      width: validated.width,
      height: validated.height,
      byteLength: validated.bytes,
      sha256: validated.sourceSha256,
      mode: parsed.mode,
      ...(asset.fileName ? { fileName: asset.fileName } : {}),
      ...(asset.hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
    }),
    responseVaultId,
  );
}

/**
 * Validates a vault-local entity image and streams its original bytes to the
 * single-use authenticated `POST /outbound/:exportId` endpoint.
 */
export async function handleStageEntityImageExport(
  rawValue: string,
  deps: StageOutboundExportDependencies,
): Promise<string> {
  const responseVaultId = resolveOutboundResponseVaultId(deps);
  const parsed = parseStageEntityImageExport(parseJson(rawValue));
  if (!parsed) {
    return errorReply(
      "invalid_image_source",
      "Invalid stage_entity_image_export payload.",
      responseVaultId,
    );
  }
  const scope = verifyOutboundExportScope(parsed, deps);
  if (!scope.ok) return scope.reply;
  const guard = createOutboundGuard(
    deps,
    deps.timeoutMs ?? OUTBOUND_EXPORT_TIMEOUT_MS,
  );
  try {
    if (!guard.checkAllowed()) return guard.abortReply();
    const loaded = await readAndValidateOutboundAsset(
      parsed.entityId,
      parsed.imageId,
      deps,
      guard,
      responseVaultId,
    );
    if (!loaded.ok) return loaded.reply;

    const { asset, validated } = loaded;
    if (
      parsed.mode === "resource" &&
      validated.bytes > MAX_RESOURCE_EXPORT_RAW_BYTES
    ) {
      return errorReply(
        "too_large_for_resource",
        'Image exceeds the 48 KiB limit for embedded resource mode. Retry export_entity_image with mode: "url".',
        responseVaultId,
      );
    }

    if (!guard.checkAllowed()) return guard.abortReply();
    return await uploadStagedExportBytes(
      parsed,
      asset,
      validated,
      deps,
      guard,
      responseVaultId,
    );
  } catch {
    if (guard.signal.aborted) return guard.abortReply();
    return errorReply(
      "unavailable",
      "Could not upload the vault image to the relay.",
      responseVaultId,
    );
  } finally {
    guard.dispose();
  }
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
