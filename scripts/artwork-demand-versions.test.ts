import { afterEach, expect, it } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkReleasedPair,
  parseCliArgs,
  readEnginePair,
  renderReleasedList,
  rewriteReleasedList,
} from "./artwork-demand-versions";

const pair = (matcherVersion: number, c = "a") => ({
  matcherVersion,
  catalogueVersion: c.repeat(64),
});
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })),
  );
});

it("reads the pair from an engine directory", async () => {
  const dir = await mkdtemp(join(tmpdir(), "demand-versions-"));
  dirs.push(dir);
  await mkdir(join(dir, "src/catalogue"), { recursive: true });
  await writeFile(
    join(dir, "src/demand-telemetry.ts"),
    `export const ARTWORK_MATCHER_VERSION = 7;
     export const readyArtworkCatalogue = async (assets) => ({ status: "ready", catalogueVersion: "f".repeat(64) + assets.length });`,
  );
  await writeFile(
    join(dir, "src/catalogue.ts"),
    "export const parseCatalogue = (input) => input;",
  );
  await writeFile(
    join(dir, "src/catalogue/seed.ts"),
    "export const seedArtwork = [1, 2];",
  );
  expect(await readEnginePair(dir)).toEqual({
    matcherVersion: 7,
    catalogueVersion: "f".repeat(64) + "2",
  });
});

it("passes a recorded pair and fails an unrecorded one with the fix command", () => {
  expect(checkReleasedPair(pair(8), [pair(8)], "origin/main")).toEqual({
    ok: true,
  });
  const failed = checkReleasedPair(pair(9), [pair(8)], "origin/main");
  expect(failed.ok).toBe(false);
  if (!failed.ok) {
    expect(failed.message).toContain(
      "bun scripts/artwork-demand-versions.ts --write --ref origin/main",
    );
    expect(failed.message).toContain("matcher 9");
  }
  // A pair never matches by matcher version alone.
  expect(checkReleasedPair(pair(8, "b"), [pair(8)], "r").ok).toBe(false);
  // Passes when origin/main matches the Worker's current bundled matcher+seed pair.
  expect(
    checkReleasedPair(pair(11), [pair(8)], "origin/main", pair(11)),
  ).toEqual({
    ok: true,
  });
  expect(
    checkReleasedPair(pair(9), [pair(8)], "origin/main", pair(11)).ok,
  ).toBe(false);
});

it("rewrites only the released list in the source file", () => {
  const source = `const a = 1;\nexport const RELEASED_DEMAND_VERSIONS: readonly DemandVersionPair[] = [];\nconst b = 2;`;
  const next = rewriteReleasedList(source, [pair(8)]);
  expect(next).toContain(renderReleasedList([pair(8)]));
  expect(next.startsWith("const a = 1;")).toBe(true);
  expect(next.endsWith("const b = 2;")).toBe(true);
  expect(() => rewriteReleasedList("nothing here", [pair(8)])).toThrow();
});

it("needs exactly one of --check and --write", () => {
  expect(parseCliArgs(["--check", "--ref", "x"])).toEqual({
    mode: "check",
    ref: "x",
    engine: undefined,
  });
  expect(parseCliArgs(["--write"])?.ref).toBe("origin/main");
  expect(parseCliArgs([])).toBeNull();
  expect(parseCliArgs(["--check", "--write"])).toBeNull();
});
