import { afterEach, describe, expect, it, vi } from "vitest";
import { compressSync, decompressSync, strFromU8, strToU8 } from "fflate";
import { SearchEngine } from "../src";
import { compressIndex } from "../src/index-compression";

const text = JSON.stringify({ terms: Array(200).fill("crimson duke") });

const nativeStream = globalThis.CompressionStream;

function replaceNativeStream(value: unknown) {
  (globalThis as any).CompressionStream = value;
}

/** Records the formats requested from the real native compression. */
function watchNativeStream() {
  const requested = vi.fn();
  replaceNativeStream(
    class {
      constructor(format: CompressionFormat) {
        requested(format);
        return new nativeStream(format);
      }
    },
  );
  return requested;
}

describe("index compression", () => {
  afterEach(() => {
    replaceNativeStream(nativeStream);
  });

  it("uses native compression and stays readable by fflate", async () => {
    const native = watchNativeStream();

    const compressed = await compressIndex(strToU8(text));

    expect(native).toHaveBeenCalledWith("gzip");
    expect(compressed.byteLength).toBeLessThan(text.length);
    expect(strFromU8(decompressSync(compressed))).toBe(text);
  });

  it("falls back to fflate when native compression is missing", async () => {
    replaceNativeStream(undefined);

    const compressed = await compressIndex(strToU8(text));

    expect(strFromU8(decompressSync(compressed))).toBe(text);
  });

  it("falls back to fflate when native compression fails", async () => {
    replaceNativeStream(
      class {
        constructor() {
          throw new Error("unsupported");
        }
      },
    );

    const compressed = await compressIndex(strToU8(text));

    expect(strFromU8(decompressSync(compressed))).toBe(text);
  });

  it("saves natively and restores an index saved with fflate", async () => {
    const source = new SearchEngine();
    await source.add({
      id: "duke",
      title: "Crimson Duke",
      content: "",
      type: "note",
      path: "duke.md",
      updatedAt: 0,
    });
    const native = watchNativeStream();
    const current = await source.exportIndexCompressed();
    expect(native).toHaveBeenCalledWith("gzip");
    const old = compressSync(decompressSync(current.data));

    const target = new SearchEngine();
    await target.importIndexCompressed({ ...current, data: old });

    expect(await target.search("crimson")).toHaveLength(1);
  });
});
