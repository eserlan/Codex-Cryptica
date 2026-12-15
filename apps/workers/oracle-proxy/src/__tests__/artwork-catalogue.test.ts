import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { handleArtworkCatalogueRoute } from "../artwork-catalogue";
import type { Env } from "../env";

function createDb() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of [
    "0008_artwork_vocabulary_admin.sql",
    "0009_artwork_catalogue_assets.sql",
    "0010_artwork_catalogue_source.sql",
  ]) {
    sqlite.exec(
      readFileSync(
        new URL(`../../migrations/${name}`, import.meta.url),
        "utf8",
      ),
    );
  }
  const db = {
    prepare: (query: string) => ({
      bind: (...values: unknown[]) => ({
        run: async () => {
          const res = sqlite.prepare(query).run(...(values as SQLInputValue[]));
          return { success: true, meta: { changes: Number(res.changes) } };
        },
        all: async <T>() => ({
          results: sqlite
            .prepare(query)
            .all(...(values as SQLInputValue[])) as T[],
        }),
      }),
    }),
  };
  return { sqlite, db };
}

describe("GET /api/artwork-catalogue (#5977)", () => {
  it("merges seedArtwork + D1 assets when seed_imported = 0, supports ETag/304, and filters withdrawn", async () => {
    const { sqlite, db } = createDb();
    try {
      const npcSeed = seedArtwork.find((a) => a.type === "npc")!;
      const studioAsset = {
        ...structuredClone(npcSeed),
        id: "npc-fantasy-farmer-01",
        primaryCues: ["farmer"],
      };
      const withdrawnAsset = {
        ...structuredClone(npcSeed),
        id: "npc-fantasy-withdrawn-01",
        withdrawn: true,
      };
      sqlite
        .prepare(
          `INSERT INTO artwork_catalogue_assets (asset_id, asset_version, asset, source, revision, updated_at, updated_by)
           VALUES (?, ?, ?, 'studio', 1, ?, 'Mira')`,
        )
        .run(
          studioAsset.id,
          studioAsset.version,
          JSON.stringify(studioAsset),
          "2026-12-15T00:00:00.000Z",
        );
      sqlite
        .prepare(
          `INSERT INTO artwork_catalogue_assets (asset_id, asset_version, asset, source, revision, updated_at, updated_by)
           VALUES (?, ?, ?, 'studio', 1, ?, 'Mira')`,
        )
        .run(
          withdrawnAsset.id,
          withdrawnAsset.version,
          JSON.stringify(withdrawnAsset),
          "2026-12-15T00:00:00.000Z",
        );

      const env: Env = {
        GEMINI_API_KEY: "test",
        ANSWER_AGGREGATES: db,
      };
      const res = await handleArtworkCatalogueRoute(
        new Request("https://worker.test/api/artwork-catalogue?env=staging", {
          headers: { Origin: "https://staging.codexcryptica.com" },
        }),
        env,
        "/api/artwork-catalogue",
      );
      expect(res?.status).toBe(200);
      expect(res?.headers.get("Cache-Control")).toBe(
        "public, max-age=60, stale-while-revalidate=300",
      );
      const etag = res?.headers.get("ETag");
      expect(etag).toMatch(/^"[a-f0-9]{32}"$/);

      const body = (await res!.json()) as {
        ok: boolean;
        count: number;
        updatedAt: string | null;
        assets: { id: string }[];
        aliases: Record<string, string>;
      };
      expect(body.ok).toBe(true);
      expect(body.count).toBe(seedArtwork.length + 1);
      expect(body.aliases).toEqual({});
      expect(body.assets.some((a) => a.id === "npc-fantasy-farmer-01")).toBe(
        true,
      );
      expect(body.assets.some((a) => a.id === "npc-fantasy-withdrawn-01")).toBe(
        false,
      );

      const notModified = await handleArtworkCatalogueRoute(
        new Request("https://worker.test/api/artwork-catalogue", {
          headers: { "If-None-Match": etag! },
        }),
        env,
        "/api/artwork-catalogue",
      );
      expect(notModified?.status).toBe(304);

      // When seed_imported = 1, D1 is authoritative without appending bundled seed.
      sqlite
        .prepare(
          "UPDATE artwork_vocabulary_meta SET value = 1 WHERE key = 'seed_imported'",
        )
        .run();
      const importedRes = await handleArtworkCatalogueRoute(
        new Request("https://worker.test/api/artwork-catalogue"),
        env,
        "/api/artwork-catalogue",
      );
      const importedBody = (await importedRes!.json()) as {
        count: number;
        assets: { id: string }[];
      };
      expect(importedBody.count).toBe(1);
      expect(importedBody.assets.map((a) => a.id)).toEqual([
        "npc-fantasy-farmer-01",
      ]);
    } finally {
      sqlite.close();
    }
  });

  it("rejects non-GET methods with 405", async () => {
    const res = await handleArtworkCatalogueRoute(
      new Request("https://worker.test/api/artwork-catalogue", {
        method: "POST",
      }),
      { GEMINI_API_KEY: "test" },
      "/api/artwork-catalogue",
    );
    expect(res?.status).toBe(405);
  });

  it("includes sorted aliases from artwork_cue_aliases and invalidates ETag on alias updates (#5991)", async () => {
    const { sqlite, db } = createDb();
    try {
      sqlite.exec(
        readFileSync(
          new URL(
            "../../migrations/0015_artwork_cue_aliases.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const env: Env = {
        GEMINI_API_KEY: "test",
        ANSWER_AGGREGATES: db,
      };

      const initialRes = await handleArtworkCatalogueRoute(
        new Request("https://worker.test/api/artwork-catalogue"),
        env,
        "/api/artwork-catalogue",
      );
      const initialEtag = initialRes!.headers.get("ETag")!;
      const initialBody = (await initialRes!.json()) as {
        aliases: Record<string, string>;
        updatedAt: string | null;
      };
      expect(initialBody.aliases).toEqual({});

      sqlite
        .prepare(
          `INSERT INTO artwork_cue_aliases (alias, canonical_cue, updated_at, updated_by)
           VALUES (?, ?, ?, ?), (?, ?, ?, ?)`,
        )
        .run(
          "warrior",
          "fighter",
          "2026-12-15T01:00:00.000Z",
          "Mira",
          "alehouse",
          "tavern",
          "2026-12-15T02:00:00.000Z",
          "Mira",
        );

      const updatedRes = await handleArtworkCatalogueRoute(
        new Request("https://worker.test/api/artwork-catalogue", {
          headers: { "If-None-Match": initialEtag },
        }),
        env,
        "/api/artwork-catalogue",
      );
      expect(updatedRes?.status).toBe(200);
      const updatedEtag = updatedRes!.headers.get("ETag")!;
      expect(updatedEtag).not.toBe(initialEtag);
      const updatedBody = (await updatedRes!.json()) as {
        aliases: Record<string, string>;
        updatedAt: string | null;
      };
      expect(Object.keys(updatedBody.aliases)).toEqual(["alehouse", "warrior"]);
      expect(updatedBody.aliases).toEqual({
        alehouse: "tavern",
        warrior: "fighter",
      });
      expect(updatedBody.updatedAt).toBe("2026-12-15T02:00:00.000Z");

      const notModified = await handleArtworkCatalogueRoute(
        new Request("https://worker.test/api/artwork-catalogue", {
          headers: { "If-None-Match": updatedEtag },
        }),
        env,
        "/api/artwork-catalogue",
      );
      expect(notModified?.status).toBe(304);
    } finally {
      sqlite.close();
    }
  });
});
