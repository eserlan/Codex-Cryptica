/**
 * Keeps `RELEASED_DEMAND_VERSIONS` in step with what production runs.
 *
 *   bun scripts/artwork-demand-versions.ts --check --ref origin/main
 *   bun scripts/artwork-demand-versions.ts --write --ref origin/main
 *
 * The pair is read from the artwork engine at `--ref` (or `--engine <dir>`):
 * its `ARTWORK_MATCHER_VERSION` and the fingerprint of its bundled seed.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  MAX_RELEASED_DEMAND_VERSIONS,
  RELEASED_DEMAND_VERSIONS,
  withReleasedDemandVersion,
  type DemandVersionPair,
} from "../packages/adventure-artwork-engine/src/demand-versions";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LIST_FILE = join(
  root,
  "packages/adventure-artwork-engine/src/demand-versions.ts",
);
const ENGINE_PATH = "packages/adventure-artwork-engine";

const same = (a: DemandVersionPair, b: DemandVersionPair) =>
  a.matcherVersion === b.matcherVersion &&
  a.catalogueVersion === b.catalogueVersion;

/** Reads the pair a copy of the artwork engine would send and accept. */
export async function readEnginePair(
  engineDir: string,
): Promise<DemandVersionPair> {
  const telemetry = await import(
    pathToFileURL(join(engineDir, "src/demand-telemetry.ts")).href
  );
  const seed = await import(
    pathToFileURL(join(engineDir, "src/catalogue/seed.ts")).href
  );
  const catalogue = await import(
    pathToFileURL(join(engineDir, "src/catalogue.ts")).href
  );
  // `validateDemandCatalogue` does not exist in older refs; this is the same
  // two steps, so any ref (including production's) can be read.
  const ready = await telemetry.readyArtworkCatalogue(
    catalogue.parseCatalogue(seed.seedArtwork),
  );
  if (ready.status !== "ready") throw Error("Catalogue unavailable");
  return {
    matcherVersion: telemetry.ARTWORK_MATCHER_VERSION,
    catalogueVersion: ready.catalogueVersion,
  };
}

export function checkReleasedPair(
  pair: DemandVersionPair,
  released: readonly DemandVersionPair[],
  ref: string,
  current?: DemandVersionPair,
): { ok: true } | { ok: false; message: string } {
  if (
    (current && same(current, pair)) ||
    released.some((entry) => same(entry, pair))
  )
    return { ok: true };
  return {
    ok: false,
    message:
      `${ref} runs matcher ${pair.matcherVersion} with catalogue ` +
      `${pair.catalogueVersion}, which RELEASED_DEMAND_VERSIONS does not list. ` +
      "Production reports using it would be rejected once this Worker deploys.\n" +
      "Fix: run `bun scripts/artwork-demand-versions.ts --write --ref " +
      `${ref}\` and commit packages/adventure-artwork-engine/src/demand-versions.ts.`,
  };
}

export function renderReleasedList(pairs: readonly DemandVersionPair[]) {
  if (pairs.length === 0)
    return "export const RELEASED_DEMAND_VERSIONS: readonly DemandVersionPair[] = [];";
  const rows = pairs.map(
    (p) =>
      `  { matcherVersion: ${p.matcherVersion}, catalogueVersion: "${p.catalogueVersion}" },`,
  );
  return `export const RELEASED_DEMAND_VERSIONS: readonly DemandVersionPair[] = [\n${rows.join("\n")}\n];`;
}

export function rewriteReleasedList(
  source: string,
  pairs: readonly DemandVersionPair[],
) {
  const pattern =
    /export const RELEASED_DEMAND_VERSIONS: readonly DemandVersionPair\[\] =\s*\[[^\]]*\];/;
  if (!pattern.test(source)) throw Error("RELEASED_DEMAND_VERSIONS not found");
  return source.replace(pattern, renderReleasedList(pairs));
}

function pairFromRef(ref: string): Promise<DemandVersionPair> {
  const temp = mkdtempSync(join(root, ".artwork-demand-versions-"));
  try {
    const archive = execFileSync(
      "git",
      ["archive", "--format=tar", ref, ENGINE_PATH],
      { cwd: root, maxBuffer: 256 * 1024 * 1024 },
    );
    execFileSync("tar", ["-x", "-C", temp], { input: archive });
    return readEnginePair(join(temp, ENGINE_PATH));
  } finally {
    // Imports are done once the promise settles for the caller; remove lazily.
    process.once("exit", () => rmSync(temp, { recursive: true, force: true }));
  }
}

export interface CliOptions {
  mode: "check" | "write";
  ref: string;
  engine?: string;
}

/** Returns null unless exactly one of --check and --write is given. */
export function parseCliArgs(argv: string[]): CliOptions | null {
  const flag = (name: string) => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const write = argv.includes("--write");
  if (write === argv.includes("--check")) return null;
  return {
    mode: write ? "write" : "check",
    ref: flag("--ref") ?? "origin/main",
    engine: flag("--engine"),
  };
}

export function recordReleasedPair(pair: DemandVersionPair) {
  const next = withReleasedDemandVersion(RELEASED_DEMAND_VERSIONS, pair);
  writeFileSync(
    LIST_FILE,
    rewriteReleasedList(readFileSync(LIST_FILE, "utf8"), next),
  );
  return `Recorded ${pair.matcherVersion}:${pair.catalogueVersion} (keeping the newest ${MAX_RELEASED_DEMAND_VERSIONS}).`;
}

async function verifyPair(
  pair: DemandVersionPair,
  ref: string,
): Promise<number> {
  const current = await readEnginePair(join(root, ENGINE_PATH));
  const result = checkReleasedPair(
    pair,
    RELEASED_DEMAND_VERSIONS,
    ref,
    current,
  );
  if (result.ok)
    console.log(`Released pair ${pair.matcherVersion} is recorded.`);
  else console.error(result.message);
  return result.ok ? 0 : 1;
}

async function main(argv: string[]) {
  const options = parseCliArgs(argv);
  if (!options) {
    console.error("Pass exactly one of --check or --write.");
    return 2;
  }
  const pair = options.engine
    ? await readEnginePair(resolve(options.engine))
    : await pairFromRef(options.ref);
  if (options.mode === "write") {
    console.log(recordReleasedPair(pair));
    return 0;
  }
  return verifyPair(pair, options.ref);
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
