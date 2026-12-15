import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { handleAdminRoutes } from "../admin-routes";
import type { AdminArtworkEnv } from "../admin-artwork";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";

function createEnv() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of [
    "0013_artwork_gaps.sql",
    "0017_artwork_gap_cue_categories.sql",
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
  const env: AdminArtworkEnv & { BUCKET: Bucket } = {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    ANSWER_AGGREGATES: db,
  };
  return { sqlite, env };
}

describe("admin artwork gaps (/api/admin/artwork/gaps)", () => {
  it("lists filtered gaps sorted by hits and updates status with audit log", async () => {
    const { sqlite, env } = createEnv();
    try {
      const k1 = "a".repeat(64);
      const k2 = "b".repeat(64);
      sqlite
        .prepare(
          `INSERT INTO artwork_gaps (
            gap_key, environment, genre, type, requested_cues, demographic_cues,
            feature_cues, setting_cues, mood_cues, time_cues,
            matched_asset_id, outcome, identity_hints, status, hits, first_seen_at, last_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          k1,
          "production",
          "fantasy",
          "npc",
          '["farmer"]',
          '["female"]',
          '["wire-glasses"]',
          '["alley-wall"]',
          '["tense"]',
          '["night"]',
          null,
          "missing",
          '{"nationality":["filipino"]}',
          "open",
          12,
          "2026-12-10T00:00:00.000Z",
          "2026-12-14T00:00:00.000Z",
        );
      sqlite
        .prepare(
          `INSERT INTO artwork_gaps (
            gap_key, environment, genre, type, requested_cues, demographic_cues,
            matched_asset_id, outcome, identity_hints, status, hits, first_seen_at, last_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          k2,
          "staging",
          "horror",
          "location",
          '["asylum"]',
          "[]",
          null,
          "missing",
          null,
          "resolved",
          4,
          "2026-12-11T00:00:00.000Z",
          "2026-12-12T00:00:00.000Z",
        );

      const listRes = await handleAdminRoutes(
        new Request(
          "https://worker.test/api/admin/artwork/gaps?status=open&q=farm",
          { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
        ),
        env,
        "/api/admin/artwork/gaps",
      );
      expect(listRes?.status).toBe(200);
      const listBody = (await listRes!.json()) as {
        items: { gapKey: string; hits: number; identityHints: unknown }[];
        totals: { openCount: number; openHits: number };
      };
      expect(listBody.totals).toEqual({ openCount: 1, openHits: 12 });
      expect(listBody.items).toHaveLength(1);
      expect(listBody.items[0]).toMatchObject({
        gapKey: k1,
        hits: 12,
        featureCues: ["wire-glasses"],
        settingCues: ["alley-wall"],
        moodCues: ["tense"],
        timeCues: ["night"],
        identityHints: { nationality: ["filipino"] },
      });

      const searchByFeature = await handleAdminRoutes(
        new Request(
          "https://worker.test/api/admin/artwork/gaps?status=open&q=wire-glasses",
          { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
        ),
        env,
        "/api/admin/artwork/gaps",
      );
      expect(searchByFeature?.status).toBe(200);
      expect(
        ((await searchByFeature!.json()) as { items: unknown[] }).items,
      ).toHaveLength(1);

      const patchRes = await handleAdminRoutes(
        new Request(`https://worker.test/api/admin/artwork/gaps/${k1}`, {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ status: "resolved", reviewer: "Mira" }),
        }),
        env,
        `/api/admin/artwork/gaps/${k1}`,
      );
      expect(patchRes?.status).toBe(200);
      expect(await patchRes!.json()).toMatchObject({
        ok: true,
        gapKey: k1,
        status: "resolved",
      });

      const audits = [...env.BUCKET.store.entries()]
        .filter(([key]) => key.startsWith("moderation/audit/"))
        .map(([, v]) => JSON.parse(String(v.body)));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "artwork.gap-status",
        target: { kind: "artwork", id: `gap:${k1}` },
        actor: "Mira",
      });

      const missingPatch = await handleAdminRoutes(
        new Request(
          `https://worker.test/api/admin/artwork/gaps/${"c".repeat(64)}`,
          {
            method: "PATCH",
            headers: {
              Authorization: `Bearer ${ADMIN_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ status: "ignored" }),
          },
        ),
        env,
        `/api/admin/artwork/gaps/${"c".repeat(64)}`,
      );
      expect(missingPatch?.status).toBe(404);
    } finally {
      sqlite.close();
    }
  });

  it("rejects invalid gapKey or filter params with 400 and unauthenticated calls with 404", async () => {
    const { sqlite, env } = createEnv();
    try {
      const unauth = await handleAdminRoutes(
        new Request("https://worker.test/api/admin/artwork/gaps"),
        env,
        "/api/admin/artwork/gaps",
      );
      expect(unauth?.status).toBe(404);

      const badFilter = await handleAdminRoutes(
        new Request("https://worker.test/api/admin/artwork/gaps?status=bogus", {
          headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
        }),
        env,
        "/api/admin/artwork/gaps",
      );
      expect(badFilter?.status).toBe(400);

      const badKey = await handleAdminRoutes(
        new Request("https://worker.test/api/admin/artwork/gaps/not-a-sha", {
          method: "PATCH",
          headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
          body: JSON.stringify({ status: "resolved" }),
        }),
        env,
        "/api/admin/artwork/gaps/not-a-sha",
      );
      expect(badKey?.status).toBe(400);
    } finally {
      sqlite.close();
    }
  });
});
