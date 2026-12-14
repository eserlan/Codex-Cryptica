import { expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join, resolve } from "node:path";
import {
  FROZEN_SEED_COUNT,
  seedArtwork,
} from "../packages/adventure-artwork-engine/src/catalogue/seed";
import {
  buildSeedImportSqlChunks,
  importSeedArtworkToSqlite,
  parseImportArgs,
} from "./artwork-seed-to-d1";

const MIGRATIONS_DIR = resolve(
  import.meta.dir,
  "../apps/workers/oracle-proxy/migrations",
);

function createMigratedDb() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of [
    "0008_artwork_vocabulary_admin.sql",
    "0009_artwork_catalogue_assets.sql",
    "0010_artwork_catalogue_source.sql",
  ]) {
    sqlite.exec(readFileSync(join(MIGRATIONS_DIR, name), "utf8"));
  }
  return sqlite;
}

it("imports all 138 seedArtwork rows as source='seed' and sets seed_imported=1", () => {
  const db = createMigratedDb();
  const result = importSeedArtworkToSqlite(db, seedArtwork, {
    chunkSize: 25,
    at: "2026-12-10T00:00:00.000Z",
  });
  expect(result).toEqual({
    alreadyImported: false,
    inserted: FROZEN_SEED_COUNT,
    totalSeedRows: FROZEN_SEED_COUNT,
    chunksExecuted: 6,
  });
  const countRow = db
    .prepare(
      "SELECT COUNT(*) AS n FROM artwork_catalogue_assets WHERE source = 'seed'",
    )
    .get() as { n: number };
  expect(countRow.n).toBe(138);
  expect(
    db
      .prepare(
        "SELECT value FROM artwork_vocabulary_meta WHERE key = 'seed_imported'",
      )
      .get(),
  ).toEqual({ value: 1 });
  expect(
    db
      .prepare(
        "SELECT value FROM artwork_vocabulary_meta WHERE key = 'draft_revision'",
      )
      .get(),
  ).toEqual({ value: 1 });
});

it("is idempotent on repeat runs and never resurrects deleted seed entries once seed_imported=1", () => {
  const db = createMigratedDb();
  importSeedArtworkToSqlite(db, seedArtwork, { chunkSize: 50 });

  // Delete one seed entry as an admin operator would after import.
  const deletedId = seedArtwork[0]!.id;
  db.prepare("DELETE FROM artwork_catalogue_assets WHERE asset_id = ?").run(
    deletedId,
  );

  // Repeat via helper -> no-op.
  const repeat = importSeedArtworkToSqlite(db, seedArtwork);
  expect(repeat).toEqual({
    alreadyImported: true,
    inserted: 0,
    totalSeedRows: 137,
    chunksExecuted: 0,
  });

  // Even running raw SQL chunks directly cannot resurrect the deleted seed row.
  const { insertChunks, finalizeSql } = buildSeedImportSqlChunks(seedArtwork);
  for (const chunk of insertChunks) db.exec(chunk);
  db.exec(finalizeSql);

  const countRow = db
    .prepare("SELECT COUNT(*) AS n FROM artwork_catalogue_assets")
    .get() as { n: number };
  expect(countRow.n).toBe(137);
  expect(
    db
      .prepare(
        "SELECT asset_id FROM artwork_catalogue_assets WHERE asset_id = ?",
      )
      .get(deletedId),
  ).toBeUndefined();
});

it("completes a partial pre-import run without duplicating existing rows", () => {
  const db = createMigratedDb();
  const { insertChunks } = buildSeedImportSqlChunks(seedArtwork, {
    chunkSize: 30,
  });
  // Simulate partial interruption after chunk 1 (seed_imported is still 0).
  db.exec(insertChunks[0]!);
  const partialCount = db
    .prepare("SELECT COUNT(*) AS n FROM artwork_catalogue_assets")
    .get() as { n: number };
  expect(partialCount.n).toBe(30);

  const finished = importSeedArtworkToSqlite(db, seedArtwork, {
    chunkSize: 30,
  });
  expect(finished).toEqual({
    alreadyImported: false,
    inserted: 108,
    totalSeedRows: 138,
    chunksExecuted: 5,
  });
});

it("parses CLI flags safely", () => {
  expect(parseImportArgs(["--local"])).toEqual({
    target: "local",
    chunkSize: 25,
  });
  expect(parseImportArgs(["--remote", "--chunk-size", "40"])).toEqual({
    target: "remote",
    chunkSize: 40,
  });
  expect(parseImportArgs(["--dry-run"])?.target).toBe("dry-run");
  expect(parseImportArgs([])).toBeNull();
  expect(parseImportArgs(["--local", "--remote"])).toBeNull();
  expect(parseImportArgs(["--sqlite"])).toBeNull();
});
