import { readFile, stat } from "node:fs/promises";
import { parseCatalogue } from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import { readyArtworkCatalogue } from "../packages/adventure-artwork-engine/src/demand-telemetry";
import {
  parseDemandExport,
  parseDemandReplayExport,
  type ReplayVocabularies,
} from "../packages/adventure-artwork-engine/src/demand-replay";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  parseArtworkVocabulary,
} from "../packages/adventure-artwork-engine/src/vocabulary";

const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const MAX_REPLAY_ROWS = 10_000;

export async function readArtworkJson(file: string): Promise<unknown> {
  const metadata = await stat(file);
  if (!metadata.isFile() || metadata.size > MAX_INPUT_BYTES)
    throw new Error("Invalid input file or too large");
  return JSON.parse(await readFile(file, "utf8"));
}

export async function readArtworkDemandRows(
  files: readonly string[],
): Promise<unknown[]> {
  const rows: unknown[] = [];
  for (const file of files) {
    const items = parseDemandReplayExport(await readArtworkJson(file));
    if (rows.length + items.length > MAX_REPLAY_ROWS)
      throw new Error("Replay input exceeds row limit");
    rows.push(...items);
  }
  return rows;
}

function identitySelectionForFiles(
  fileCount: number,
  singleIdentityDemand: unknown,
  sawIdentityDemand: boolean,
): { identityDemand?: unknown; identityDemandWarning?: string } {
  if (!sawIdentityDemand) return {};
  if (fileCount > 1) {
    return {
      identityDemandWarning:
        "Multiple demand exports supplied; identityDemand is omitted to prevent double-counting overlapping 180-day UTC snapshots.",
    };
  }
  return { identityDemand: singleIdentityDemand };
}

export async function readArtworkDemandExport(
  files: readonly string[],
): Promise<{
  rows: unknown[];
  identityDemand?: unknown;
  identityDemandWarning?: string;
}> {
  const rows: unknown[] = [];
  let singleIdentityDemand: unknown;
  let sawIdentityDemand = false;
  for (const file of files) {
    const parsed = parseDemandExport(await readArtworkJson(file));
    if (rows.length + parsed.items.length > MAX_REPLAY_ROWS) {
      throw new Error("Replay input exceeds row limit");
    }
    rows.push(...parsed.items);
    if (parsed.identityDemand !== undefined) {
      sawIdentityDemand = true;
      singleIdentityDemand = parsed.identityDemand;
    }
  }
  return {
    rows,
    ...identitySelectionForFiles(
      files.length,
      singleIdentityDemand,
      sawIdentityDemand,
    ),
  };
}

export async function loadArtworkCatalogue(file?: string) {
  const assets = parseCatalogue(
    file ? await readArtworkJson(file) : seedArtwork,
  );
  const catalogue = await readyArtworkCatalogue(assets);
  if (catalogue.status !== "ready") throw new Error("Catalogue unavailable");
  return { assets, catalogue };
}

/** Reviewed vocabulary documents, validated like the Worker validates them. */
export async function loadArtworkVocabularies(
  files: readonly string[],
): Promise<ReplayVocabularies> {
  const vocabularies = new Map<
    string,
    ReturnType<typeof compileArtworkVocabulary>
  >();
  for (const file of files) {
    const parsed = await parseArtworkVocabulary(await readArtworkJson(file), {
      baseline: BUNDLED_ARTWORK_VOCABULARY,
    });
    if (!parsed.ok) throw new Error("Invalid vocabulary document");
    vocabularies.set(
      parsed.document.fingerprint,
      compileArtworkVocabulary(parsed.document),
    );
  }
  return vocabularies;
}
