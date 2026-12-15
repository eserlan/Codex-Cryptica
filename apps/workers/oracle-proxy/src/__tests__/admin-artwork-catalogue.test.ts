import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { handleAdminRoutes } from "../admin-routes";
import type { AdminArtworkEnv } from "../admin-artwork";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";

function createEnv() {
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
  const env: AdminArtworkEnv & { BUCKET: Bucket } = {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    ANSWER_AGGREGATES: db,
  };
  return { sqlite, env };
}

async function seedR2Variants(bucket: Bucket, assetId: string) {
  const baseNpc = seedArtwork.find((a) => a.type === "npc")!;
  const previewKey = `adventure-artwork/${assetId}-preview-aaaaaaaaaaaa.webp`;
  const displayKey = `adventure-artwork/${assetId}-display-bbbbbbbbbbbb.webp`;
  await bucket.put(previewKey, new Uint8Array(1200));
  await bucket.put(displayKey, new Uint8Array(4000));
  return {
    ...structuredClone(baseNpc),
    id: assetId,
    primaryCues: ["guild-auditor"],
    demographicCues: ["female"],
    variants: {
      preview: {
        url: `https://assets.codexcryptica.com/${previewKey}`,
        mime: "image/webp" as const,
        width: 240,
        height: 320,
        bytes: 1200,
        sha256: "a".repeat(64),
      },
      display: {
        url: `https://assets.codexcryptica.com/${displayKey}`,
        mime: "image/webp" as const,
        width: 768,
        height: 1024,
        bytes: 4000,
        sha256: "b".repeat(64),
      },
    },
  };
}

describe("admin artwork catalogue (/api/admin/artwork/catalogue/assets)", () => {
  it("supports create, edit, withdraw/reinstate, optimistic concurrency (409), and delete", async () => {
    const { sqlite, env } = createEnv();
    try {
      const asset = await seedR2Variants(
        env.BUCKET,
        "npc-fantasy-guild-auditor-01",
      );

      // Missing R2 bytes rejected with 400.
      const missingR2 = await handleAdminRoutes(
        new Request(
          "https://worker.test/api/admin/artwork/catalogue/assets/npc-fantasy-no-upload-01",
          {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${ADMIN_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              asset: {
                ...structuredClone(asset),
                id: "npc-fantasy-no-upload-01",
              },
              reviewer: "Mira",
            }),
          },
        ),
        env,
        "/api/admin/artwork/catalogue/assets/npc-fantasy-no-upload-01",
      );
      expect(missingR2?.status).toBe(400);

      // Invalid cue rejected with 400.
      const badCue = await handleAdminRoutes(
        new Request(
          `https://worker.test/api/admin/artwork/catalogue/assets/${asset.id}`,
          {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${ADMIN_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              asset: { ...structuredClone(asset), primaryCues: ["Bad Cue!"] },
              reviewer: "Mira",
            }),
          },
        ),
        env,
        `/api/admin/artwork/catalogue/assets/${asset.id}`,
      );
      expect(badCue?.status).toBe(400);

      // Valid create -> revision 1.
      const created = await handleAdminRoutes(
        new Request(
          `https://worker.test/api/admin/artwork/catalogue/assets/${asset.id}`,
          {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${ADMIN_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ asset, reviewer: "Mira" }),
          },
        ),
        env,
        `/api/admin/artwork/catalogue/assets/${asset.id}`,
      );
      expect(created?.status).toBe(200);
      expect(await created!.json()).toMatchObject({
        ok: true,
        assetId: asset.id,
        source: "studio",
        revision: 1,
      });

      // Stale expectedRevision -> 409.
      const conflict = await handleAdminRoutes(
        new Request(
          `https://worker.test/api/admin/artwork/catalogue/assets/${asset.id}`,
          {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${ADMIN_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              asset: { ...structuredClone(asset), withdrawn: true },
              expectedRevision: 0,
              reviewer: "Mira",
            }),
          },
        ),
        env,
        `/api/admin/artwork/catalogue/assets/${asset.id}`,
      );
      expect(conflict?.status).toBe(409);

      // Withdraw with matching revision -> revision 2.
      const withdrawn = await handleAdminRoutes(
        new Request(
          `https://worker.test/api/admin/artwork/catalogue/assets/${asset.id}`,
          {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${ADMIN_TOKEN}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              asset: { ...structuredClone(asset), withdrawn: true },
              expectedRevision: 1,
              reviewer: "Mira",
            }),
          },
        ),
        env,
        `/api/admin/artwork/catalogue/assets/${asset.id}`,
      );
      expect(withdrawn?.status).toBe(200);
      expect(await withdrawn!.json()).toMatchObject({ revision: 2 });

      // GET lists merged seed + studio item.
      const listRes = await handleAdminRoutes(
        new Request("https://worker.test/api/admin/artwork/catalogue/assets", {
          headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
        }),
        env,
        "/api/admin/artwork/catalogue/assets",
      );
      expect(listRes?.status).toBe(200);
      const listBody = (await listRes!.json()) as {
        seedImported: boolean;
        items: { assetId: string; revision: number }[];
      };
      expect(listBody.seedImported).toBe(false);
      expect(listBody.items).toHaveLength(seedArtwork.length + 1);
      expect(listBody.items.find((i) => i.assetId === asset.id)?.revision).toBe(
        2,
      );

      // Delete with stale revision -> 409, then matching revision -> 200.
      const badDelete = await handleAdminRoutes(
        new Request(
          `https://worker.test/api/admin/artwork/catalogue/assets/${asset.id}?expectedRevision=1`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
          },
        ),
        env,
        `/api/admin/artwork/catalogue/assets/${asset.id}`,
      );
      expect(badDelete?.status).toBe(409);

      const deleted = await handleAdminRoutes(
        new Request(
          `https://worker.test/api/admin/artwork/catalogue/assets/${asset.id}?expectedRevision=2`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
          },
        ),
        env,
        `/api/admin/artwork/catalogue/assets/${asset.id}`,
      );
      expect(deleted?.status).toBe(200);

      const audits = [...env.BUCKET.store.entries()]
        .filter(([key]) => key.startsWith("moderation/audit/"))
        .map(([, v]) => JSON.parse(String(v.body)).action);
      expect(audits).toContain("artwork.catalogue-add");
      expect(audits).toContain("artwork.catalogue-withdraw");
      expect(audits).toContain("artwork.catalogue-remove");
    } finally {
      sqlite.close();
    }
  });
});
