import { readFile, stat } from "node:fs/promises";
import { parseCatalogue } from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import { readyArtworkCatalogue } from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { parseDemandReplayExport } from "../packages/adventure-artwork-engine/src/demand-replay";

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

export async function loadArtworkCatalogue(file?: string) {
  const assets = parseCatalogue(
    file ? await readArtworkJson(file) : seedArtwork,
  );
  const catalogue = await readyArtworkCatalogue(assets);
  if (catalogue.status !== "ready") throw new Error("Catalogue unavailable");
  return { assets, catalogue };
}
