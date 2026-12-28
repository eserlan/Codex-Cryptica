import {
  MAX_IMAGE_TRANSFER_EDGE_PX,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  MAX_IMAGE_TRANSFER_PIXELS,
  type AcceptedImageTransferMimeType,
  type ImageTransferErrorCode,
} from "schema";

export interface ValidatedImageMeta {
  mimeType: AcceptedImageTransferMimeType;
  bytes: number;
  width: number;
  height: number;
  sourceSha256: string;
}

export type ImageIntakeValidationResult =
  | ({ ok: true } & ValidatedImageMeta)
  | {
      ok: false;
      errorCode: ImageTransferErrorCode;
      message: string;
    };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function hasPrefix(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.byteLength < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  if (start + length > bytes.byteLength) return "";
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/** Sniffs PNG, JPEG, or WebP solely from binary magic bytes. */
export function sniffImageMagicBytes(
  bytes: Uint8Array,
): AcceptedImageTransferMimeType | null {
  if (hasPrefix(bytes, PNG_MAGIC)) return "image/png";
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.byteLength >= 12 &&
    readAscii(bytes, 0, 4) === "RIFF" &&
    readAscii(bytes, 8, 4) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

const UNSUPPORTED_MAGIC_PREFIXES: readonly (readonly number[])[] = [
  [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], // GIF87a
  [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], // GIF89a
  [0x42, 0x4d], // BM
  [0x49, 0x49, 0x2a, 0x00], // TIFF LE
  [0x4d, 0x4d, 0x00, 0x2a], // TIFF BE
  [0x25, 0x50, 0x44, 0x46], // %PDF
];

const UNSUPPORTED_TEXT_PREFIXES = ["<svg", "<?xml", "<!doctype", "<html"];

function isKnownUnsupportedFormat(bytes: Uint8Array): boolean {
  if (UNSUPPORTED_MAGIC_PREFIXES.some((prefix) => hasPrefix(bytes, prefix))) {
    return true;
  }
  const textHead = readAscii(bytes, 0, Math.min(bytes.byteLength, 256))
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();
  return UNSUPPORTED_TEXT_PREFIXES.some((prefix) =>
    textHead.startsWith(prefix),
  );
}

function parsePngDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null;
  const ihdrLen = readUint32BE(bytes, 8);
  if (ihdrLen < 13 || readAscii(bytes, 12, 4) !== "IHDR") return null;
  const width = readUint32BE(bytes, 16);
  const height = readUint32BE(bytes, 20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function isSofMarker(marker: number): boolean {
  return (
    marker >= 0xc0 &&
    marker <= 0xcf &&
    marker !== 0xc4 &&
    marker !== 0xc8 &&
    marker !== 0xcc
  );
}

function isStandaloneJpegMarker(marker: number): boolean {
  return (
    marker === 0x00 ||
    marker === 0x01 ||
    marker === 0xd8 ||
    (marker >= 0xd0 && marker <= 0xd7)
  );
}

function readNextJpegMarker(
  bytes: Uint8Array,
  start: number,
): { marker: number; offset: number } | null {
  let offset = start;
  const len = bytes.byteLength;
  if (offset >= len || bytes[offset] !== 0xff) return null;
  while (offset < len && bytes[offset] === 0xff) offset++;
  return offset < len ? { marker: bytes[offset], offset: offset + 1 } : null;
}

function readJpegSofDimensions(
  bytes: Uint8Array,
  offset: number,
  segLen: number,
): { width: number; height: number } | null {
  if (segLen < 7) return null;
  const height = readUint16BE(bytes, offset + 3);
  const width = readUint16BE(bytes, offset + 5);
  return width > 0 && height > 0 ? { width, height } : null;
}

type JpegStep =
  | { done: true; dims: { width: number; height: number } | null }
  | { done: false; nextOffset: number };

function stepJpegSegment(bytes: Uint8Array, start: number): JpegStep {
  const next = readNextJpegMarker(bytes, start);
  if (!next) return { done: true, dims: null };
  const { marker, offset } = next;
  if (isStandaloneJpegMarker(marker))
    return { done: false, nextOffset: offset };
  const len = bytes.byteLength;
  if (marker === 0xd9 || marker === 0xda || offset + 2 > len) {
    return { done: true, dims: null };
  }
  const segLen = readUint16BE(bytes, offset);
  if (segLen < 2 || offset + segLen > len) return { done: true, dims: null };
  if (isSofMarker(marker)) {
    return { done: true, dims: readJpegSofDimensions(bytes, offset, segLen) };
  }
  return { done: false, nextOffset: offset + segLen };
}

function parseJpegDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  let offset = 2;
  while (offset < bytes.byteLength) {
    const step = stepJpegSegment(bytes, offset);
    if (step.done) return step.dims;
    offset = step.nextOffset;
  }
  return null;
}

function parseVp8Chunk(
  bytes: Uint8Array,
  dataOffset: number,
  chunkSize: number,
): { width: number; height: number } | null {
  if (chunkSize < 10) return null;
  const isKeyframe = (bytes[dataOffset] & 0x01) === 0;
  if (
    !isKeyframe ||
    bytes[dataOffset + 3] !== 0x9d ||
    bytes[dataOffset + 4] !== 0x01 ||
    bytes[dataOffset + 5] !== 0x2a
  ) {
    return null;
  }
  const width = readUint16LE(bytes, dataOffset + 6) & 0x3fff;
  const height = readUint16LE(bytes, dataOffset + 8) & 0x3fff;
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseVp8lChunk(
  bytes: Uint8Array,
  dataOffset: number,
  chunkSize: number,
): { width: number; height: number } | null {
  if (chunkSize < 5 || bytes[dataOffset] !== 0x2f) return null;
  const bits = readUint32LE(bytes, dataOffset + 1);
  const width = (bits & 0x3fff) + 1;
  const height = ((bits >>> 14) & 0x3fff) + 1;
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseVp8xChunk(
  bytes: Uint8Array,
  dataOffset: number,
  chunkSize: number,
): { width: number; height: number } | null {
  if (chunkSize < 10) return null;
  const width =
    1 +
    (bytes[dataOffset + 4] |
      (bytes[dataOffset + 5] << 8) |
      (bytes[dataOffset + 6] << 16));
  const height =
    1 +
    (bytes[dataOffset + 7] |
      (bytes[dataOffset + 8] << 8) |
      (bytes[dataOffset + 9] << 16));
  return width > 0 && height > 0 ? { width, height } : null;
}

const WEBP_PARSERS: Record<
  string,
  (
    bytes: Uint8Array,
    dataOffset: number,
    chunkSize: number,
  ) => { width: number; height: number } | null
> = {
  "VP8 ": parseVp8Chunk,
  VP8L: parseVp8lChunk,
  VP8X: parseVp8xChunk,
};

function parseWebpDimensions(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  let offset = 12;
  const len = bytes.byteLength;
  while (offset + 8 <= len) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = readUint32LE(bytes, offset + 4);
    const dataOffset = offset + 8;
    if (dataOffset + chunkSize > len) return null;
    const parser = WEBP_PARSERS[chunkId];
    if (parser) return parser(bytes, dataOffset, chunkSize);
    offset = dataOffset + chunkSize + (chunkSize & 1);
  }
  return null;
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

/** Parses width and height from raw PNG, JPEG, or WebP headers without decoding pixels. */
export function parseImageHeaderDimensions(
  bytes: Uint8Array,
  mimeType: AcceptedImageTransferMimeType,
): { width: number; height: number } | null {
  if (mimeType === "image/png") return parsePngDimensions(bytes);
  if (mimeType === "image/jpeg") return parseJpegDimensions(bytes);
  return parseWebpDimensions(bytes);
}

/** Computes lowercase 64-char SHA-256 hex digest for raw image bytes. */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", copy.buffer),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Validates raw image bytes against magic-byte, byte-size, pixel-count, and
 * per-edge bounds before any browser image decoding runs.
 */
export async function validateImageIntakeBytes(
  bytes: Uint8Array,
): Promise<ImageIntakeValidationResult> {
  if (bytes.byteLength === 0) {
    return {
      ok: false,
      errorCode: "invalid_magic_bytes",
      message: "The selected file is empty.",
    };
  }
  if (bytes.byteLength > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
    return {
      ok: false,
      errorCode: "too_large",
      message: "Image exceeds the 10 MiB transfer limit.",
    };
  }

  const mimeType = sniffImageMagicBytes(bytes);
  if (!mimeType) {
    if (isKnownUnsupportedFormat(bytes)) {
      return {
        ok: false,
        errorCode: "unsupported_mime",
        message: "Only PNG, JPEG, and WebP images are supported.",
      };
    }
    return {
      ok: false,
      errorCode: "invalid_magic_bytes",
      message:
        "File bytes do not match a valid PNG, JPEG, or WebP image header.",
    };
  }

  const dimensions = parseImageHeaderDimensions(bytes, mimeType);
  if (!dimensions) {
    return {
      ok: false,
      errorCode: "decode_failed",
      message: "Could not read valid image dimensions from the file header.",
    };
  }

  const { width, height } = dimensions;
  if (
    width > MAX_IMAGE_TRANSFER_EDGE_PX ||
    height > MAX_IMAGE_TRANSFER_EDGE_PX ||
    width * height > MAX_IMAGE_TRANSFER_PIXELS
  ) {
    return {
      ok: false,
      errorCode: "too_many_pixels",
      message:
        "Image exceeds the 25 megapixel or 8,192 px per-edge safety limit.",
    };
  }

  const sourceSha256 = await computeSha256Hex(bytes);
  return {
    ok: true,
    mimeType,
    bytes: bytes.byteLength,
    width,
    height,
    sourceSha256,
  };
}
