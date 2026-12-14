/**
 * One-time chunked import of the frozen `seedArtwork` array into D1
 * `artwork_catalogue_assets` (`source = 'seed'`) (#5924).
 *
 * Usage:
 *   bun scripts/artwork-seed-to-d1.ts --local
 *   bun scripts/artwork-seed-to-d1.ts --remote
 *   bun scripts/artwork-seed-to-d1.ts --sqlite path/to/db.sqlite
 *   bun scripts/artwork-seed-to-d1.ts --dry-run
 *
 * Safe to re-run:
 * - Every INSERT uses `ON CONFLICT(asset_id) DO NOTHING` and guards on
 *   `seed_imported = 0`, so partial runs resume cleanly and already-deleted
 *   seed entries are never resurrected once `seed_imported = 1`.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FROZEN_SEED_COUNT,
  seedArtwork,
} from "../packages/adventure-artwork-engine/src/catalogue/seed";
import type { ArtworkAsset } from "../packages/adventure-artwork-engine/src/catalogue";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKER_DIR = join(root, "apps/workers/oracle-proxy");
const D1_DATABASE = "codex-answer-aggregates";
export const DEFAULT_CHUNK_SIZE = 25;

const sqlStr = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** Renders SQLite-safe chunk scripts plus a finalise script setting `seed_imported = 1`. */
export function buildSeedImportSqlChunks(
  assets: readonly ArtworkAsset[] = seedArtwork,
  options: { chunkSize?: number; at?: string; importedBy?: string } = {},
): { insertChunks: string[]; finalizeSql: string } {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new Error("Invalid chunk size");
  }
  const at = options.at ?? new Date().toISOString();
  const importedBy = options.importedBy ?? "seed-import";
  const insertChunks: string[] = [];

  for (let i = 0; i < assets.length; i += chunkSize) {
    const slice = assets.slice(i, i + chunkSize);
    const statements = slice.map(
      (asset) =>
        `INSERT INTO artwork_catalogue_assets (asset_id, asset_version, asset, source, revision, updated_at, updated_by)\n` +
        `SELECT ${sqlStr(asset.id)}, ${asset.version}, ${sqlStr(JSON.stringify(asset))}, 'seed', 1, ${sqlStr(at)}, ${sqlStr(importedBy)}\n` +
        `WHERE COALESCE((SELECT value FROM artwork_vocabulary_meta WHERE key = 'seed_imported'), 0) = 0\n` +
        `ON CONFLICT(asset_id) DO NOTHING;`,
    );
    insertChunks.push(statements.join("\n"));
  }

  const finalizeSql = [
    `UPDATE artwork_vocabulary_meta SET value = 1 WHERE key = 'seed_imported' AND value = 0;`,
    `UPDATE artwork_vocabulary_meta SET value = value + 1 WHERE key = 'draft_revision' AND changes() > 0;`,
  ].join("\n");

  return { insertChunks, finalizeSql };
}

export interface SqliteLike {
  exec(sql: string): unknown;
  prepare(sql: string): { get(...args: unknown[]): unknown };
}

export interface SeedImportResult {
  alreadyImported: boolean;
  inserted: number;
  totalSeedRows: number;
  chunksExecuted: number;
}

/** Executes the exact chunked SQL scripts against a SQLite-compatible handle. */
export function importSeedArtworkToSqlite(
  sqlite: SqliteLike,
  assets: readonly ArtworkAsset[] = seedArtwork,
  options: { chunkSize?: number; at?: string; importedBy?: string } = {},
): SeedImportResult {
  const flagRow = sqlite
    .prepare(
      "SELECT value FROM artwork_vocabulary_meta WHERE key = 'seed_imported'",
    )
    .get() as { value?: number } | undefined;
  if (flagRow?.value === 1) {
    const existing = sqlite
      .prepare(
        "SELECT COUNT(*) AS count FROM artwork_catalogue_assets WHERE source = 'seed'",
      )
      .get() as { count?: number };
    return {
      alreadyImported: true,
      inserted: 0,
      totalSeedRows: existing?.count ?? 0,
      chunksExecuted: 0,
    };
  }

  const before = sqlite
    .prepare(
      "SELECT COUNT(*) AS count FROM artwork_catalogue_assets WHERE source = 'seed'",
    )
    .get() as { count?: number };
  const { insertChunks, finalizeSql } = buildSeedImportSqlChunks(
    assets,
    options,
  );
  for (const chunk of insertChunks) {
    sqlite.exec(chunk);
  }
  sqlite.exec(finalizeSql);
  const after = sqlite
    .prepare(
      "SELECT COUNT(*) AS count FROM artwork_catalogue_assets WHERE source = 'seed'",
    )
    .get() as { count?: number };

  return {
    alreadyImported: false,
    inserted: (after?.count ?? 0) - (before?.count ?? 0),
    totalSeedRows: after?.count ?? 0,
    chunksExecuted: insertChunks.length,
  };
}

