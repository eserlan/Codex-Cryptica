import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  AdminShareDeleteResponseSchema,
  AdminShareModerateResponseSchema,
  AdminSharesResponseSchema,
} from "../../../../../packages/schema/src/admin-moderation";
import type { AdminArtworkEnv } from "../admin-artwork-http";
import { handleAdminRoutes } from "../admin-routes";
import { handleAdminShareDelete } from "../admin-shares";
import {
  getGeneratorShareKey,
  handleGetGeneratorShare,
  normalizeShareTitleSearch,
} from "../generator-shares";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";

function createEnv(token: string | null = ADMIN_TOKEN) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL("../../migrations/0014_generator_shares.sql", import.meta.url),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL(
        "../../migrations/0018_generator_shares_public_gallery.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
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
    CLOUD_BACKUP_ADMIN_TOKEN: token ?? undefined,
    ANSWER_AGGREGATES: db,
  };
  return { sqlite, env };
}

const DEFAULT_SHARE = {
  shareId: "npc-mara-venn-abc123",
  generatorId: "npc",
  title: "Mara Venn",
  content: "# Secret Content\nDo not leak",
  theme: "fantasy" as string | null,
  createdAt: "2026-12-15T10:00:00.000Z",
  revokedAt: null as string | null,
  viewCount: 0,
  lastViewedAt: null as string | null,
  isPublic: 0,
  moderationStatus: "none" as "none" | "pending" | "approved" | "hidden",
  featured: 0,
  moderatedAt: null as string | null,
};

