type Chunk = { name: string; start: number; size: number };
type Dimensions = { width: number; height: number };

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

function uint32(bytes: Uint8Array, at: number): number {
  return (
    (bytes[at]! |
      (bytes[at + 1]! << 8) |
      (bytes[at + 2]! << 16) |
      (bytes[at + 3]! << 24)) >>>
    0
  );
}

function chunkAt(
  bytes: Uint8Array,
  offset: number,
): { chunk: Chunk; next: number } | null {
  if (offset + 8 > bytes.length) return null;
  const name = ascii(bytes, offset, 4);
  const size = uint32(bytes, offset + 4);
  const start = offset + 8;
  if (size > bytes.length - start) return null;
  return {
    chunk: { name, start, size },
    next: start + size + (size % 2),
  };
}

function chunksIn(bytes: Uint8Array): Chunk[] | null {
  const chunks: Chunk[] = [];
  for (let offset = 12; offset < bytes.length;) {
    const parsed = chunkAt(bytes, offset);
    if (!parsed) return null;
    chunks.push(parsed.chunk);
    offset = parsed.next;
  }
  const last = chunks.at(-1);
  return last && last.start + last.size + (last.size % 2) === bytes.length
    ? chunks
    : null;
}

function riffChunks(bytes: Uint8Array): Chunk[] | null {
  if (bytes.length < 30) return null;
  if (ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") {
    return null;
  }
  if (uint32(bytes, 4) !== bytes.length - 8) return null;
  return chunksIn(bytes);
}

function validLossyFrameTag(tag: number, chunkSize: number): boolean {
  const partitionSize = tag >>> 5;
  return (
    (tag & 1) === 0 &&
    ((tag >>> 1) & 7) <= 3 &&
    (tag & 0x10) !== 0 &&
    partitionSize > 0 &&
    partitionSize <= chunkSize - 10
  );
}

function hasLossyStartCode(bytes: Uint8Array, at: number): boolean {
  return bytes[at] === 0x9d && bytes[at + 1] === 0x01 && bytes[at + 2] === 0x2a;
}

function lossyDimensions(bytes: Uint8Array, chunk: Chunk): Dimensions | null {
  if (chunk.size < 11) return null;
  const frame = chunk.start;
  const tag =
    bytes[frame]! | (bytes[frame + 1]! << 8) | (bytes[frame + 2]! << 16);
  if (!validLossyFrameTag(tag, chunk.size)) return null;
  if (!hasLossyStartCode(bytes, frame + 3)) return null;
  const width = (bytes[frame + 6]! | (bytes[frame + 7]! << 8)) & 0x3fff;
  const height = (bytes[frame + 8]! | (bytes[frame + 9]! << 8)) & 0x3fff;
  return width > 0 && height > 0 ? { width, height } : null;
}

function losslessDimensions(
  bytes: Uint8Array,
  chunk: Chunk,
): Dimensions | null {
  if (chunk.size < 6 || bytes[chunk.start] !== 0x2f) return null;
  const bits = uint32(bytes, chunk.start + 1);
  return {
    width: (bits & 0x3fff) + 1,
    height: ((bits >>> 14) & 0x3fff) + 1,
  };
}

function extendedDimensions(
  bytes: Uint8Array,
  chunk: Chunk,
): Dimensions | null {
  if (chunk.size < 10) return null;
  return {
    width:
      1 +
      (bytes[chunk.start + 4]! |
        (bytes[chunk.start + 5]! << 8) |
        (bytes[chunk.start + 6]! << 16)),
    height:
      1 +
      (bytes[chunk.start + 7]! |
        (bytes[chunk.start + 8]! << 8) |
        (bytes[chunk.start + 9]! << 16)),
  };
}

/** Dimensions from a framed WebP image chunk; the compressed image isn't decoded. */
export function webpDimensions(bytes: Uint8Array): Dimensions | null {
  const chunks = riffChunks(bytes);
  if (!chunks) return null;
  const extended = chunks[0]?.name === "VP8X" ? chunks[0] : null;
  const image = chunks.find(
    (chunk) => chunk.name === "VP8 " || chunk.name === "VP8L",
  );
  if (!image || (!extended && chunks[0]?.name !== image.name)) return null;
  const size =
    image.name === "VP8 "
      ? lossyDimensions(bytes, image)
      : losslessDimensions(bytes, image);
  if (!size) return null;
  if (!extended) return size;
  const extendedSize = extendedDimensions(bytes, extended);
  if (!extendedSize) return null;
  return size.width === extendedSize.width &&
    size.height === extendedSize.height
    ? size
    : null;
}
