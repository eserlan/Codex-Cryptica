import {
  isPlayerSafeEntity,
  isPrivateImagePath,
  MAX_IMAGE_PREVIEW_BASE64_CHARS,
  MAX_IMAGE_PREVIEW_EDGE_PX,
  MAX_IMAGE_PREVIEW_RAW_BYTES,
  MAX_OUTBOUND_EXPORT_RAW_BYTES,
  resolveEntityImages,
  type Entity,
  type PreviewImageMimeType,
  type ResolvedEntityImage,
} from "schema";
import {
  validateImageIntakeBytes,
  type OutboundEntityImageAsset,
  type OutboundImageReader,
  type OutboundImageReaderResult,
  type PreviewImageEncoder,
  type PreviewImageEncoderResult,
  type ValidatedImageMeta,
} from "chat-bridge-engine";
import { readOpfsBlob } from "#lib/utils/opfs.js";
import type { VaultStore } from "./vault.svelte";

const URI_SCHEME_RE = /^(?:https?:|data:|blob:|file:|[a-z][a-z0-9+.-]*:)/i;
const PREVIEW_EDGE_LADDER = [MAX_IMAGE_PREVIEW_EDGE_PX, 384, 256, 160] as const;
const PREVIEW_QUALITY_LADDER = [0.75, 0.6, 0.45, 0.3] as const;

export type ReadBlobFn = (
  path: string[],
  root: FileSystemDirectoryHandle,
) => Promise<Blob>;

export interface VaultOutboundImageReaderDeps {
  vault: Pick<
    VaultStore,
    | "activeVaultId"
    | "defaultVisibility"
    | "isGuest"
    | "isInitialized"
    | "readFullEntity"
    | "getActiveVaultHandle"
  >;
  isAiDisabled: () => boolean;
  readBlob?: ReadBlobFn;
}

function hasControlChars(value: string): boolean {
  return Array.from(value, (ch) => ch.charCodeAt(0)).some(
    (code) => code <= 0x1f || code === 0x7f,
  );
}

/**
 * Validates that an image attachment path is strictly vault-local OPFS-relative,
 * rejecting external schemes (`https?:`, `data:`, `blob:`, `file:`), `..`
 * traversal, absolute paths, empty segments, backslashes, and control chars.
 */
