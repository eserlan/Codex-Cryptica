import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { AdminArtworkEnv } from "../admin-artwork";
import { handleAdminRoutes } from "../admin-routes";
import { Bucket } from "./r2-memory-bucket";

const TOKEN = "admin-secret";
const MIGRATIONS = [
  "0006_artwork_candidate_words.sql",
  "0008_artwork_vocabulary_admin.sql",
  "0009_artwork_catalogue_assets.sql",
  "0010_artwork_catalogue_source.sql",
  "0011_artwork_candidate_source.sql",
];

/** An R2 stand-in whose puts under a prefix can be made to fail. */
class FlakyBucket extends Bucket {
  failPrefix: string | null = null;
  override async put(
    key: string,
    body: string | Uint8Array,
    options?: Parameters<Bucket["put"]>[2],
  ) {
    if (this.failPrefix && key.startsWith(this.failPrefix))
      throw new Error("R2 unavailable");
    return super.put(key, body, options);
  }
}

/**
 * A D1 stand-in on node:sqlite. `batch` runs in one transaction and rolls back
 * if any statement throws, as D1 does.
 */
export function setup() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of MIGRATIONS)
    sqlite.exec(
      readFileSync(
        new URL(`../../migrations/${name}`, import.meta.url),
        "utf8",
      ),
    );
  const bind =
    (query: string) =>
    (...values: unknown[]) => {
      const args = values as SQLInputValue[];
      const exec = () => {
        const result = sqlite.prepare(query).run(...args);
        return { success: true, meta: { changes: Number(result.changes) } };
      };
      return {
        exec,
        run: async () => exec(),
        all: async <T>() => ({
          results: sqlite.prepare(query).all(...args) as T[],
        }),
      };
    };
  const state = { down: false };
  const db = {
    prepare: (query: string) => ({
      bind: (...values: unknown[]) => {
        if (state.down) throw new Error("D1 unavailable");
        return bind(query)(...values);
      },
    }),
    batch: async (statements: { exec: () => unknown }[]) => {
      if (state.down) throw new Error("D1 unavailable");
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.exec());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const bucket = new FlakyBucket();
  const env = {
    BUCKET: bucket,
    CLOUD_BACKUP_ADMIN_TOKEN: TOKEN,
    ANSWER_AGGREGATES: db,
  } as unknown as AdminArtworkEnv & { BUCKET: FlakyBucket };
  return { sqlite, env, bucket, state };
}

export async function call(
  env: AdminArtworkEnv,
  method: string,
  path: string,
  json?: unknown,
  options: { auth?: string; raw?: string } = {},
) {
  const url = new URL(
    `https://example.test/api/admin/artwork/vocabulary${path}`,
  );
  const response = await handleAdminRoutes(
    new Request(url, {
      method,
      headers: { Authorization: `Bearer ${options.auth ?? TOKEN}` },
      body:
        options.raw ?? (json === undefined ? undefined : JSON.stringify(json)),
    }),
    env,
    url.pathname,
  );
  const text = await response!.text();
  return { status: response!.status, body: text ? JSON.parse(text) : null };
}

export const auditEntries = (bucket: Bucket) =>
  [...bucket.store.entries()]
    .filter(([key]) => key.startsWith("moderation/audit/"))
    .map(([, value]) => JSON.parse(String(value.body)));

export const REVIEWER = "Mira Voss";
export const addScarred = (env: AdminArtworkEnv, extra: object = {}) =>
  call(env, "PUT", "/words/scarred", {
    facets: ["feature"],
    synonyms: ["scar-faced"],
    reviewer: REVIEWER,
    ...extra,
  });
const tagGuard = async (env: AdminArtworkEnv, id: string) => {
  const asset = (
    await import("@codex/adventure-artwork-engine/seed")
  ).seedArtwork.find((a) => a.id === id)!;
  return call(env, "PUT", `/tags/${id}`, {
    version: asset.version,
    primaryCues: asset.primaryCues,
    settingCues: asset.settingCues,
    moodCues: asset.moodCues,
    timeCues: asset.timeCues,
    demographicCues: (asset as any).demographicCues,
    featureCues: ["scarred"],
    excludes: asset.excludes,
    reviewer: REVIEWER,
  });
};

/** Tags assets one after another; each edit sees the previous one. */
export const tagGuards = async (
  env: AdminArtworkEnv,
  ids = ["npc-fantasy-guard-01", "npc-fantasy-guard-02"],
) => {
  const results = [];
  for (const id of ids) results.push(await tagGuard(env, id));
  return results;
};

/** Sends the tag edits at the same time, as two reviewers would. */
export const tagGuardsTogether = (
  env: AdminArtworkEnv,
  ids = ["npc-fantasy-guard-01", "npc-fantasy-guard-02"],
) => Promise.all(ids.map((id) => tagGuard(env, id)));
