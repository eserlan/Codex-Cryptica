import { describe, expect, it, vi } from "vitest";
import {
  atomicWriteSource,
  STABLE_JSON_SOURCE,
} from "./staged-script-source.js";

const stableJson = new Function(`${STABLE_JSON_SOURCE}; return stableJson;`)();

describe("shared stable JSON source", () => {
  it("ignores nested object key order", () => {
    expect(stableJson({ b: { z: 1, a: 2 }, a: 3 })).toBe(
      stableJson({ a: 3, b: { a: 2, z: 1 } }),
    );
  });
  it("preserves array order and differing values", () => {
    expect(stableJson([1, 2])).not.toBe(stableJson([2, 1]));
    expect(stableJson({ a: 1 })).not.toBe(stableJson({ a: 2 }));
  });
});

describe("shared atomic file writer source", () => {
  function writer() {
    const fs = {
      writeFileSync: vi.fn(),
      renameSync: vi.fn(),
      unlinkSync: vi.fn(),
    };
    const path = {
      resolve: (s: string) => s,
      dirname: () => ".",
      basename: (s: string) => s,
      join: (...s: string[]) => s.join("/"),
    };
    const done = vi.fn();
    const run = () =>
      new Function(
        "fs",
        "path",
        "process",
        "payload",
        "done",
        atomicWriteSource("output.json", "payload", "done();"),
      )(fs, path, { pid: 1 }, { id: "test" }, done);
    return { fs, done, run };
  }
  it("writes an exclusive temporary file before renaming and reporting success", () => {
    const { fs, done, run } = writer();
    run();
    expect(fs.writeFileSync).toHaveBeenCalledWith(
      expect.stringContaining(".output.json.1."),
      '{\n  "id": "test"\n}\n',
      { flag: "wx" },
    );
    expect(fs.renameSync).toHaveBeenCalledWith(
      expect.any(String),
      "output.json",
    );
    expect(fs.writeFileSync.mock.invocationCallOrder[0]).toBeLessThan(
      fs.renameSync.mock.invocationCallOrder[0]!,
    );
    expect(done).toHaveBeenCalledOnce();
    expect(fs.unlinkSync).not.toHaveBeenCalled();
  });
  it("cleans up and rethrows a rename failure without reporting success", () => {
    const { fs, done, run } = writer();
    const error = new Error("rename failed");
    fs.renameSync.mockImplementation(() => {
      throw error;
    });
    fs.unlinkSync.mockImplementation(() => {
      throw new Error("cleanup failed");
    });
    expect(run).toThrow(error);
    expect(fs.unlinkSync).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
  });
});