export function resolveVaultLocalImageSegments(
  rawPath: unknown,
): string[] | null {
  if (typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  if (
    !trimmed ||
    hasControlChars(trimmed) ||
    trimmed.includes("\\") ||
    trimmed.startsWith("/") ||
    URI_SCHEME_RE.test(trimmed)
  ) {
    return null;
  }
  const withoutDotSlash = trimmed.replace(/^(?:\.\/)+/, "");
  if (!withoutDotSlash) return null;
  const segments = withoutDotSlash.split("/");
  if (
    segments.length === 0 ||
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    return null;
  }
  if (segments[0].toLowerCase() === ".codex") return null;
  return segments;
}

function failRead(
  errorCode: Extract<OutboundImageReaderResult, { ok: false }>["errorCode"],
  message: string,
): OutboundImageReaderResult {
  return { ok: false, errorCode, message };
}

function mapValidationErrorCode(
  errorCode:
    | "invalid_magic_bytes"
    | "unsupported_mime"
    | "too_large"
    | "too_many_pixels"
    | "decode_failed"
    | "converted_exceeds_backup_limit"
    | "unavailable",
): Extract<OutboundImageReaderResult, { ok: false }>["errorCode"] {
  if (
    errorCode === "too_many_pixels" ||
    errorCode === "converted_exceeds_backup_limit"
  ) {
    return "too_large";
  }
  return errorCode === "decode_failed" ? "invalid_magic_bytes" : errorCode;
}

async function resolveAttachmentForExport(
  deps: VaultOutboundImageReaderDeps,
  entityId: string,
  imageId: string,
  isStillCurrent: () => boolean,
): Promise<
  | {
      ok: true;
      entity: Entity;
      target: ResolvedEntityImage;
      segments: string[];
    }
  | { ok: false; result: OutboundImageReaderResult }
> {
  const entity = await deps.vault.readFullEntity(entityId);
  if (!isStillCurrent()) {
    return {
      ok: false,
      result: failRead("unavailable", "The active vault changed or closed."),
    };
  }
  if (!entity) {
    return {
      ok: false,
      result: failRead(
        "not_found",
        "No entity with that ID exists in the active vault.",
      ),
    };
  }
  const target = resolveEntityImages(entity).find(
    (item) => item.id === imageId,
  );
  if (!target) {
    return {
      ok: false,
      result: failRead(
        "not_found",
        "No image attachment with that ID exists on this entity.",
      ),
    };
  }
  const segments = resolveVaultLocalImageSegments(target.image);
  if (!segments) {
    return {
      ok: false,
      result: failRead(
        "invalid_image_source",
        "Only vault-local image files can be inspected or exported.",
      ),
    };
  }
  return { ok: true, entity, target, segments };
}

export async function readOpfsImageBlob(
  deps: { vault: Pick<VaultStore, "getActiveVaultHandle"> },
  readBlob: ReadBlobFn,
  segments: string[],
  isStillCurrent: () => boolean,
): Promise<
  { ok: true; blob: Blob } | { ok: false; result: OutboundImageReaderResult }
> {
  const vaultHandle = await deps.vault.getActiveVaultHandle();
  if (!isStillCurrent()) {
    return {
      ok: false,
      result: failRead("unavailable", "The active vault changed or closed."),
    };
  }
  if (!vaultHandle) {
    return {
      ok: false,
      result: failRead("unavailable", "Could not access active vault storage."),
    };
  }
  try {
    const blob = await readBlob(segments, vaultHandle);
    if (!isStillCurrent()) {
      return {
        ok: false,
        result: failRead("unavailable", "The active vault changed or closed."),
      };
    }
    return { ok: true, blob };
  } catch (error) {
    const isNotFound = error instanceof Error && error.name === "NotFoundError";
    return {
      ok: false,
      result: failRead(
        isNotFound ? "not_found" : "unavailable",
        isNotFound
          ? "The image file could not be found in vault storage."
          : "Could not read the image file from vault storage.",
      ),
    };
  }
}

export async function validateVaultImageBlob(
  blob: Blob,
  isStillCurrent: () => boolean,
): Promise<
  | { ok: true; bytes: Uint8Array; validated: ValidatedImageMeta }
  | { ok: false; result: OutboundImageReaderResult }
> {
  if (blob.size === 0) {
    return {
      ok: false,
      result: failRead("invalid_magic_bytes", "The image file is empty."),
    };
  }
  if (blob.size > MAX_OUTBOUND_EXPORT_RAW_BYTES) {
    return {
      ok: false,
      result: failRead("too_large", "Image exceeds the 10 MiB export limit."),
    };
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (!isStillCurrent()) {
    return {
      ok: false,
      result: failRead("unavailable", "The active vault changed or closed."),
    };
  }
  const validated = await validateImageIntakeBytes(bytes);
  if (!isStillCurrent()) {
    return {
      ok: false,
      result: failRead("unavailable", "The active vault changed or closed."),
    };
  }
  if (!validated.ok) {
    return {
      ok: false,
      result: failRead(
        mapValidationErrorCode(validated.errorCode),
        validated.message,
      ),
    };
  }
  return { ok: true, bytes, validated };
}

/** Whether players may not see this attachment, for any reason. */
export function isAttachmentHidden(
  entity: Entity,
  target: ResolvedEntityImage,
  defaultVisibility: "visible" | "hidden",
): boolean {
  return (
    !isPlayerSafeEntity(entity, defaultVisibility) ||
    target.visibility === "hidden" ||
    isPrivateImagePath(target.image)
  );
}

function buildOutboundAsset(
  entityId: string,
  imageId: string,
  entity: Entity,
  target: ResolvedEntityImage,
  segments: string[],
  bytes: Uint8Array,
  validated: ValidatedImageMeta,
  defaultVisibility: "visible" | "hidden",
): OutboundEntityImageAsset {
  const hiddenFromPlayers = isAttachmentHidden(
    entity,
    target,
    defaultVisibility,
  );
  const fileName = segments[segments.length - 1];
  return {
    entityId,
    imageId,
    role: target.role ?? "other",
    bytes,
    mimeType: validated.mimeType,
    width: validated.width,
    height: validated.height,
    sourceSha256: validated.sourceSha256,
    ...(fileName ? { fileName } : {}),
    ...(hiddenFromPlayers ? { hiddenFromPlayers: true } : {}),
  };
}

/**
 * Creates a foreground-safe vault-local OPFS reader for outbound entity image
 * previews and exports.
 */
export function createVaultOutboundImageReader(
  deps: VaultOutboundImageReaderDeps,
): OutboundImageReader {
  const readBlob = deps.readBlob ?? readOpfsBlob;

  return async (
    entityId: string,
    imageId: string,
    signal?: AbortSignal,
    expectedVaultId?: string,
  ): Promise<OutboundImageReaderResult> => {
    const startingVaultId = deps.vault.activeVaultId;
    if (expectedVaultId !== undefined && startingVaultId !== expectedVaultId) {
      return failRead(
        "unavailable",
        "The active vault does not match the authorised vault scope.",
      );
    }
    const isStillCurrent = (): boolean =>
      !signal?.aborted &&
      deps.vault.isInitialized &&
      !deps.vault.isGuest &&
      Boolean(startingVaultId) &&
      deps.vault.activeVaultId === startingVaultId &&
      (expectedVaultId === undefined ||
        deps.vault.activeVaultId === expectedVaultId) &&
      !deps.isAiDisabled();

    if (!isStillCurrent()) {
      return failRead(
        "unavailable",
        signal?.aborted
          ? "Request cancelled."
          : "The active vault is not available.",
      );
    }

    const attachment = await resolveAttachmentForExport(
      deps,
      entityId,
      imageId,
      isStillCurrent,
    );
    if (!attachment.ok) return attachment.result;

    const blobStep = await readOpfsImageBlob(
      deps,
      readBlob,
      attachment.segments,
      isStillCurrent,
    );
    if (!blobStep.ok) return blobStep.result;

    const validatedStep = await validateVaultImageBlob(
      blobStep.blob,
      isStillCurrent,
    );
    if (!validatedStep.ok) return validatedStep.result;

    return {
      ok: true,
      asset: buildOutboundAsset(
        entityId,
        imageId,
        attachment.entity,
        attachment.target,
        attachment.segments,
        validatedStep.bytes,
        validatedStep.validated,
        deps.vault.defaultVisibility,
      ),
    };
  };
}

function fitWithinEdge(
  srcWidth: number,
  srcHeight: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(srcWidth, srcHeight);
  if (longest <= maxEdge) {
    return { width: srcWidth, height: srcHeight };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.min(maxEdge, Math.max(1, Math.round(srcWidth * scale))),
    height: Math.min(maxEdge, Math.max(1, Math.round(srcHeight * scale))),
  };
}

interface DecodedPreviewImage {
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  close: () => void;
}

async function decodeImageWithElement(
  blob: Blob,
  signal?: AbortSignal,
): Promise<DecodedPreviewImage | null> {
  if (signal?.aborted) return null;
  if (
    typeof Image === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return null;
  }
  const url = URL.createObjectURL(blob);

  return await new Promise<DecodedPreviewImage | null>((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (result: DecodedPreviewImage | null) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      img.onload = null;
      img.onerror = null;
      URL.revokeObjectURL(url);
      resolve(result);
    };
    const onAbort = () => finish(null);
    signal?.addEventListener("abort", onAbort, { once: true });
    img.onload = () =>
      finish({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        close: () => {},
      });
    img.onerror = () => finish(null);
    img.src = url;
  });
}

async function decodeImageForPreview(
  bytes: Uint8Array,
  mimeType: ValidatedImageMeta["mimeType"],
  signal?: AbortSignal,
): Promise<DecodedPreviewImage | null> {
  if (signal?.aborted) return null;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });

  if (typeof createImageBitmap === "function") {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(blob);
      if (signal?.aborted) {
        bitmap.close();
        bitmap = null;
        return null;
      }
      const handedOff = bitmap;
      bitmap = null;
      return {
        source: handedOff,
        width: handedOff.width,
        height: handedOff.height,
        close: () => handedOff.close(),
      };
    } catch {
      bitmap?.close();
      if (signal?.aborted) return null;
      // Fall back to HTMLImageElement below when createImageBitmap rejects.
    }
  }

  return await decodeImageWithElement(blob, signal);
}

