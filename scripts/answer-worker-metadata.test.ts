import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  DEFAULT_WORKER_INDEX_PATH,
  listMetadataFiles,
  renderWorkerMetadataIndex,
  writeWorkerMetadataIndex,
} from "./answer-worker-metadata";

describe("answer-worker-metadata", () => {
  let tmpDir: string;
  let metadataDir: string;
  let outPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "answer-worker-"));
    metadataDir = path.join(tmpDir, "metadata");
    fs.mkdirSync(metadataDir);
    outPath = path.join(tmpDir, "discover-metadata.worker.ts");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("imports every metadata module by name, in ASCII order", () => {
    const output = renderWorkerMetadataIndex(["b-answer.ts", "a-answer.ts"]);

    expect(output).toContain(
      'import * as m0 from "./pages/metadata/a-answer";',
    );
    expect(output).toContain(
      'import * as m1 from "./pages/metadata/b-answer";',
    );
    expect(output).toContain(
      'const fileNames = [\n  "a-answer.ts",\n  "b-answer.ts",\n];',
    );
    expect(output).toContain("= [\n  m0,\n  m1,\n];");
    // The Pages Function bundle must never pull in Node-only modules.
    expect(output).not.toMatch(/node:|import\.meta\.glob/);
  });

  it("skips tests, specs, non-TS files and directories", () => {
    for (const name of ["a.ts", "a.test.ts", "a.spec.ts", "notes.md"]) {
      fs.writeFileSync(path.join(metadataDir, name), "");
    }
    fs.mkdirSync(path.join(metadataDir, "nested.ts"));

    expect(listMetadataFiles(metadataDir)).toEqual(["a.ts"]);
  });

  it("writes once, then reports no change when nothing was added", () => {
    fs.writeFileSync(path.join(metadataDir, "a.ts"), "");

    expect(writeWorkerMetadataIndex(metadataDir, outPath)).toEqual({
      changed: true,
      count: 1,
    });
    expect(writeWorkerMetadataIndex(metadataDir, outPath)).toEqual({
      changed: false,
      count: 1,
    });

    fs.writeFileSync(path.join(metadataDir, "b.ts"), "");
    expect(writeWorkerMetadataIndex(metadataDir, outPath).changed).toBe(true);
    expect(fs.readFileSync(outPath, "utf8")).toContain(
      'import * as m1 from "./pages/metadata/b";',
    );
  });

  it("fails when the metadata directory is missing", () => {
    expect(() =>
      writeWorkerMetadataIndex(path.join(tmpDir, "missing"), outPath),
    ).toThrow();
    expect(fs.existsSync(outPath)).toBe(false);
  });

  it("matches the committed worker index (run `bun sync:answers` if this fails)", () => {
    expect(fs.readFileSync(DEFAULT_WORKER_INDEX_PATH, "utf8")).toBe(
      renderWorkerMetadataIndex(listMetadataFiles()),
    );
  });
});
