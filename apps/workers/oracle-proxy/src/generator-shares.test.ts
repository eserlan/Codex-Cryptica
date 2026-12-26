import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  PublicShareGalleryResponseSchema,
  PublicShareGeneratorCountsResponseSchema,
} from "../../../../packages/schema/src/generator-share";
import {
  getGeneratorShareKey,
  handleCreateGeneratorShare,
  handleDeleteGeneratorShare,
  handleGeneratorSharesRoute,
  handleGetGeneratorShare,
} from "./generator-shares";

function createTestEnv(options: { applyPublicMigration?: boolean } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL("../migrations/0014_generator_shares.sql", import.meta.url),
      "utf8",
    ),
  );
  if (options.applyPublicMigration !== false) {
    sqlite.exec(
      readFileSync(
        new URL(
          "../migrations/0018_generator_shares_public_gallery.sql",
          import.meta.url,
        ),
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

  const objects = new Map<
    string,
    { body: string; customMetadata?: Record<string, string> }
  >();
  const r2 = {
    objects,
    async put(
      key: string,
      body: string,
      options?: { customMetadata?: Record<string, string> },
    ) {
      objects.set(key, { body, customMetadata: options?.customMetadata });
    },
    async get(key: string) {
      const object = objects.get(key);
      return object
        ? {
            text: async () => object.body,
            customMetadata: object.customMetadata,
          }
        : null;
    },
    async head(key: string) {
      const object = objects.get(key);
      return object ? { customMetadata: object.customMetadata } : null;
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };

  return {
    sqlite,
    env: { BUCKET: r2, ANSWER_AGGREGATES: db },
  };
}

function request(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  extraHeaders?: Record<string, string>,
) {
  return new Request(`https://oracle.example${path}`, {
    method,
    headers: {
      Origin: "https://codexcryptica.com",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

const payload = {
  generatorId: "npc",
  title: "Mara Venn",
  content: "# Mara Venn\n\nA guide.",
  metadata: {
    description: "A guide.",
    theme: "fantasy",
    generatorPath: "/generators/npc",
  },
};

describe("generator share worker handlers", () => {
  it("writes new shares solely to D1, reads them without exposing token, and tracks views", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const created = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", payload),
        env,
      );
      expect(created.status).toBe(201);
      const createdBody = await created.json();
      expect(createdBody.managementToken).toBeTypeOf("string");
      expect(env.BUCKET.objects.size).toBe(0);

      const shareId = createdBody.share.shareId;
      const pending: Promise<unknown>[] = [];
      const ctx = {
        waitUntil: vi.fn((p: Promise<unknown>) => pending.push(p)),
      };

      const read = await handleGetGeneratorShare(
        request("GET", `/api/generator-shares/${shareId}`),
        env,
        shareId,
        ctx,
      );
      expect(read.status).toBe(200);
      expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
      await Promise.all(pending);

      const publicBody = await read.json();
      expect(publicBody).toEqual(createdBody.share);
      expect(publicBody).not.toHaveProperty("managementToken");
      expect(read.headers.get("X-Robots-Tag")).toBe("noindex, follow");
      expect(read.headers.get("Cache-Control")).toBe("no-store");

      // OG middleware fetch skips view count increment
      const ogRead = await handleGetGeneratorShare(
        request(
          "GET",
          `/api/generator-shares/${shareId}`,
          undefined,
          undefined,
          {
            "X-Codex-Share-Og": "1",
          },
        ),
        env,
        shareId,
        ctx,
      );
      expect(ogRead.status).toBe(200);
      expect(ctx.waitUntil).toHaveBeenCalledTimes(1);

      const row = sqlite
        .prepare(
          "SELECT theme, view_count, last_viewed_at FROM generator_shares WHERE share_id = ?",
        )
        .get(shareId) as {
        theme: string | null;
        view_count: number;
        last_viewed_at: string | null;
      };
      expect(row.theme).toBe("fantasy");
      expect(row.view_count).toBe(1);
      expect(row.last_viewed_at).toBeTypeOf("string");
    } finally {
      sqlite.close();
    }
  });

  it("rejects an oversized payload before storing it and returns 500 if D1 is absent", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const response = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", {
          ...payload,
          content: "x".repeat(65_500),
        }),
        env,
      );
      expect(response.status).toBe(413);
      const count = sqlite
        .prepare("SELECT COUNT(*) AS n FROM generator_shares")
        .get() as { n: number };
      expect(count.n).toBe(0);

      const unconfigured = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", payload),
        { BUCKET: env.BUCKET },
      );
      expect(unconfigured.status).toBe(500);
    } finally {
      sqlite.close();
    }
  });

  it("uses injected random bytes for deterministic share IDs and tokens", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const requestedLengths: number[] = [];
      const response = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", {
          ...payload,
          title: "!!!",
        }),
        env,
        {
          randomBytes: (length) => {
            requestedLengths.push(length);
            return Uint8Array.from({ length }, (_, index) => index + 1);
          },
        },
      );

      expect(response.status).toBe(201);
      const body = await response.json();
      expect(body.share.shareId).toBe("npc-result-010203");
      expect(body.managementToken).toBe(
        "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA",
      );
      expect(requestedLengths).toEqual([3, 32]);
    } finally {
      sqlite.close();
    }
  });

  it("requires the private token to revoke a D1 snapshot and blocks subsequent GET without R2 fallback", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const created = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", payload),
        env,
      );
      const body = await created.json();
      const shareId = body.share.shareId;

      // Even if a legacy R2 object with the same shareId exists, D1 revocation takes precedence.
      await env.BUCKET.put(
        getGeneratorShareKey(shareId),
        JSON.stringify(body.share),
        { customMetadata: { managementTokenHash: "legacy-hash" } },
      );

      const denied = await handleDeleteGeneratorShare(
        request(
          "DELETE",
          `/api/generator-shares/${shareId}`,
          undefined,
          "wrong",
        ),
        env,
        shareId,
      );
      expect(denied.status).toBe(401);

      const deleted = await handleDeleteGeneratorShare(
        request(
          "DELETE",
          `/api/generator-shares/${shareId}`,
          undefined,
          body.managementToken,
        ),
        env,
        shareId,
      );
      expect(deleted.status).toBe(200);

      const afterRevokeGet = await handleGetGeneratorShare(
        request("GET", `/api/generator-shares/${shareId}`),
        env,
        shareId,
      );
      expect(afterRevokeGet.status).toBe(404);

      const afterRevokeDelete = await handleDeleteGeneratorShare(
        request(
          "DELETE",
          `/api/generator-shares/${shareId}`,
          undefined,
          body.managementToken,
        ),
        env,
        shareId,
      );
      expect(afterRevokeDelete.status).toBe(404);
    } finally {
      sqlite.close();
    }
  });

  it("falls back to legacy R2 for reads and deletes when absent from D1", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const shareId = "npc-legacy-abc123";
      const token = "legacy-secret";
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(token),
      );
      const tokenHash = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      await env.BUCKET.put(
        getGeneratorShareKey(shareId),
        JSON.stringify({
          shareId,
          generatorId: "npc",
          title: "Legacy NPC",
          content: "A guide.",
          createdAt: "2026-10-01T00:00:00.000Z",
          metadata: {
            generatorPath: "/generators/npc",
            imageUrl: "https://codexcryptica.com/og-image.png",
          },
        }),
        { customMetadata: { managementTokenHash: tokenHash } },
      );

      const read = await handleGetGeneratorShare(
        request("GET", `/api/generator-shares/${shareId}`),
        env,
        shareId,
      );
      expect(read.status).toBe(200);
      expect((await read.json()).metadata.imageUrl).toBe(
        "https://codexcryptica.com/og-image.png",
      );

      const denied = await handleDeleteGeneratorShare(
        request(
          "DELETE",
          `/api/generator-shares/${shareId}`,
          undefined,
          "nope",
        ),
        env,
        shareId,
      );
      expect(denied.status).toBe(401);
      expect(env.BUCKET.objects.has(getGeneratorShareKey(shareId))).toBe(true);

      const deleted = await handleDeleteGeneratorShare(
        request("DELETE", `/api/generator-shares/${shareId}`, undefined, token),
        env,
        shareId,
      );
      expect(deleted.status).toBe(200);
      expect(env.BUCKET.objects.has(getGeneratorShareKey(shareId))).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("persists and returns allowlisted NPC portrait metadata and dimensions", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const portraitUrl =
        "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";
      const created = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", {
          ...payload,
          metadata: {
            ...payload.metadata,
            imageUrl: portraitUrl,
            portraitUrl,
            portraitAlt: "Young ranger-scout in forest-green tunic.",
            imageWidth: 768,
            imageHeight: 1024,
            illustrationId: "npc-fantasy-traveller-02",
            silhouette: "character",
          },
        }),
        env,
      );

      expect(created.status).toBe(201);
      const createdBody = await created.json();
      expect(createdBody.share.metadata).toMatchObject({
        imageUrl: portraitUrl,
        portraitUrl,
        portraitAlt: "Young ranger-scout in forest-green tunic.",
        imageWidth: 768,
        imageHeight: 1024,
      });

      const read = await handleGetGeneratorShare(
        request("GET", `/api/generator-shares/${createdBody.share.shareId}`),
        env,
        createdBody.share.shareId,
      );
      expect(read.status).toBe(200);
      expect((await read.json()).metadata.portraitUrl).toBe(portraitUrl);
    } finally {
      sqlite.close();
    }
  });

  it.each([
    {
      name: "external portraitUrl",
      patch: { portraitUrl: "https://evil.example/adventure-artwork/npc.webp" },
    },
    {
      name: "non-portrait screenshot as portraitUrl",
      patch: {
        portraitUrl:
          "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
      },
    },
    {
      name: "non-webp adventure-artwork file as portraitUrl",
      patch: {
        portraitUrl:
          "https://assets.codexcryptica.com/adventure-artwork/npc.png",
      },
    },
    {
      name: "unlisted domain as imageUrl",
      patch: { imageUrl: "https://evil.example/og.jpg" },
    },
    {
      name: "non-asset codexcryptica.com imageUrl on create",
      patch: { imageUrl: "https://codexcryptica.com/og-image.png" },
    },
  ])(
    "rejects untrusted $name with 400 and writes nothing to D1 or R2",
    async ({ patch }) => {
      const { sqlite, env } = createTestEnv();
      try {
        const response = await handleCreateGeneratorShare(
          request("POST", "/api/generator-shares", {
            ...payload,
            metadata: {
              ...payload.metadata,
              ...patch,
            },
          }),
          env,
        );

        expect(response.status).toBe(400);
        expect(env.BUCKET.objects.size).toBe(0);
        const count = sqlite
          .prepare("SELECT COUNT(*) AS n FROM generator_shares")
          .get() as { n: number };
        expect(count.n).toBe(0);
      } finally {
        sqlite.close();
      }
    },
  );

  it("backfills existing non-revoked rows to public in 0018 while defaulting future shares to unlisted", async () => {
    const { sqlite, env } = createTestEnv({ applyPublicMigration: false });
    try {
      sqlite
        .prepare(
          `INSERT INTO generator_shares (
            share_id, generator_id, title, title_search, content, metadata_json, theme,
            management_token_hash, created_at, revoked_at, view_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "bbeg-existing-active-111111",
          "bbeg-generator",
          "Existing Active BBEG",
          "existing active bbeg",
          "# Body",
          JSON.stringify({ generatorPath: "/generators/bbeg-generator" }),
          "Classic Fantasy",
          "hash-1",
          "2026-12-10T10:00:00.000Z",
          null,
          3,
        );
      sqlite
        .prepare(
          `INSERT INTO generator_shares (
            share_id, generator_id, title, title_search, content, metadata_json, theme,
            management_token_hash, created_at, revoked_at, view_count
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "npc-existing-revoked-222222",
          "npc",
          "Existing Revoked NPC",
          "existing revoked npc",
          "# Body",
          JSON.stringify({ generatorPath: "/generators/npc" }),
          "fantasy",
          "hash-2",
          "2026-12-09T10:00:00.000Z",
          "2026-12-11T10:00:00.000Z",
          1,
        );

      sqlite.exec(
        readFileSync(
          new URL(
            "../migrations/0018_generator_shares_public_gallery.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );

      const activeRow = sqlite
        .prepare(
          "SELECT is_public, moderation_status FROM generator_shares WHERE share_id = ?",
        )
        .get("bbeg-existing-active-111111") as {
        is_public: number;
        moderation_status: string;
      };
      expect(activeRow).toEqual({
        is_public: 1,
        moderation_status: "approved",
      });

      const revokedRow = sqlite
        .prepare(
          "SELECT is_public, moderation_status FROM generator_shares WHERE share_id = ?",
        )
        .get("npc-existing-revoked-222222") as {
        is_public: number;
        moderation_status: string;
      };
      expect(revokedRow).toEqual({ is_public: 0, moderation_status: "none" });

      const createdFuture = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", payload),
        env,
      );
      expect(createdFuture.status).toBe(201);
      const futureBody = await createdFuture.json();
      expect(futureBody.share.isPublic).toBe(false);
      expect(futureBody.share.moderationStatus).toBe("none");
    } finally {
      sqlite.close();
    }
  });

  it("supports opt-in public creation, PATCH visibility with sticky admin hidden status, and skips view counts on preview=1", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const unlistedRes = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", payload),
        env,
      );
      expect(unlistedRes.status).toBe(201);
      expect(unlistedRes.headers.get("Access-Control-Allow-Methods")).toContain(
        "PATCH",
      );
      const unlistedBody = await unlistedRes.json();
      expect(unlistedBody.share).toMatchObject({
        isPublic: false,
        moderationStatus: "none",
      });

      const optedInRes = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", {
          ...payload,
          title: "Immediate Public Guide",
          isPublic: true,
        }),
        env,
      );
      expect(optedInRes.status).toBe(201);
      const optedInBody = await optedInRes.json();
      expect(optedInBody.share).toMatchObject({
        isPublic: true,
        moderationStatus: "approved",
      });

      // Preview query param skips view increment cleanly
      const previewRes = await handleGetGeneratorShare(
        request(
          "GET",
          `/api/generator-shares/${optedInBody.share.shareId}?preview=1`,
        ),
        env,
        optedInBody.share.shareId,
      );
      expect(previewRes.status).toBe(200);
      const previewRow = sqlite
        .prepare("SELECT view_count FROM generator_shares WHERE share_id = ?")
        .get(optedInBody.share.shareId) as { view_count: number };
      expect(previewRow.view_count).toBe(0);

      // Missing/invalid token -> 401
      const badToken = await handleGeneratorSharesRoute(
        request(
          "PATCH",
          `/api/generator-shares/${unlistedBody.share.shareId}`,
          { isPublic: true },
          "wrong-token",
        ),
        env as any,
        `/api/generator-shares/${unlistedBody.share.shareId}`,
      );
      expect(badToken?.status).toBe(401);

      // Invalid body -> 400
      const badBody = await handleGeneratorSharesRoute(
        request(
          "PATCH",
          `/api/generator-shares/${unlistedBody.share.shareId}`,
          { isPublic: true, moderationStatus: "approved" },
          unlistedBody.managementToken,
        ),
        env as any,
        `/api/generator-shares/${unlistedBody.share.shareId}`,
      );
      expect(badBody?.status).toBe(400);

      // Disallowed origin -> 403
      const forbiddenOrigin = await handleGeneratorSharesRoute(
        new Request(
          `https://oracle.example/api/generator-shares/${unlistedBody.share.shareId}`,
          {
            method: "PATCH",
            headers: {
              Origin: "https://evil.example",
              "Content-Type": "application/json",
              Authorization: `Bearer ${unlistedBody.managementToken}`,
            },
            body: JSON.stringify({ isPublic: true }),
          },
        ),
        env as any,
        `/api/generator-shares/${unlistedBody.share.shareId}`,
      );
      expect(forbiddenOrigin?.status).toBe(403);

      // Creator opts in -> immediately approved
      const makePublic = await handleGeneratorSharesRoute(
        request(
          "PATCH",
          `/api/generator-shares/${unlistedBody.share.shareId}`,
          { isPublic: true },
          unlistedBody.managementToken,
        ),
        env as any,
        `/api/generator-shares/${unlistedBody.share.shareId}`,
      );
      expect(makePublic?.status).toBe(200);
      expect(await makePublic?.json()).toEqual({
        shareId: unlistedBody.share.shareId,
        isPublic: true,
        moderationStatus: "approved",
      });

      // Operator hides -> creator toggling off and back on cannot unhide
      sqlite
        .prepare(
          "UPDATE generator_shares SET moderation_status = 'hidden' WHERE share_id = ?",
        )
        .run(unlistedBody.share.shareId);

      const makeUnlistedWhileHidden = await handleGeneratorSharesRoute(
        request(
          "PATCH",
          `/api/generator-shares/${unlistedBody.share.shareId}`,
          { isPublic: false },
          unlistedBody.managementToken,
        ),
        env as any,
        `/api/generator-shares/${unlistedBody.share.shareId}`,
      );
      expect(makeUnlistedWhileHidden?.status).toBe(200);
      expect(await makeUnlistedWhileHidden?.json()).toEqual({
        shareId: unlistedBody.share.shareId,
        isPublic: false,
        moderationStatus: "hidden",
      });

      const makePublicWhileHidden = await handleGeneratorSharesRoute(
        request(
          "PATCH",
          `/api/generator-shares/${unlistedBody.share.shareId}`,
          { isPublic: true },
          unlistedBody.managementToken,
        ),
        env as any,
        `/api/generator-shares/${unlistedBody.share.shareId}`,
      );
      expect(makePublicWhileHidden?.status).toBe(200);
      expect(await makePublicWhileHidden?.json()).toEqual({
        shareId: unlistedBody.share.shareId,
        isPublic: true,
        moderationStatus: "hidden",
      });

      // Missing or revoked share -> 404
      expect(
        (
          await handleGeneratorSharesRoute(
            request(
              "PATCH",
              "/api/generator-shares/nonexistent-123456",
              { isPublic: true },
              "any-token",
            ),
            env as any,
            "/api/generator-shares/nonexistent-123456",
          )
        )?.status,
      ).toBe(404);

      await handleDeleteGeneratorShare(
        request(
          "DELETE",
          `/api/generator-shares/${unlistedBody.share.shareId}`,
          undefined,
          unlistedBody.managementToken,
        ),
        env,
        unlistedBody.share.shareId,
      );
      expect(
        (
          await handleGeneratorSharesRoute(
            request(
              "PATCH",
              `/api/generator-shares/${unlistedBody.share.shareId}`,
              { isPublic: true },
              unlistedBody.managementToken,
            ),
            env as any,
            `/api/generator-shares/${unlistedBody.share.shareId}`,
          )
        )?.status,
      ).toBe(404);
    } finally {
      sqlite.close();
    }
  });

  it("routes /api/generator-shares/public before :shareId, filters by generator/theme/q, paginates with featured first, and excludes hidden/unlisted/revoked", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const insertRow = (opts: {
        shareId: string;
        generatorId: string;
        title: string;
        theme: string | null;
        createdAt: string;
        isPublic: number;
        moderationStatus: string;
        featured?: number;
        revokedAt?: string | null;
        metadataJson?: string;
      }) => {
        sqlite
          .prepare(
            `INSERT INTO generator_shares (
              share_id, generator_id, title, title_search, content, metadata_json, theme,
              management_token_hash, created_at, revoked_at, view_count, is_public, moderation_status, featured
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            opts.shareId,
            opts.generatorId,
            opts.title,
            opts.title.toLowerCase(),
            "# Secret Markdown Body",
            opts.metadataJson ??
              JSON.stringify({
                description: `Summary of ${opts.title}`,
                ...(opts.theme ? { theme: opts.theme } : {}),
                generatorPath: `/generators/${opts.generatorId}`,
              }),
            opts.theme,
            "secret-management-hash",
            opts.createdAt,
            opts.revokedAt ?? null,
            5,
            opts.isPublic,
            opts.moderationStatus,
            opts.featured ?? 0,
          );
      };

      insertRow({
        shareId: "npc-unlisted-000001",
        generatorId: "npc",
        title: "Unlisted NPC",
        theme: "fantasy",
        createdAt: "2026-12-16T12:00:00.000Z",
        isPublic: 0,
        moderationStatus: "none",
      });
      insertRow({
        shareId: "npc-hidden-000002",
        generatorId: "npc",
        title: "Hidden NPC",
        theme: "fantasy",
        createdAt: "2026-12-16T12:01:00.000Z",
        isPublic: 1,
        moderationStatus: "hidden",
      });
      insertRow({
        shareId: "npc-revoked-000003",
        generatorId: "npc",
        title: "Revoked Public NPC",
        theme: "fantasy",
        createdAt: "2026-12-16T12:02:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
        revokedAt: "2026-12-16T12:05:00.000Z",
      });
      insertRow({
        shareId: "npc-pending-000004",
        generatorId: "npc",
        title: "Pending NPC",
        theme: "fantasy",
        createdAt: "2026-12-16T12:03:00.000Z",
        isPublic: 1,
        moderationStatus: "pending",
      });
      insertRow({
        shareId: "npc-corrupt-000005",
        generatorId: "npc",
        title: "Corrupt Metadata",
        theme: "fantasy",
        createdAt: "2026-12-14T12:04:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
        metadataJson: "{bad-json",
      });
      insertRow({
        shareId: "tavern-featured-000006",
        generatorId: "tavern",
        title: "The Gilded Anchor",
        theme: "Classic Fantasy",
        createdAt: "2026-12-15T10:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
        featured: 1,
      });
      insertRow({
        shareId: "npc-id-theme-000007",
        generatorId: "npc",
        title: "Kaelen 100% Ward",
        theme: "fantasy",
        createdAt: "2026-12-16T10:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
      });
      insertRow({
        shareId: "heist-noir-000008",
        generatorId: "heist",
        title: "Velvet Vault",
        theme: "Vampire / Gothic Noir",
        createdAt: "2026-12-16T10:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
      });

      // Route precedence: POST/PATCH/DELETE on /api/generator-shares/public returns 405, never 404 share-not-found
      for (const method of ["POST", "PATCH", "DELETE"]) {
        const res = await handleGeneratorSharesRoute(
          request(
            method,
            "/api/generator-shares/public",
            { isPublic: true },
            "tok",
          ),
          env as any,
          "/api/generator-shares/public",
        );
        expect(res?.status).toBe(405);
      }

      // Page 1 (limit=2): featured row first, then newest non-featured tie-broken by share_id DESC
      const page1Res = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public?limit=2"),
        env as any,
        "/api/generator-shares/public",
      );
      expect(page1Res?.status).toBe(200);
      expect(page1Res?.headers.get("X-Robots-Tag")).toBe("noindex, follow");
      expect(page1Res?.headers.get("Cache-Control")).toBe("no-store");
      expect(page1Res?.headers.get("Access-Control-Allow-Origin")).toBe("*");
      const page1Text = await page1Res!.text();
      expect(page1Text).not.toContain("Secret Markdown Body");
      expect(page1Text).not.toContain("secret-management-hash");
      const page1 = PublicShareGalleryResponseSchema.parse(
        JSON.parse(page1Text),
      );
      expect(page1.items.map((i) => i.shareId)).toEqual([
        "tavern-featured-000006",
        "npc-id-theme-000007",
      ]);
      expect(page1.cursor).toBe(
        "0|2026-12-16T10:00:00.000Z|npc-id-theme-000007",
      );

      const page2Res = await handleGeneratorSharesRoute(
        request(
          "GET",
          `/api/generator-shares/public?limit=2&cursor=${encodeURIComponent(page1.cursor!)}`,
        ),
        env as any,
        "/api/generator-shares/public",
      );
      const page2 = PublicShareGalleryResponseSchema.parse(
        await page2Res!.json(),
      );
      expect(page2.items.map((i) => i.shareId)).toEqual(["heist-noir-000008"]);
      expect(page2.cursor).toBeNull();

      // Theme alias matching: "fantasy" matches both "Classic Fantasy" and "fantasy"
      const fantasyRes = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public?theme=fantasy"),
        env as any,
        "/api/generator-shares/public",
      );
      const fantasy = PublicShareGalleryResponseSchema.parse(
        await fantasyRes!.json(),
      );
      expect(fantasy.items.map((i) => i.shareId)).toEqual([
        "tavern-featured-000006",
        "npc-id-theme-000007",
      ]);

      // Gothic Horror hub slug matches legacy "Vampire / Gothic Noir"
      const gothicRes = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public?theme=gothic-horror"),
        env as any,
        "/api/generator-shares/public",
      );
      const gothic = PublicShareGalleryResponseSchema.parse(
        await gothicRes!.json(),
      );
      expect(gothic.items.map((i) => i.shareId)).toEqual(["heist-noir-000008"]);

      // Generator & q search (with LIKE % escape)
      const qRes = await handleGeneratorSharesRoute(
        request(
          "GET",
          `/api/generator-shares/public?generatorId=npc&q=${encodeURIComponent("100%")}`,
        ),
        env as any,
        "/api/generator-shares/public",
      );
      const qBody = PublicShareGalleryResponseSchema.parse(await qRes!.json());
      expect(qBody.items.map((i) => i.shareId)).toEqual([
        "npc-id-theme-000007",
      ]);

      // Validation errors -> 400
      for (const badPath of [
        "/api/generator-shares/public?limit=0",
        "/api/generator-shares/public?limit=51",
        "/api/generator-shares/public?generatorId=bad/id",
        "/api/generator-shares/public?cursor=bogus",
      ]) {
        const res = await handleGeneratorSharesRoute(
          request("GET", badPath),
          env as any,
          "/api/generator-shares/public",
        );
        expect(res?.status).toBe(400);
      }
    } finally {
      sqlite.close();
    }
  });

  it("preserves admin hidden moderation_status atomically if admin hides between creator read and write", async () => {
    const { env, sqlite } = createTestEnv();
    try {
      const createdRes = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", payload),
        env,
        { randomBytes: () => Uint8Array.from([0xaa, 0xbb, 0xcc]) },
      );
      const created = (await createdRes.json()) as {
        share: { shareId: string };
        managementToken: string;
      };
      const shareId = created.share.shareId;

      const basePrepare = env.ANSWER_AGGREGATES.prepare;
      let interleavedAdminHide = false;
      const racingDb = {
        prepare(query: string) {
          const stmt = basePrepare(query);
          if (
            !interleavedAdminHide &&
            query.startsWith("UPDATE generator_shares")
          ) {
            interleavedAdminHide = true;
            return {
              bind: (...values: unknown[]) => ({
                run: async () => {
                  // Admin hides the share after creator PATCH read the prior 'none' status.
                  sqlite
                    .prepare(
                      "UPDATE generator_shares SET moderation_status = 'hidden' WHERE share_id = ?",
                    )
                    .run(shareId);
                  return stmt.bind(...values).run();
                },
                all: stmt.bind(...values).all,
              }),
            };
          }
          return stmt;
        },
      };

      const patchRes = await handleGeneratorSharesRoute(
        request(
          "PATCH",
          `/api/generator-shares/${shareId}`,
          { isPublic: true },
          created.managementToken,
        ),
        { ...env, ANSWER_AGGREGATES: racingDb } as any,
        `/api/generator-shares/${shareId}`,
      );
      expect(patchRes?.status).toBe(200);
      expect(await patchRes?.json()).toMatchObject({
        shareId,
        isPublic: true,
        moderationStatus: "hidden",
      });

      const galleryRes = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public"),
        env as any,
        "/api/generator-shares/public",
      );
      const gallery = PublicShareGalleryResponseSchema.parse(
        await galleryRes?.json(),
      );
      expect(gallery.items).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("scans past leading invalid metadata rows up to the batch bound and emits a valid cursor", async () => {
    const { env, sqlite } = createTestEnv();
    try {
      const insertRow = sqlite.prepare(`
        INSERT INTO generator_shares (
          share_id, generator_id, title, title_search, content, metadata_json, theme,
          management_token_hash, created_at, revoked_at, view_count, is_public, moderation_status, featured
        ) VALUES (?, 'npc', ?, ?, '# Body', ?, 'fantasy', 'hash', ?, NULL, 0, 1, 'approved', 0)
      `);

      // Seed 6 corrupt leading rows followed by 2 valid older shares
      for (let i = 1; i <= 6; i++) {
        insertRow.run(
          `npc-corrupt-${i}`,
          `Corrupt ${i}`,
          `corrupt ${i}`,
          '{"broken":true}',
          `2026-12-16T12:00:0${9 - i}.000Z`,
        );
      }
      insertRow.run(
        "npc-valid-newer-1",
        "Valid Newer",
        "valid newer",
        JSON.stringify({ generatorPath: "/generators/npc", theme: "fantasy" }),
        "2026-12-16T11:00:00.000Z",
      );
      insertRow.run(
        "npc-valid-older-2",
        "Valid Older",
        "valid older",
        JSON.stringify({ generatorPath: "/generators/npc", theme: "fantasy" }),
        "2026-12-16T10:00:00.000Z",
      );

      // With limit=2, 2 rows per batch x 5 batches reaches both valid rows in one response.
      const res2 = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public?limit=2"),
        env as any,
        "/api/generator-shares/public",
      );
      expect(res2?.status).toBe(200);
      const body2 = PublicShareGalleryResponseSchema.parse(await res2?.json());
      expect(body2.items.map((item) => item.shareId)).toEqual([
        "npc-valid-newer-1",
        "npc-valid-older-2",
      ]);
      expect(body2.cursor).toBeNull();

      // With limit=1 (5 batches = 5 rows), corrupt-1..5 exhausts the scan bound
      // and returns an empty items page with a non-null continuation cursor.
      const res1 = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public?limit=1"),
        env as any,
        "/api/generator-shares/public",
      );
      const body1 = PublicShareGalleryResponseSchema.parse(await res1?.json());
      expect(body1.items).toEqual([]);
      expect(body1.cursor).toBeTruthy();

      const nextRes1 = await handleGeneratorSharesRoute(
        request(
          "GET",
          `/api/generator-shares/public?limit=1&cursor=${encodeURIComponent(body1.cursor!)}`,
        ),
        env as any,
        "/api/generator-shares/public",
      );
      const nextBody1 = PublicShareGalleryResponseSchema.parse(
        await nextRes1?.json(),
      );
      expect(nextBody1.items.map((item) => item.shareId)).toEqual([
        "npc-valid-newer-1",
      ]);
    } finally {
      sqlite.close();
    }
  });

  it("serves edge-cached /api/generator-shares/public/counts excluding unlisted, pending, hidden, and revoked rows", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const insertRow = sqlite.prepare(`
        INSERT INTO generator_shares (
          share_id, generator_id, title, title_search, content, metadata_json, theme,
          management_token_hash, created_at, revoked_at, view_count, is_public, moderation_status, featured
        ) VALUES (?, ?, ?, ?, '# Body', ?, 'fantasy', 'hash', ?, ?, 0, ?, ?, 0)
      `);

      const seed = (opts: {
        shareId: string;
        generatorId: string;
        isPublic: number;
        moderationStatus: string;
        revokedAt?: string | null;
      }) => {
        insertRow.run(
          opts.shareId,
          opts.generatorId,
          opts.shareId,
          opts.shareId,
          JSON.stringify({ generatorPath: `/generators/${opts.generatorId}` }),
          "2026-12-16T12:00:00.000Z",
          opts.revokedAt ?? null,
          opts.isPublic,
          opts.moderationStatus,
        );
      };

      // Included rows: 2 npc, 1 bbeg-generator
      seed({
        shareId: "npc-pub-1",
        generatorId: "npc",
        isPublic: 1,
        moderationStatus: "approved",
      });
      seed({
        shareId: "npc-pub-2",
        generatorId: "npc",
        isPublic: 1,
        moderationStatus: "approved",
      });
      seed({
        shareId: "bbeg-pub-1",
        generatorId: "bbeg-generator",
        isPublic: 1,
        moderationStatus: "approved",
      });

      // Excluded rows: unlisted, pending, hidden, revoked
      seed({
        shareId: "npc-unlisted-1",
        generatorId: "npc",
        isPublic: 0,
        moderationStatus: "none",
      });
      seed({
        shareId: "npc-pending-1",
        generatorId: "npc",
        isPublic: 1,
        moderationStatus: "pending",
      });
      seed({
        shareId: "npc-hidden-1",
        generatorId: "npc",
        isPublic: 1,
        moderationStatus: "hidden",
      });
      seed({
        shareId: "tavern-revoked-1",
        generatorId: "tavern",
        isPublic: 1,
        moderationStatus: "approved",
        revokedAt: "2026-12-16T13:00:00.000Z",
      });

      // Method guard before :shareId
      for (const method of ["POST", "PATCH", "DELETE"]) {
        const res = await handleGeneratorSharesRoute(
          request(method, "/api/generator-shares/public/counts"),
          env as any,
          "/api/generator-shares/public/counts",
        );
        expect(res?.status).toBe(405);
      }

      // Direct D1 read when caches is unavailable
      const res = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public/counts"),
        env as any,
        "/api/generator-shares/public/counts",
      );
      expect(res?.status).toBe(200);
      expect(res?.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(res?.headers.get("Content-Type")).toBe("application/json");
      expect(res?.headers.get("Cache-Control")).toBe("public, max-age=300");
      expect(res?.headers.get("X-Robots-Tag")).toBe("noindex, follow");
      expect(
        PublicShareGeneratorCountsResponseSchema.parse(await res?.json()),
      ).toEqual({
        counts: { npc: 2, "bbeg-generator": 1 },
      });

      // Missing D1 -> 500 with Cache-Control: no-store
      const missingDbRes = await handleGeneratorSharesRoute(
        request("GET", "/api/generator-shares/public/counts"),
        { BUCKET: env.BUCKET } as any,
        "/api/generator-shares/public/counts",
      );
      expect(missingDbRes?.status).toBe(500);
      expect(missingDbRes?.headers.get("Cache-Control")).toBe("no-store");

      // Edge cache read-through + put-through via caches.default
      const cacheStore = new Map<string, Response>();
      const matchMock = vi.fn(
        async (key: Request) => cacheStore.get(key.url)?.clone() ?? undefined,
      );
      const putMock = vi.fn(async (key: Request, value: Response) => {
        cacheStore.set(key.url, value);
      });
      vi.stubGlobal("caches", {
        default: { match: matchMock, put: putMock },
      });
      try {
        const pending: Promise<unknown>[] = [];
        const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) };

        const first = await handleGeneratorSharesRoute(
          request("GET", "/api/generator-shares/public/counts"),
          env as any,
          "/api/generator-shares/public/counts",
          ctx,
        );
        await Promise.all(pending);
        expect(first?.status).toBe(200);
        expect(matchMock).toHaveBeenCalledTimes(1);
        expect(putMock).toHaveBeenCalledTimes(1);

        // Mutate DB; second call must be served from edge cache without hitting DB
        seed({
          shareId: "tavern-new-1",
          generatorId: "tavern",
          isPublic: 1,
          moderationStatus: "approved",
        });
        const cached = await handleGeneratorSharesRoute(
          request("GET", "/api/generator-shares/public/counts"),
          env as any,
          "/api/generator-shares/public/counts",
          ctx,
        );
        expect(cached?.status).toBe(200);
        expect(matchMock).toHaveBeenCalledTimes(2);
        expect(putMock).toHaveBeenCalledTimes(1);
        expect(await cached?.json()).toEqual({
          counts: { npc: 2, "bbeg-generator": 1 },
        });

        // Query-string variants must hit the same canonical edge cache key
        const queryVariant = await handleGeneratorSharesRoute(
          request("GET", "/api/generator-shares/public/counts?bust=123"),
          env as any,
          "/api/generator-shares/public/counts",
          ctx,
        );
        expect(queryVariant?.status).toBe(200);
        expect(matchMock).toHaveBeenCalledTimes(3);
        expect(putMock).toHaveBeenCalledTimes(1);
        expect(await queryVariant?.json()).toEqual({
          counts: { npc: 2, "bbeg-generator": 1 },
        });
      } finally {
        vi.unstubAllGlobals();
      }
    } finally {
      sqlite.close();
    }
  });

  it("persists and serves spoiler-free adventureTopology across POST, GET, and GET /public while rejecting GM spoiler fields and oversized payloads", async () => {
    const { sqlite, env } = createTestEnv();
    try {
      const adventureTopology = {
        shapeLabel: "Locked Citadel",
        hasTravelTimes: true,
        unit: "watches",
        clock: {
          mode: "time" as const,
          unit: "watches",
          length: 6,
          unitLasts: "4 hours",
          fastestRouteCost: 4,
          spareBudget: 2,
          delayCost: 1,
          hasTravelTimes: true,
        },
        nodes: [
          {
            id: "loc-1",
            title: "Sunken Causeway",
            act: 1 as const,
            tier: "entry" as const,
            detailState: "detailed" as const,
            isEntry: true,
            isCrucible: false,
            connectsTo: ["Sanctum"],
          },
          {
            id: "loc-2",
            title: "Sanctum",
            act: 4 as const,
            tier: "crucible" as const,
            detailState: "detailed" as const,
            isEntry: false,
            isCrucible: true,
            gatedBy: "Sexton Seal",
            connectsTo: [],
          },
        ],
        edges: [
          {
            id: "edge-0",
            from: "loc-1",
            to: "loc-2",
            twoWay: true,
            status: "locked" as const,
            cost: 2,
            unit: "watches",
            opensAt: "Act 2",
            gatedBy: "Sexton Seal",
            pastLockCost: 1.5,
          },
        ],
        discoveries: [
          {
            id: "clue-1",
            title: "Tide Ledger",
            foundAt: ["Sunken Causeway"],
            opens: "Sanctum",
          },
        ],
      };

      const adventurePayload = {
        generatorId: "adventure-generator",
        title: "The Sunken Causeway",
        content: "# The Sunken Causeway\n\n## Cold Open\nRain lashes the pier.",
        isPublic: true,
        metadata: {
          description: "Tidal ruins under a six-watch deadline.",
          theme: "fantasy",
          generatorPath: "/generators/adventure-generator",
          adventureTopology,
        },
      };

      const created = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", adventurePayload),
        env,
      );
      expect(created.status).toBe(201);
      const createdBody = await created.json();
      expect(createdBody.share.metadata.adventureTopology).toEqual(
        adventureTopology,
      );

      const shareId = createdBody.share.shareId;
      const read = await handleGetGeneratorShare(
        request("GET", `/api/generator-shares/${shareId}?preview=1`),
        env,
        shareId,
      );
      expect(read.status).toBe(200);
      const readBody = await read.json();
      expect(readBody.metadata.adventureTopology).toEqual(adventureTopology);

      const galleryRes = await handleGeneratorSharesRoute(
        request(
          "GET",
          "/api/generator-shares/public?generatorId=adventure-generator",
        ),
        env as any,
        "/api/generator-shares/public",
      );
      expect(galleryRes?.status).toBe(200);
      const gallery = PublicShareGalleryResponseSchema.parse(
        await galleryRes?.json(),
      );
      expect(gallery.items).toHaveLength(1);
      expect(gallery.items[0].metadata.adventureTopology).toEqual(
        adventureTopology,
      );

      // Forbidden GM spoiler fields must return 400 and never persist to D1.
      for (const spoilerCase of [
        { hiddenTruth: "The mayor is the lich" },
        { villainMotive: "Harvest the tide" },
        { midpointTurn: "The causeway collapses" },
        { gmNote: "Keep pressure on Act 2" },
        { secret: "Underground tunnel" },
        {
          clock: {
            ...adventureTopology.clock,
            midpointCost: 3,
          },
        },
      ]) {
        const invalidRes = await handleCreateGeneratorShare(
          request("POST", "/api/generator-shares", {
            ...adventurePayload,
            metadata: {
              ...adventurePayload.metadata,
              adventureTopology: {
                ...adventureTopology,
                ...spoilerCase,
              },
            },
          }),
          env,
        );
        expect(invalidRes.status).toBe(400);
      }

      // Combined share payload > 64 KiB with adventureTopology must return 413.
      const tooLargeRes = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", {
          ...adventurePayload,
          content: "x".repeat(64 * 1024),
        }),
        env,
      );
      expect(tooLargeRes.status).toBe(413);

      const countRow = sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM generator_shares WHERE generator_id = 'adventure-generator'",
        )
        .get() as { n: number };
      expect(countRow.n).toBe(1);
    } finally {
      sqlite.close();
    }
  });
});