export interface CliOptions {
  target: "local" | "remote" | "sqlite" | "dry-run";
  sqlitePath?: string;
  chunkSize: number;
}

const FLAG_TO_TARGET: Record<
  string,
  Exclude<CliOptions["target"], "sqlite">
> = {
  "--remote": "remote",
  "--dry-run": "dry-run",
  "--local": "local",
};

function parseChunkSize(argv: string[]): number | null {
  const chunkIndex = argv.indexOf("--chunk-size");
  if (chunkIndex < 0) return DEFAULT_CHUNK_SIZE;
  const chunkSize = Number(argv[chunkIndex + 1]);
  return Number.isInteger(chunkSize) && chunkSize >= 1 ? chunkSize : null;
}

export function parseImportArgs(argv: string[]): CliOptions | null {
  const modes = ["--local", "--remote", "--sqlite", "--dry-run"].filter((f) =>
    argv.includes(f),
  );
  const chunkSize = parseChunkSize(argv);
  if (modes.length !== 1 || chunkSize === null) return null;
  const flag = modes[0]!;
  if (flag !== "--sqlite") {
    return { target: FLAG_TO_TARGET[flag]!, chunkSize };
  }
  const sqlitePath = argv[argv.indexOf("--sqlite") + 1];
  return sqlitePath
    ? { target: "sqlite", sqlitePath: resolve(sqlitePath), chunkSize }
    : null;
}

function wranglerEnv() {
  const env = { ...process.env };
  delete env.CF_API_TOKEN;
  delete env.CLOUDFLARE_API_TOKEN;
  return env;
}

function runWranglerSql(
  sql: string,
  target: "local" | "remote",
  jsonOutput = false,
): string {
  const dir = mkdtempSync(join(tmpdir(), "artwork-seed-d1-"));
  const file = join(dir, "seed.sql");
  try {
    writeFileSync(file, sql, "utf8");
    const args = [
      "wrangler",
      "d1",
      "execute",
      D1_DATABASE,
      target === "remote" ? "--remote" : "--local",
      "--file",
      file,
      ...(jsonOutput ? ["--json"] : []),
    ];
    return execFileSync("bunx", args, {
      cwd: WORKER_DIR,
      env: wranglerEnv(),
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function readRemoteSeedImported(target: "local" | "remote"): number {
  const raw = runWranglerSql(
    "SELECT value FROM artwork_vocabulary_meta WHERE key = 'seed_imported';",
    target,
    true,
  );
  const parsed = JSON.parse(raw) as Array<{
    results?: Array<{ value?: number }>;
  }>;
  return parsed[0]?.results?.[0]?.value ?? 0;
}

async function main(argv: string[]): Promise<number> {
  const options = parseImportArgs(argv);
  if (!options) {
    console.error(
      "Usage: bun scripts/artwork-seed-to-d1.ts [--local | --remote | --sqlite <path> | --dry-run] [--chunk-size N]",
    );
    return 2;
  }
  if (seedArtwork.length !== FROZEN_SEED_COUNT) {
    console.error(
      `Expected ${FROZEN_SEED_COUNT} frozen seed entries, found ${seedArtwork.length}.`,
    );
    return 1;
  }

  const { insertChunks, finalizeSql } = buildSeedImportSqlChunks(seedArtwork, {
    chunkSize: options.chunkSize,
  });

  if (options.target === "dry-run") {
    console.log(
      `Dry run: ${seedArtwork.length} seed entries across ${insertChunks.length} chunk(s) (chunkSize=${options.chunkSize}).`,
    );
    return 0;
  }

  if (options.target === "sqlite" && options.sqlitePath) {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(options.sqlitePath);
    try {
      const result = importSeedArtworkToSqlite(db, seedArtwork, {
        chunkSize: options.chunkSize,
      });
      console.log(JSON.stringify(result));
      return 0;
    } finally {
      db.close();
    }
  }

  const target = options.target === "remote" ? "remote" : "local";
  if (readRemoteSeedImported(target) === 1) {
    console.log(
      `D1 (${target}) already has seed_imported = 1; skipping without changes.`,
    );
    return 0;
  }

  for (let i = 0; i < insertChunks.length; i++) {
    console.log(
      `Executing seed chunk ${i + 1}/${insertChunks.length} on D1 (${target})...`,
    );
    runWranglerSql(insertChunks[i]!, target);
  }
  runWranglerSql(finalizeSql, target);
  console.log(
    `Imported ${seedArtwork.length} seed entries into D1 (${target}) and set seed_imported = 1.`,
  );
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
