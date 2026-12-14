import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { BUNDLED_ARTWORK_VOCABULARY } from "../packages/adventure-artwork-engine/src/vocabulary/bundled";
import { runGeneratorVocabCli } from "./check-generator-artwork-vocab";

const root = resolve(__dirname, "..");
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeTempFile(name: string, contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), "gen-vocab-check-"));
  tempDirs.push(dir);
  const path = join(dir, name);
  writeFileSync(path, contents, "utf8");
  return path;
}

describe("check-generator-artwork-vocab CLI", () => {
  it("passes on bundled vocabulary against the baseline ratchet and supports --json", () => {
    const plain = runGeneratorVocabCli([]);
    expect(plain.exitCode).toBe(0);
    expect(plain.stdout).toContain("Vocabulary: bundled");

    const jsonResult = runGeneratorVocabCli(["--json"]);
    expect(jsonResult.exitCode).toBe(0);
    const parsed = JSON.parse(jsonResult.stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.report.unacknowledgedMissing).toEqual([]);
  });

  it("fails with exit code 1 under --strict when bundled gaps remain", () => {
    const strict = runGeneratorVocabCli(["--strict"]);
    expect(strict.exitCode).toBe(1);
    expect(strict.stdout).toContain("Promotable");
  });

  it("checks against an exported vocabulary snapshot and allows covered baseline items", () => {
    const customDoc = {
      ...BUNDLED_ARTWORK_VOCABULARY,
      label: "staging-test",
      entries: [
        ...BUNDLED_ARTWORK_VOCABULARY.entries,
        { word: "netrunner", facets: ["specific-role"], synonyms: [] },
        { word: "aasimar", facets: ["ancestry"], synonyms: [] },
      ],
    };
    const path = writeTempFile(
      "vocab.json",
      JSON.stringify({ document: customDoc }),
    );
    const res = runGeneratorVocabCli(["--vocabulary", path, "--json"]);
    expect(res.exitCode).toBe(0);
    const parsed = JSON.parse(res.stdout);
    expect(parsed.vocabularyLabel).toBe("staging-test");
    expect(parsed.report.staleAcknowledged).toContain("role:netrunner");
    expect(parsed.report.staleAcknowledged).toContain("ancestry:aasimar");
  });

  it("exits 2 on bad flags, missing files, or invalid vocabulary JSON", () => {
    expect(runGeneratorVocabCli(["--bogus"]).exitCode).toBe(2);
    expect(runGeneratorVocabCli(["extra-arg"]).exitCode).toBe(2);
    expect(
      runGeneratorVocabCli(["--vocabulary", "/does/not/exist.json"]).exitCode,
    ).toBe(2);

    const invalid = writeTempFile("bad.json", "{ not json");
    expect(runGeneratorVocabCli(["--vocabulary", invalid]).exitCode).toBe(2);

    const badSchema = writeTempFile(
      "schema.json",
      JSON.stringify({ entries: [] }),
    );
    expect(runGeneratorVocabCli(["--vocabulary", badSchema]).exitCode).toBe(2);
  });

  it("runs cleanly via bun scripts/check-generator-artwork-vocab.ts subprocess", () => {
    const result = spawnSync(
      "bun",
      [resolve(root, "scripts/check-generator-artwork-vocab.ts")],
      { encoding: "utf8", cwd: root },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Generator artwork vocabulary audit:");
  });
});
