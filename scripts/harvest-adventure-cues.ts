#!/usr/bin/env bun
/** Read-only local diagnostic snapshot extraction. */
import { readFile, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  buildArtworkCatalogueReadiness,
  parseCatalogue,
  type ReadyArtworkCatalogue,
} from "../packages/adventure-artwork-engine/src/catalogue";
import {
  ARTWORK_GENRES,
  type ArtworkCatalogueGenre,
} from "../packages/adventure-artwork-engine/src/genres";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import type { ArtworkCatalogueReadiness } from "../apps/web/src/lib/services/adventure/artwork/catalogue-service";
import { replayDiagnosticSnapshot } from "../apps/web/src/lib/services/adventure/artwork/artwork-diagnostic-replay";
import { artworkThemeForGenre } from "../apps/web/src/lib/services/adventure/artwork/artwork-resolver";

type ReadyCatalogue = Extract<ArtworkCatalogueReadiness, { status: "ready" }>;

const isKnownGenre = (genre: unknown): genre is ArtworkCatalogueGenre =>
  typeof genre === "string" &&
  (ARTWORK_GENRES as readonly string[]).includes(genre);

export const harvestSnapshot = replayDiagnosticSnapshot;

const MAX_INPUT_BYTES = 32 * 1024 * 1024;

const HELP = `Usage:
  bun scripts/harvest-adventure-cues.ts [--catalogue assets.json] [--theme theme-id | --genre genre] <full-snapshot.json> [...]

Full diagnostic snapshots with versioned artwork context produce the same
reviewable public payloads as the live resolver. Older full snapshots with an
explicit theme/genre provide candidate previews only; deltas need a full copy.
--catalogue accepts a validated public asset array (default: checked-in seed).
Offline only. No AI, network or POST requests.
`;

async function readArtworkJson(file: string): Promise<unknown> {
  const metadata = await stat(file);
  if (!metadata.isFile() || metadata.size > MAX_INPUT_BYTES) {
    throw new Error("Invalid input file or too large");
  }
  return JSON.parse(await readFile(file, "utf8"));
}

async function loadArtworkCatalogue(file?: string) {
  const assets = parseCatalogue(
    file ? await readArtworkJson(file) : seedArtwork,
  );
  const catalogue: ReadyArtworkCatalogue =
    await buildArtworkCatalogueReadiness(assets);
  return { assets, catalogue };
}

function themeForGenre(genre?: string): string | undefined {
  if (genre === undefined) return undefined;
  if (!isKnownGenre(genre)) throw new Error("Unsupported explicit genre");
  return artworkThemeForGenre[genre];
}

function explicitTheme(theme?: string, genre?: string): string | undefined {
  if (theme !== undefined && genre !== undefined)
    throw new Error("Choose theme or genre");
  return theme ?? themeForGenre(genre);
}

function parseOptions(args: readonly string[]) {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: {
      help: { type: "boolean", short: "h" },
      catalogue: { type: "string" },
      theme: { type: "string" },
      genre: { type: "string" },
    },
    allowPositionals: true,
  });
  if (values.help) return { help: true as const };
  if (!positionals.length) throw new Error("Missing input files");
  const theme = explicitTheme(values.theme, values.genre);
  return {
    help: false as const,
    files: positionals,
    catalogueFile: values.catalogue,
    theme,
  };
}

async function readSnapshot(file: string): Promise<unknown> {
  try {
    return await readArtworkJson(file);
  } catch {
    return null;
  }
}

async function reportSnapshots(
  files: readonly string[],
  assets: readonly ArtworkAsset[],
  catalogue: ReadyCatalogue,
  theme?: string,
) {
  const reports = [];
  for (const file of files)
    reports.push(
      harvestSnapshot(await readSnapshot(file), assets, catalogue, theme),
    );
  return { catalogueVersion: catalogue.catalogueVersion, reports };
}

async function main(args: readonly string[]) {
  const options = parseOptions(args);
  if (options.help) {
    console.log(HELP);
    return;
  }
  const { assets, catalogue } = await loadArtworkCatalogue(
    options.catalogueFile,
  );
  const report = await reportSnapshots(
    options.files,
    assets,
    catalogue,
    options.theme,
  );
  console.log(JSON.stringify(report, null, 2));
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch {
    // Do not echo filenames, raw JSON, paths, flags or private input text.
    console.error(
      "Unable to inspect artwork snapshot. Check the input format and arguments.\n" +
        HELP,
    );
    process.exitCode = 1;
  }
}