function seedShare(
  sqlite: DatabaseSync,
  overrides: Partial<typeof DEFAULT_SHARE> = {},
) {
  const row = { ...DEFAULT_SHARE, ...overrides };
  sqlite
    .prepare(
      `INSERT INTO generator_shares (
        share_id, generator_id, title, title_search, content, metadata_json, theme,
        management_token_hash, created_at, revoked_at, view_count, last_viewed_at,
        is_public, moderation_status, featured, moderated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      row.shareId,
      row.generatorId,
      row.title,
      normalizeShareTitleSearch(row.title),
      row.content,
      JSON.stringify({
        generatorPath: `/generators/${row.generatorId}`,
        ...(row.theme ? { theme: row.theme } : {}),
      }),
      row.theme,
      "secret-token-hash",
      row.createdAt,
      row.revokedAt,
      row.viewCount,
      row.lastViewedAt,
      row.isPublic,
      row.moderationStatus,
      row.featured,
      row.moderatedAt,
    );
}

async function call(
  env: AdminArtworkEnv,
  method: string,
  path: string,
  token: string | null = ADMIN_TOKEN,
  body?: unknown,
) {
  const url = new URL(`https://worker.test${path}`);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await handleAdminRoutes(
    new Request(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    env,
    url.pathname,
  );
  if (!res) throw new Error(`Route not handled: ${path}`);
  const text = await res.text();
  return {
    status: res.status,
    text,
    body: text ? JSON.parse(text) : null,
  };
}

describe("admin shares routes (/api/admin/shares)", () => {
  it("returns 404 when unauthenticated or token is unconfigured", async () => {
    const { sqlite, env } = createEnv();
    try {
      seedShare(sqlite);
      expect((await call(env, "GET", "/api/admin/shares", null)).status).toBe(
        404,
      );
      expect(
        (await call(env, "GET", "/api/admin/shares", "wrong")).status,
      ).toBe(404);
      expect(
        (
          await call(
            env,
            "DELETE",
            "/api/admin/shares/npc-mara-venn-abc123",
            "wrong",
          )
        ).status,
      ).toBe(404);

      const unconfigured = createEnv(null);
      try {
        expect(
          (await call(unconfigured.env, "GET", "/api/admin/shares")).status,
        ).toBe(404);
      } finally {
        unconfigured.sqlite.close();
      }
    } finally {
      sqlite.close();
    }
  });

  it("lists metadata-only rows with filters, case-insensitive search, and keyset pagination", async () => {
    const { sqlite, env } = createEnv();
    try {
      seedShare(sqlite, {
        shareId: "npc-a-111111",
        generatorId: "npc",
        title: "Alaric Thorne",
        theme: "fantasy",
        createdAt: "2026-12-15T12:00:00.000Z",
        viewCount: 7,
      });
      seedShare(sqlite, {
        shareId: "npc-b-222222",
        generatorId: "npc",
        title: "Bryn 100% Guard",
        theme: null,
        createdAt: "2026-12-15T12:00:00.000Z",
        revokedAt: "2026-12-15T13:00:00.000Z",
        viewCount: 2,
      });
      seedShare(sqlite, {
        shareId: "dungeon-c-333333",
        generatorId: "dungeon",
        title: "Crypt of Ash",
        theme: "horror",
        createdAt: "2026-12-14T10:00:00.000Z",
        viewCount: 15,
      });

      // Keyset pagination (tie-breaking on share_id DESC for equal created_at)
      const page1 = await call(env, "GET", "/api/admin/shares?limit=2");
      expect(page1.status).toBe(200);
      const parsed1 = AdminSharesResponseSchema.parse(page1.body);
      expect(parsed1.items.map((i) => i.shareId)).toEqual([
        "npc-b-222222",
        "npc-a-111111",
      ]);
      expect(page1.text).not.toContain("Secret Content");
      expect(page1.text).not.toContain("secret-token-hash");
      expect(parsed1.cursor).toBe("2026-12-15T12:00:00.000Z|npc-a-111111");

      const page2 = await call(
        env,
        "GET",
        `/api/admin/shares?limit=2&cursor=${encodeURIComponent(parsed1.cursor!)}`,
      );
      expect(page2.status).toBe(200);
      const parsed2 = AdminSharesResponseSchema.parse(page2.body);
      expect(parsed2.items.map((i) => i.shareId)).toEqual(["dungeon-c-333333"]);
      expect(parsed2.cursor).toBeNull();

      // Status filter
      const activeOnly = await call(
        env,
        "GET",
        "/api/admin/shares?status=active",
      );
      expect(
        AdminSharesResponseSchema.parse(activeOnly.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-a-111111", "dungeon-c-333333"]);

      const revokedOnly = await call(
        env,
        "GET",
        "/api/admin/shares?status=revoked",
      );
      expect(
        AdminSharesResponseSchema.parse(revokedOnly.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-b-222222"]);

      // Generator filter
      const dungeons = await call(
        env,
        "GET",
        "/api/admin/shares?generatorId=dungeon",
      );
      expect(
        AdminSharesResponseSchema.parse(dungeons.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["dungeon-c-333333"]);

      // Case-insensitive search + LIKE wildcard escaping + Unicode case folding
      seedShare(sqlite, {
        shareId: "npc-eowyn-555555",
        title: "Éowyn of Rohan",
        createdAt: "2026-12-15T10:05:00.000Z",
      });
      const byUnicodeLower = await call(
        env,
        "GET",
        `/api/admin/shares?q=${encodeURIComponent("éowyn")}`,
      );
      expect(
        AdminSharesResponseSchema.parse(byUnicodeLower.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-eowyn-555555"]);
      const byUnicodeDecomposed = await call(
        env,
        "GET",
        `/api/admin/shares?q=${encodeURIComponent("E\u0301OWYN")}`,
      );
      expect(
        AdminSharesResponseSchema.parse(byUnicodeDecomposed.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-eowyn-555555"]);

      const byTitle = await call(env, "GET", "/api/admin/shares?q=alaric");
      expect(
        AdminSharesResponseSchema.parse(byTitle.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-a-111111"]);

      const byPercent = await call(
        env,
        "GET",
        `/api/admin/shares?q=${encodeURIComponent("100%")}`,
      );
      expect(
        AdminSharesResponseSchema.parse(byPercent.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-b-222222"]);

      const byId = await call(env, "GET", "/api/admin/shares?q=333333");
      expect(
        AdminSharesResponseSchema.parse(byId.body).items.map((i) => i.shareId),
      ).toEqual(["dungeon-c-333333"]);
    } finally {
      sqlite.close();
    }
  });

  it("rejects invalid query params, invalid cursor, wrong method, and missing DB", async () => {
    const { sqlite, env } = createEnv();
    try {
      expect(
        (await call(env, "GET", "/api/admin/shares?status=deleted")).status,
      ).toBe(400);
      expect((await call(env, "GET", "/api/admin/shares?limit=0")).status).toBe(
        400,
      );
      expect(
        (await call(env, "GET", "/api/admin/shares?limit=101")).status,
      ).toBe(400);
      expect(
        (await call(env, "GET", "/api/admin/shares?cursor=bogus")).status,
      ).toBe(400);
      expect((await call(env, "POST", "/api/admin/shares")).status).toBe(405);
      expect(
        (await call(env, "GET", "/api/admin/shares/npc-mara-venn-abc123"))
          .status,
      ).toBe(405);

      const noDb = {
        BUCKET: new Bucket(),
        CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
      };
      expect((await call(noDb, "GET", "/api/admin/shares")).status).toBe(503);
    } finally {
      sqlite.close();
    }
  });

  it("revokes D1 shares idempotently, supports 256-char IDs, and writes metadata-only audit", async () => {
    const { sqlite, env } = createEnv();
    try {
      const longId = `npc-${"a".repeat(245)}-123456`;
      expect(longId.length).toBe(256);
      seedShare(sqlite, {
        shareId: longId,
        title: "Secret Title Never Audited",
      });

      const tooLongId = `npc-${"a".repeat(246)}-123456`;
      expect(
        (await call(env, "DELETE", `/api/admin/shares/${tooLongId}`)).status,
      ).toBe(404);

      const revokedAt = "2026-12-31T12:34:56.000Z";
      const del1 = await handleAdminShareDelete(
        new Request(`https://worker.test/api/admin/shares/${longId}`, {
          method: "DELETE",
        }),
        env,
        longId,
        { now: () => Date.parse(revokedAt) },
      );
      const del1Body = await del1.json();
      expect(del1.status).toBe(200);
      const parsed1 = AdminShareDeleteResponseSchema.parse(del1Body);
      expect(parsed1).toMatchObject({
        revoked: true,
        alreadyRevoked: false,
        source: "d1",
        revokedAt,
      });

      // Public GET immediately returns 404
      const pubGet = await handleGetGeneratorShare(
        new Request(`https://worker.test/api/generator-shares/${longId}`),
        env,
        longId,
      );
      expect(pubGet.status).toBe(404);

      // Idempotent second DELETE
      const del2 = await call(env, "DELETE", `/api/admin/shares/${longId}`);
      expect(del2.status).toBe(200);
      expect(AdminShareDeleteResponseSchema.parse(del2.body)).toMatchObject({
        revoked: true,
        alreadyRevoked: true,
        revokedAt: parsed1.revokedAt,
        source: "d1",
      });

      const audits = [...env.BUCKET.store.entries()]
        .filter(([key]) => key.startsWith("moderation/audit/"))
        .map(([, val]) => JSON.parse(String(val.body)));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "share.revoke",
        target: { kind: "share", id: longId },
      });
      expect(JSON.stringify(audits[0])).not.toContain("Secret Title");
    } finally {
      sqlite.close();
    }
  });

  it("deletes legacy R2 shares, surfaces auditFailed, and returns 404 when absent from D1 and R2", async () => {
    const { sqlite, env } = createEnv();
    try {
      expect(
        (await call(env, "DELETE", "/api/admin/shares/missing-share-123456"))
          .status,
      ).toBe(404);

      const legacyId = "npc-legacy-abc123";
      await env.BUCKET.put(
        getGeneratorShareKey(legacyId),
        JSON.stringify({ shareId: legacyId }),
      );

      // Simulate R2 audit write failure while delete succeeds
      const origPut = env.BUCKET.put.bind(env.BUCKET);
      env.BUCKET.put = async (key: string, ...args: unknown[]) => {
        if (key.startsWith("moderation/audit/")) {
          throw new Error("audit write failed");
        }
        return origPut(key, ...(args as [string]));
      };

      const del = await call(env, "DELETE", `/api/admin/shares/${legacyId}`);
      expect(del.status).toBe(200);
      expect(AdminShareDeleteResponseSchema.parse(del.body)).toEqual({
        revoked: true,
        alreadyRevoked: false,
        revokedAt: null,
        source: "r2",
        auditFailed: true,
      });
      expect(env.BUCKET.store.has(getGeneratorShareKey(legacyId))).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("filters admin shares by visibility and theme aliases, and moderates (hide/restore/feature) with metadata-only audits", async () => {
    const { sqlite, env } = createEnv();
    try {
      seedShare(sqlite, {
        shareId: "npc-public-111111",
        title: "Secret Public Title",
        theme: "Classic Fantasy",
        isPublic: 1,
        moderationStatus: "approved",
        featured: 1,
      });
      seedShare(sqlite, {
        shareId: "npc-unlisted-222222",
        title: "Unlisted Share",
        theme: "fantasy",
        isPublic: 0,
        moderationStatus: "none",
      });
      seedShare(sqlite, {
        shareId: "npc-hidden-333333",
        title: "Hidden Share",
        theme: "horror",
        isPublic: 1,
        moderationStatus: "hidden",
      });
      seedShare(sqlite, {
        shareId: "npc-revoked-444444",
        title: "Revoked Share",
        revokedAt: "2026-12-15T12:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
      });

      const pubList = await call(
        env,
        "GET",
        "/api/admin/shares?visibility=public",
      );
      expect(
        AdminSharesResponseSchema.parse(pubList.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-public-111111", "npc-hidden-333333"]);

      const featuredList = await call(
        env,
        "GET",
        "/api/admin/shares?visibility=featured&theme=fantasy",
      );
      expect(
        AdminSharesResponseSchema.parse(featuredList.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-public-111111"]);

      const hiddenList = await call(
        env,
        "GET",
        "/api/admin/shares?visibility=hidden",
      );
      expect(
        AdminSharesResponseSchema.parse(hiddenList.body).items.map(
          (i) => i.shareId,
        ),
      ).toEqual(["npc-hidden-333333"]);

      // Wrong admin token -> 404
      expect(
        (
          await call(
            env,
            "PATCH",
            "/api/admin/shares/npc-public-111111",
            "wrong",
            { moderationStatus: "hidden" },
          )
        ).status,
      ).toBe(404);

      // Missing share -> 404
      expect(
        (
          await call(
            env,
            "PATCH",
            "/api/admin/shares/npc-missing-999999",
            ADMIN_TOKEN,
            { moderationStatus: "hidden" },
          )
        ).status,
      ).toBe(404);

      // Revoked share -> 409
      expect(
        (
          await call(
            env,
            "PATCH",
            "/api/admin/shares/npc-revoked-444444",
            ADMIN_TOKEN,
            { moderationStatus: "approved" },
          )
        ).status,
      ).toBe(409);

      // Invalid patch body -> 400
      expect(
        (
          await call(
            env,
            "PATCH",
            "/api/admin/shares/npc-public-111111",
            ADMIN_TOKEN,
            {},
          )
        ).status,
      ).toBe(400);

      // Hide and unfeature
      const hideRes = await call(
        env,
        "PATCH",
        "/api/admin/shares/npc-public-111111",
        ADMIN_TOKEN,
        { moderationStatus: "hidden", featured: false },
      );
      expect(hideRes.status).toBe(200);
      expect(
        AdminShareModerateResponseSchema.parse(hideRes.body),
      ).toMatchObject({
        shareId: "npc-public-111111",
        isPublic: true,
        moderationStatus: "hidden",
        featured: false,
      });

      // Restore hidden share
      const restoreRes = await call(
        env,
        "PATCH",
        "/api/admin/shares/npc-hidden-333333",
        ADMIN_TOKEN,
        { moderationStatus: "approved", featured: true },
      );
      expect(restoreRes.status).toBe(200);
      expect(
        AdminShareModerateResponseSchema.parse(restoreRes.body),
      ).toMatchObject({
        shareId: "npc-hidden-333333",
        moderationStatus: "approved",
        featured: true,
      });

      const audits = [...env.BUCKET.store.entries()]
        .filter(([key]) => key.startsWith("moderation/audit/"))
        .map(([, val]) => JSON.parse(String(val.body)));
      expect(audits.map((a) => a.action)).toEqual(
        expect.arrayContaining([
          "share.hide",
          "share.unfeature",
          "share.approve",
          "share.feature",
        ]),
      );
      expect(JSON.stringify(audits)).not.toContain("Secret Public Title");
      expect(JSON.stringify(audits)).not.toContain("Secret Content");

      // Audit failure surfaces auditFailed: true without dropping D1 update
      const origPut = env.BUCKET.put.bind(env.BUCKET);
      env.BUCKET.put = async (key: string, ...args: unknown[]) => {
        if (key.startsWith("moderation/audit/")) {
          throw new Error("audit failed");
        }
        return origPut(key, ...(args as [string]));
      };
      const auditFailRes = await call(
        env,
        "PATCH",
        "/api/admin/shares/npc-unlisted-222222",
        ADMIN_TOKEN,
        { featured: true },
      );
      expect(auditFailRes.status).toBe(200);
      expect(
        AdminShareModerateResponseSchema.parse(auditFailRes.body),
      ).toMatchObject({
        shareId: "npc-unlisted-222222",
        featured: true,
        auditFailed: true,
      });
    } finally {
      sqlite.close();
    }
  });

  it("applies partial admin updates so concurrent feature and hide writes do not clobber each other", async () => {
    const { env, sqlite } = createEnv();
    try {
      seedShare(sqlite, {
        shareId: "npc-race-111111",
        isPublic: 1,
        moderationStatus: "approved",
        featured: 0,
      });

      const basePrepare = env.ANSWER_AGGREGATES!.prepare;
      let interleavedHide = false;
      const racingEnv: AdminArtworkEnv = {
        ...env,
        ANSWER_AGGREGATES: {
          prepare(query: string) {
            const stmt = basePrepare(query);
            if (
              !interleavedHide &&
              query.startsWith("UPDATE generator_shares")
            ) {
              interleavedHide = true;
              return {
                bind: (...values: unknown[]) => ({
                  run: async () => {
                    // Interleaved admin hide arrives after feature-only PATCH read 'approved'.
                    sqlite
                      .prepare(
                        "UPDATE generator_shares SET moderation_status = 'hidden' WHERE share_id = ?",
                      )
                      .run("npc-race-111111");
                    return stmt.bind(...values).run();
                  },
                  all: stmt.bind(...values).all,
                }),
              };
            }
            return stmt;
          },
        },
      };

      const res = await call(
        racingEnv,
        "PATCH",
        "/api/admin/shares/npc-race-111111",
        ADMIN_TOKEN,
        { featured: true },
      );
      expect(res.status).toBe(200);
      expect(AdminShareModerateResponseSchema.parse(res.body)).toMatchObject({
        shareId: "npc-race-111111",
        moderationStatus: "hidden",
        featured: true,
      });

      const row = sqlite
        .prepare(
          "SELECT moderation_status, featured FROM generator_shares WHERE share_id = ?",
        )
        .get("npc-race-111111") as {
        moderation_status: string;
        featured: number;
      };
      expect(row).toEqual({ moderation_status: "hidden", featured: 1 });
    } finally {
      sqlite.close();
    }
  });
});
