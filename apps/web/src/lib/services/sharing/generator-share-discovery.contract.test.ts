/**
 * @vitest-environment node
 *
 * Cross-layer contract test (#6235): wires `GeneratorShareService` into the
 * real `oracle-proxy` `handleGeneratorSharesRoute` backed by real SQLite
 * (`0014_generator_shares.sql` + `0018_generator_shares_public_gallery.sql`).
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  PublicShareGalleryResponseSchema,
  PublicShareGeneratorCountsResponseSchema,
} from "schema";
import { handleGeneratorSharesRoute } from "../../../../../workers/oracle-proxy/src/generator-shares";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import { GeneratorShareService } from "./GeneratorShareService";

const WORKER_BASE = "https://oracle-proxy.test";

function createContractEnv() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL(
        "../../../../../workers/oracle-proxy/migrations/0014_generator_shares.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL(
        "../../../../../workers/oracle-proxy/migrations/0018_generator_shares_public_gallery.sql",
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

  const env = {
    ANSWER_AGGREGATES: db,
    ALLOWED_ORIGINS: "https://codexcryptica.com",
  } as unknown as Env;

  return { sqlite, env };
}

function workerFetch(env: Env): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const response = await handleGeneratorSharesRoute(
      new Request(url, init),
      env,
      url.pathname,
    );
    if (!response) {
      throw new Error(`Unhandled route ${url.pathname}`);
    }
    return response;
  }) as typeof fetch;
}

describe("Generator share discovery cross-layer contract (#6235)", () => {
  it("computes public generator counts and filtered related shares against real SQLite migrations", async () => {
    const { sqlite, env } = createContractEnv();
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
        title: string;
        createdAt: string;
        isPublic: number;
        moderationStatus: string;
        revokedAt?: string | null;
      }) => {
        insertRow.run(
          opts.shareId,
          opts.generatorId,
          opts.title,
          opts.title.toLowerCase(),
          JSON.stringify({
            description: `Summary of ${opts.title}`,
            theme: "fantasy",
            generatorPath: `/generators/${opts.generatorId}`,
          }),
          opts.createdAt,
          opts.revokedAt ?? null,
          opts.isPublic,
          opts.moderationStatus,
        );
      };

      // Public approved NPC shares (should be counted & listed)
      seed({
        shareId: "npc-public-1",
        generatorId: "npc",
        title: "Public NPC 1",
        createdAt: "2026-12-16T10:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
      });
      seed({
        shareId: "npc-public-2",
        generatorId: "npc",
        title: "Public NPC 2",
        createdAt: "2026-12-16T11:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
      });

      // Unlisted / pending / hidden / revoked NPC shares (must never be counted or listed)
      seed({
        shareId: "npc-unlisted-1",
        generatorId: "npc",
        title: "Unlisted NPC",
        createdAt: "2026-12-16T12:00:00.000Z",
        isPublic: 0,
        moderationStatus: "none",
      });
      seed({
        shareId: "npc-pending-1",
        generatorId: "npc",
        title: "Pending NPC",
        createdAt: "2026-12-16T13:00:00.000Z",
        isPublic: 1,
        moderationStatus: "pending",
      });
      seed({
        shareId: "npc-hidden-1",
        generatorId: "npc",
        title: "Hidden NPC",
        createdAt: "2026-12-16T14:00:00.000Z",
        isPublic: 1,
        moderationStatus: "hidden",
      });
      seed({
        shareId: "npc-revoked-1",
        generatorId: "npc",
        title: "Revoked NPC",
        createdAt: "2026-12-16T15:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
        revokedAt: "2026-12-16T16:00:00.000Z",
      });

      // Another generator with 1 public approved share + 1 revoked share
      seed({
        shareId: "adventure-idea-1",
        generatorId: "adventure-idea-generator",
        title: "Sunken Archive",
        createdAt: "2026-12-16T09:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
      });
      seed({
        shareId: "tavern-revoked-1",
        generatorId: "tavern",
        title: "Revoked Tavern",
        createdAt: "2026-12-16T09:30:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
        revokedAt: "2026-12-16T09:45:00.000Z",
      });

      const storage = new Map<string, string>();
      const service = new GeneratorShareService({
        fetch: workerFetch(env),
        baseUrl: WORKER_BASE,
        storage: {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => void storage.set(key, value),
          removeItem: (key) => void storage.delete(key),
        },
      });

      const counts = await service.getPublicGeneratorCounts();
      expect(
        PublicShareGeneratorCountsResponseSchema.parse({ counts }),
      ).toEqual({
        counts: {
          npc: 2,
          "adventure-idea-generator": 1,
        },
      });
      expect(counts).not.toHaveProperty("tavern");

      // Unlisted share page ("npc-unlisted-1") querying its own generatorId receives
      // only public approved shares and never unlisted/pending/hidden/revoked ones.
      const unlistedShare = await service.get("npc-unlisted-1");
      expect(unlistedShare?.generatorId).toBe("npc");
      const related = await service.listPublic({
        generatorId: unlistedShare!.generatorId,
        limit: 4,
      });
      expect(PublicShareGalleryResponseSchema.parse(related)).toEqual(related);
      expect(related.items.map((item) => item.shareId)).toEqual([
        "npc-public-2",
        "npc-public-1",
      ]);
    } finally {
      sqlite.close();
    }
  });
});
