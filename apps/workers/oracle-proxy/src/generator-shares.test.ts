import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import {
  getGeneratorShareKey,
  handleCreateGeneratorShare,
  handleDeleteGeneratorShare,
  handleGetGeneratorShare,
} from "./generator-shares";

function createTestEnv() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL("../migrations/0014_generator_shares.sql", import.meta.url),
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
});