async function encodeCanvasType(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  type: PreviewImageMimeType,
  quality: number,
): Promise<Blob | null> {
  try {
    if ("convertToBlob" in canvas) {
      return await (canvas as OffscreenCanvas).convertToBlob({ type, quality });
    }
    return await new Promise<Blob | null>((resolve) =>
      (canvas as HTMLCanvasElement).toBlob(resolve, type, quality),
    );
  } catch {
    return null;
  }
}

async function encodePreviewBlob(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  quality: number,
): Promise<{ blob: Blob; mimeType: PreviewImageMimeType } | null> {
  const jpeg = await encodeCanvasType(canvas, "image/jpeg", quality);
  if (jpeg && jpeg.size > 0 && jpeg.type === "image/jpeg") {
    return { blob: jpeg, mimeType: "image/jpeg" };
  }
  const webp = await encodeCanvasType(canvas, "image/webp", quality);
  if (webp && webp.size > 0 && webp.type === "image/webp") {
    return { blob: webp, mimeType: "image/webp" };
  }
  return null;
}

function createPreviewCanvas(
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
} | null {
  const canvas =
    typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(width, height)
      : typeof document !== "undefined"
        ? document.createElement("canvas")
        : null;
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return null;
  return {
    canvas,
    ctx: ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  };
}

