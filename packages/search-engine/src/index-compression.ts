import { compressSync } from "fflate";

/**
 * Gzips the serialised index with the browser's native compression, which is
 * faster than `fflate`. Both write gzip, so either output can be restored.
 */
export async function compressIndex(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof CompressionStream !== "undefined") {
    try {
      const stream = new Blob([bytes])
        .stream()
        .pipeThrough(new CompressionStream("gzip"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (error) {
      console.warn(
        "[SearchEngine] Native compression failed; using fflate.",
        error,
      );
    }
  }
  return compressSync(bytes);
}
