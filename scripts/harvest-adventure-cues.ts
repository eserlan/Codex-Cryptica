#!/usr/bin/env bun
/** Read-only diagnostic extraction and anonymous demand replay. */
import { readFile, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  parseCatalogue,
  type ArtworkAsset,
} from "../packages/adventure-artwork-engine/src/catalogue";
import {
  readyArtworkCatalogue,
  isDemandGenre,
} from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import {
  parseDemandReplayExport,
  replayArtworkDemand,
} from "../packages/adventure-artwork-engine/src/demand-replay";
import type { ReadyArtworkCatalogue } from "../packages/adventure-artwork-engine/src/demand-payload";
import { replayDiagnosticSnapshot } from "../apps/web/src/lib/services/adventure/artwork/artwork-diagnostic-replay";

import { artworkThemeForGenre } from "../apps/web/src/lib/services/adventure/artwork/artwork-resolver";

export const harvestSnapshot = replayDiagnosticSnapshot;

const HELP = `Usage:
  bun scripts/harvest-adventure-cues.ts [--catalogue assets.json] [--theme theme-id | --genre genre] <full-snapshot.json> [...]
  bun scripts/harvest-adventure-cues.ts --replay [--catalogue assets.json] <anonymous-demand-export.json> [...]

Full diagnostic snapshots with versioned artwork context produce the same
reviewable public payloads as the live resolver. Older full snapshots with an
explicit theme/genre provide candidate previews only; deltas need a full copy.
--catalogue accepts a validated public asset array (default: checked-in seed).
--replay reads anonymous GET /api/artwork-demand exports (items). Original
outcomes and counts stay separate from current direct candidates; duplicate
signatures are not counted twice. Scene fallback and private choices cannot be
reconstructed from anonymous cues.
Offline only. No AI, network or POST requests. The old --post option is unsafe
because historical writes increase live counters and cannot be made idempotent.
`;

const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_REPLAY_ROWS = 10_000;
async function readJson(file: string): Promise<unknown> {
  const metadata = await stat(file);
  if (!metadata.isFile() || metadata.size > MAX_INPUT_BYTES)
    throw new Error("Invalid input file or too large");
  return JSON.parse(await readFile(file, "utf8"));
}

function themeForGenre(genre?: string): string | undefined {
  if (genre === undefined) return undefined;
  if (!isDemandGenre(genre)) throw new Error("Unsupported explicit genre");
  return artworkThemeForGenre[genre];
}

function explicitTheme(theme?: string, genre?: string): string | undefined {
  if (theme !== undefined && genre !== undefined)
    throw new Error("Choose theme or genre");
  return theme ?? themeForGenre(genre);
}

function validateMode(replay: boolean, theme: string | undefined) {
  if (replay && theme !== undefined)
    throw new Error("Replay uses the historic row's genre");
}

function parseOptions(args: readonly string[]) {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: {
      help: { type: "boolean", short: "h" },
      replay: { type: "boolean" },
      catalogue: { type: "string" },
      theme: { type: "string" },
      genre: { type: "string" },
    },
    allowPositionals: true,
  });
  if (values.help) return { help: true as const };
  if (!positionals.length) throw new Error("Missing input files");
  const theme = explicitTheme(values.theme, values.genre);
  validateMode(!!values.replay, theme);
  return {
    help: false as const,
    files: positionals,
    replay: !!values.replay,
    catalogueFile: values.catalogue,
    theme,
  };
}

async function readReplayRows(files: readonly string[]): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (const file of files) {
    const items = parseDemandReplayExport(await readJson(file));
    if (rows.length + items.length > MAX_REPLAY_ROWS)
      throw new Error("Replay input exceeds row limit");
    rows.push(...items);
  }
  return rows;
}

async function readSnapshot(file: string): Promise<unknown> {
  try {
    return await readJson(file);
  } catch {
    return null;
  }
}

async function reportSnapshots(
  files: readonly string[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
  theme?: string,
) {
  const reports = [];
  for (const file of files)
    reports.push(
      harvestSnapshot(await readSnapshot(file), assets, catalogue, theme),
    );
  return { catalogueVersion: catalogue.catalogueVersion, reports };
}

async function reportHistorical(
  files: readonly string[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyArtworkCatalogue,
) {
  const rows = await readReplayRows(files);
  return replayArtworkDemand(
    rows,
    assets,
    catalogue,
    new Set(seedArtwork.map((asset) => asset.id)),
  );
}

async function loadCatalogue(file?: string) {
  const assets = parseCatalogue(file ? await readJson(file) : seedArtwork);
  const catalogue = await readyArtworkCatalogue(assets);
  if (catalogue.status !== "ready") throw new Error("Catalogue unavailable");
  return { assets, catalogue };
}

async function main(args: readonly string[]) {
  const options = parseOptions(args);
  if (options.help) {
    console.log(HELP);
    return;
  }
  const { assets, catalogue } = await loadCatalogue(options.catalogueFile);
  const report = options.replay
    ? await reportHistorical(options.files, assets, catalogue)
    : await reportSnapshots(options.files, assets, catalogue, options.theme);
  console.log(JSON.stringify(report, null, 2));
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch {
    // Do not echo filenames, raw JSON, paths, flags or private input text.
    console.error(
      "Unable to replay artwork. Check the input format and arguments.\n" +
        HELP,
    );
    process.exitCode = 1;
  }
}