interface PreviewSurface {
  img: CanvasImageSource;
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  srcWidth: number;
  srcHeight: number;
  close: () => void;
}

function failPreview(
  errorCode: Extract<PreviewImageEncoderResult, { ok: false }>["errorCode"],
  message: string,
): PreviewImageEncoderResult {
  return { ok: false, errorCode, message };
}

function canDecodePreviewImages(): boolean {
  return (
    typeof createImageBitmap === "function" ||
    (typeof Image !== "undefined" &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function")
  );
}

async function preparePreviewSurface(
  bytes: Uint8Array,
  meta: ValidatedImageMeta,
  signal?: AbortSignal,
): Promise<
  | { ok: true; surface: PreviewSurface }
  | { ok: false; result: PreviewImageEncoderResult }
> {
  if (signal?.aborted) {
    return {
      ok: false,
      result: failPreview("unavailable", "Preview encoding was cancelled."),
    };
  }
  if (!canDecodePreviewImages()) {
    return {
      ok: false,
      result: failPreview(
        "unavailable",
        "Browser canvas preview encoding is not available.",
      ),
    };
  }
  const decoded = await decodeImageForPreview(bytes, meta.mimeType, signal);
  if (signal?.aborted) {
    decoded?.close();
    return {
      ok: false,
      result: failPreview("unavailable", "Preview encoding was cancelled."),
    };
  }
  const srcWidth = decoded ? decoded.width || meta.width : 0;
  const srcHeight = decoded ? decoded.height || meta.height : 0;
  if (!decoded || srcWidth < 1 || srcHeight < 1) {
    decoded?.close();
    return {
      ok: false,
      result: failPreview(
        "unavailable",
        "Could not decode this image in the browser for preview.",
      ),
    };
  }
  const first = fitWithinEdge(srcWidth, srcHeight, PREVIEW_EDGE_LADDER[0]);
  const created = createPreviewCanvas(first.width, first.height);
  if (!created) {
    decoded.close();
    return {
      ok: false,
      result: failPreview(
        "unavailable",
        "Failed to initialize canvas context for preview encoding.",
      ),
    };
  }
  return {
    ok: true,
    surface: {
      img: decoded.source,
      ...created,
      srcWidth,
      srcHeight,
      close: decoded.close,
    },
  };
}

type QualityAttempt =
  | { status: "fit"; bytes: Uint8Array; mimeType: PreviewImageMimeType }
  | { status: "too_large" }
  | { status: "unsupported" }
  | { status: "aborted" };

async function tryEncodeAtQuality(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  quality: number,
  signal?: AbortSignal,
): Promise<QualityAttempt> {
  if (signal?.aborted) return { status: "aborted" };
  const encoded = await encodePreviewBlob(canvas, quality);
  if (!encoded) return { status: "unsupported" };
  if (encoded.blob.size > MAX_IMAGE_PREVIEW_RAW_BYTES) {
    return { status: "too_large" };
  }
  const previewBytes = new Uint8Array(await encoded.blob.arrayBuffer());
  if (
    previewBytes.byteLength === 0 ||
    previewBytes.byteLength > MAX_IMAGE_PREVIEW_RAW_BYTES ||
    Math.ceil(previewBytes.byteLength / 3) * 4 > MAX_IMAGE_PREVIEW_BASE64_CHARS
  ) {
    return { status: "too_large" };
  }
  return { status: "fit", bytes: previewBytes, mimeType: encoded.mimeType };
}

type EdgeEncodeResult =
  | { status: "fit"; bytes: Uint8Array; mimeType: PreviewImageMimeType }
  | { status: "aborted" }
  | { status: "retry"; sawSupportedMime: boolean };

async function encodeEdgeAtQualities(
  surface: PreviewSurface,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<EdgeEncodeResult> {
  const { img, canvas, ctx } = surface;
  canvas.width = width;
  canvas.height = height;
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let sawSupportedMime = false;
  for (const quality of PREVIEW_QUALITY_LADDER) {
    const attempt = await tryEncodeAtQuality(canvas, quality, signal);
    if (attempt.status === "aborted") return { status: "aborted" };
    if (attempt.status === "unsupported") break;
    sawSupportedMime = true;
    if (attempt.status === "fit") {
      return {
        status: "fit",
        bytes: attempt.bytes,
        mimeType: attempt.mimeType,
      };
    }
  }
  return { status: "retry", sawSupportedMime };
}

async function encodeAcrossLadder(
  surface: PreviewSurface,
  signal?: AbortSignal,
): Promise<PreviewImageEncoderResult> {
  let prevWidth = 0;
  let prevHeight = 0;
  let sawSupportedMime = false;

  for (const edge of PREVIEW_EDGE_LADDER) {
    const { width, height } = fitWithinEdge(
      surface.srcWidth,
      surface.srcHeight,
      edge,
    );
    if (width === prevWidth && height === prevHeight) continue;
    prevWidth = width;
    prevHeight = height;

    const step = await encodeEdgeAtQualities(surface, width, height, signal);
    if (step.status === "aborted") {
      return failPreview("unavailable", "Preview encoding was cancelled.");
    }
    if (step.status === "fit") {
      return {
        ok: true,
        preview: {
          bytes: step.bytes,
          mimeType: step.mimeType,
          width,
          height,
        },
      };
    }
    sawSupportedMime = sawSupportedMime || step.sawSupportedMime;
  }

  return sawSupportedMime
    ? failPreview(
        "preview_too_large",
        "Could not compress image preview within the 32 KiB limit.",
      )
    : failPreview(
        "unsupported_mime",
        "Browser canvas could not encode a JPEG or WebP preview.",
      );
}

/**
 * Resizes and compresses a validated image locally via canvas to `<= 512 px`
 * max edge and `<= 32 KiB` raw (`<= 44,000` base64 chars), preferring JPEG and
 * falling back to WebP (never PNG).
 */
export const encodeOutboundPreviewImage: PreviewImageEncoder = async (
  bytes: Uint8Array,
  meta: ValidatedImageMeta,
  signal?: AbortSignal,
): Promise<PreviewImageEncoderResult> => {
  const prepared = await preparePreviewSurface(bytes, meta, signal);
  if (!prepared.ok) return prepared.result;
  try {
    return await encodeAcrossLadder(prepared.surface, signal);
  } finally {
    prepared.surface.close();
  }
};
