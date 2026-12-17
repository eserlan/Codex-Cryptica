/**
 * @vitest-environment node
 *
 * Cross-layer contract test (#5985): wires `AdminSharesService` and
 * `AdminConsoleService` through a CORS-enforcing browser fetch simulator into
 * the real `oracle-proxy` `handleCorsPreflight` + `handleAdminRoutes` +
 * `handleGeneratorSharesRoute` backed by real SQLite (`0014_generator_shares.sql`)
 * and in-memory R2.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { AdminConsoleError, AdminConsoleService } from "./admin-console";
import { AdminSharesService } from "./admin-shares";
import { handleAdminRoutes } from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork-http";
import { handleCorsPreflight } from "../../../../../workers/oracle-proxy/src/cors";
import {
  getGeneratorShareKey,
  handleCreateGeneratorShare,
  handleGeneratorSharesRoute,
  handleGetGeneratorShare,
} from "../../../../../workers/oracle-proxy/src/generator-shares";
import { GeneratorShareService } from "../sharing/GeneratorShareService";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";

const ADMIN_TOKEN = "contract-admin-token";
const WORKER_BASE = "https://oracle-proxy.test";
const ALLOWED_ORIGIN = "https://staging.codexcryptica.com";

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
  const env: AdminArtworkEnv & { BUCKET: Bucket } = {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    ANSWER_AGGREGATES: db,
    ALLOWED_ORIGINS: ALLOWED_ORIGIN,
  };
  return { sqlite, env };
}

function browserCorsFetch(origin: string, env: AdminArtworkEnv): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = (init?.method ?? "GET").toUpperCase();
    const requestHeaders = new Headers(init?.headers);
    const requestedHeaders = [...requestHeaders.keys()].filter(
      (name) =>
        !["accept", "accept-language", "content-language", "origin"].includes(
          name,
        ),
    );
    requestHeaders.set("Origin", origin);
    const preflightResponse = handleCorsPreflight(
      new Request(url, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": method,
          ...(requestedHeaders.length
            ? { "Access-Control-Request-Headers": requestedHeaders.join(", ") }
            : {}),
        },
      }),
      env,
    );
    if (
      preflightResponse.headers.get("Access-Control-Allow-Origin") !== origin
    ) {
      throw new TypeError("CORS preflight failed");
    }

    const response =
      (await handleAdminRoutes(
        new Request(url, { ...init, method, headers: requestHeaders }),
        env,
        url.pathname,
      )) ??
      (await handleGeneratorSharesRoute(
        new Request(url, { ...init, method, headers: requestHeaders }),
        env as any,
        url.pathname,
      ));
    if (!response) throw new Error(`Unhandled route ${url.pathname}`);
    const allowOrigin = response.headers.get("Access-Control-Allow-Origin");
    if (allowOrigin !== origin && allowOrigin !== "*") {
      throw new TypeError("CORS response missing Access-Control-Allow-Origin");
    }
    return response;
  }) as typeof fetch;
}

describe("Admin shares cross-layer contract (#5985)", () => {
  it("lists D1 shares with view counts, revokes them over CORS, writes share.revoke audit, and handles legacy R2", async () => {
    const { sqlite, env } = createContractEnv();
    try {
      // 1. Create a share via public D1 handler
      const createdRes = await handleCreateGeneratorShare(
        new Request(`${WORKER_BASE}/api/generator-shares`, {
          method: "POST",
          headers: {
            Origin: ALLOWED_ORIGIN,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            generatorId: "npc",
            title: "Mara Venn",
            content: "# Secret Markdown Body",
            metadata: {
              description: "Wayfarer.",
              theme: "fantasy",
              generatorPath: "/generators/npc",
            },
          }),
        }),
        env,
      );
      expect(createdRes.status).toBe(201);
      const { share } = (await createdRes.json()) as {
        share: { shareId: string };
      };

      // 2. Public GET increments view_count; OG preview GET does not
      await handleGetGeneratorShare(
        new Request(`${WORKER_BASE}/api/generator-shares/${share.shareId}`),
        env,
        share.shareId,
      );
      await handleGetGeneratorShare(
        new Request(`${WORKER_BASE}/api/generator-shares/${share.shareId}`, {
          headers: { "X-Codex-Share-Og": "1" },
        }),
        env,
        share.shareId,
      );

      // 3. AdminSharesService lists over real CORS + D1
      const corsFetch = browserCorsFetch(ALLOWED_ORIGIN, env);
      const sharesService = new AdminSharesService(corsFetch, WORKER_BASE);
      const consoleService = new AdminConsoleService(corsFetch, WORKER_BASE);

      const list = await sharesService.list(ADMIN_TOKEN, {
        status: "active",
        generatorId: "npc",
        q: "mara",
      });
      expect(list.items).toHaveLength(1);
      expect(list.items[0]).toMatchObject({
        shareId: share.shareId,
        generatorId: "npc",
        title: "Mara Venn",
        theme: "fantasy",
        viewCount: 1,
        status: "active",
        revokedAt: null,
      });
      expect(list.items[0]).not.toHaveProperty("content");

      // 4. Revoke D1 share via AdminSharesService
      const revoked = await sharesService.revoke(ADMIN_TOKEN, share.shareId);
      expect(revoked).toMatchObject({
        revoked: true,
        alreadyRevoked: false,
        source: "d1",
      });

      // Public GET now returns 404
      const afterRevoke = await handleGetGeneratorShare(
        new Request(`${WORKER_BASE}/api/generator-shares/${share.shareId}`),
        env,
        share.shareId,
      );
      expect(afterRevoke.status).toBe(404);

      // Audit log shows share.revoke without leaking share title/content
      const audit = await consoleService.listAudit(ADMIN_TOKEN, null);
      expect(audit.entries).toHaveLength(1);
      expect(audit.entries[0]).toMatchObject({
        action: "share.revoke",
        target: { kind: "share", id: share.shareId },
      });

      // 5. Legacy R2 share deletion fallback
      const legacyId = "npc-legacy-999111";
      await env.BUCKET.put(
        getGeneratorShareKey(legacyId),
        JSON.stringify({ shareId: legacyId }),
      );
      const legacyRevoke = await sharesService.revoke(ADMIN_TOKEN, legacyId);
      expect(legacyRevoke).toMatchObject({
        revoked: true,
        source: "r2",
      });
      expect(env.BUCKET.store.has(getGeneratorShareKey(legacyId))).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("rejects wrong admin tokens with 404 and disallowed origins at CORS preflight", async () => {
    const { sqlite, env } = createContractEnv();
    try {
      const sharesService = new AdminSharesService(
        browserCorsFetch(ALLOWED_ORIGIN, env),
        WORKER_BASE,
      );
      const err = await sharesService
        .list("wrong-token")
        .catch((cause) => cause);
      expect(err).toBeInstanceOf(AdminConsoleError);
      expect(err.status).toBe(404);

      const evilService = new AdminSharesService(
        browserCorsFetch("https://evil.example", env),
        WORKER_BASE,
      );
      const corsErr = await evilService
        .list(ADMIN_TOKEN)
        .catch((cause) => cause);
      expect(corsErr).toBeInstanceOf(AdminConsoleError);
      expect(corsErr.details).toEqual({ code: "NETWORK_ERROR" });
    } finally {
      sqlite.close();
    }
  });

  it("caps generated shareId at 256 chars so max-length generatorId + title still paginate and revoke", async () => {
    const { sqlite, env } = createContractEnv();
    try {
      const sharesService = new AdminSharesService(
        browserCorsFetch(ALLOWED_ORIGIN, env),
        WORKER_BASE,
      );

      const maxGeneratorId = "g".repeat(80);
      const maxTitle = "Long Title ".repeat(18).slice(0, 200);
      const createShare = async (suffix: string) => {
        const res = await handleCreateGeneratorShare(
          new Request(`${WORKER_BASE}/api/generator-shares`, {
            method: "POST",
            headers: {
              Origin: ALLOWED_ORIGIN,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              generatorId: maxGeneratorId,
              title: maxTitle,
              content: `# Body ${suffix}`,
              metadata: {
                description: `Description ${suffix}`,
                theme: "fantasy",
                generatorPath: "/generators/npc",
              },
            }),
          }),
          env,
        );
        expect(res.status).toBe(201);
        const body = (await res.json()) as { share: { shareId: string } };
        return body.share.shareId;
      };

      const firstId = await createShare("first");
      expect(firstId.length).toBeLessThanOrEqual(256);

      const secondId = await createShare("second");
      expect(secondId.length).toBeLessThanOrEqual(256);

      const page1 = await sharesService.list(ADMIN_TOKEN, { limit: 1 });
      expect(page1.items).toHaveLength(1);
      expect(page1.cursor).toBeTruthy();

      const page2 = await sharesService.list(ADMIN_TOKEN, {
        limit: 1,
        cursor: page1.cursor,
      });
      expect(page2.items).toHaveLength(1);

      const revoked = await sharesService.revoke(ADMIN_TOKEN, firstId);
      expect(revoked.revoked).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("wires GeneratorShareService visibility opt-in, public gallery read, and AdminSharesService hide/restore/feature over real CORS + SQLite", async () => {
    const { sqlite, env } = createContractEnv();
    try {
      const storage = new Map<string, string>();
      const corsFetch = browserCorsFetch(ALLOWED_ORIGIN, env);
      const clientShares = new GeneratorShareService({
        fetch: corsFetch,
        baseUrl: WORKER_BASE,
        storage: {
          getItem: (k) => storage.get(k) ?? null,
          setItem: (k, v) => void storage.set(k, v),
          removeItem: (k) => void storage.delete(k),
        },
      });
      const adminShares = new AdminSharesService(corsFetch, WORKER_BASE);
      const consoleService = new AdminConsoleService(corsFetch, WORKER_BASE);

      const created = await clientShares.create({
        generatorId: "npc",
        title: "Kaelen Stormwind",
        content: "# Kaelen",
        metadata: {
          description: "Stormwarden",
          theme: "fantasy",
          generatorPath: "/generators/npc",
        },
      });

      expect((await clientShares.listPublic()).items).toEqual([]);

      await clientShares.updateVisibility(created.share.shareId, true);
      expect(
        (await clientShares.listPublic()).items.map((i) => i.shareId),
      ).toEqual([created.share.shareId]);

      await adminShares.moderate(ADMIN_TOKEN, created.share.shareId, {
        moderationStatus: "hidden",
      });
      expect((await clientShares.listPublic()).items).toEqual([]);

      // Creator toggling off/on cannot clear admin hidden status
      await clientShares.updateVisibility(created.share.shareId, false);
      const stuck = await clientShares.updateVisibility(
        created.share.shareId,
        true,
      );
      expect(stuck.moderationStatus).toBe("hidden");
      expect((await clientShares.listPublic()).items).toEqual([]);

      await adminShares.moderate(ADMIN_TOKEN, created.share.shareId, {
        moderationStatus: "approved",
        featured: true,
      });
      const gallery = await clientShares.listPublic();
      expect(gallery.items).toHaveLength(1);
      expect(gallery.items[0].featured).toBe(true);

      const audit = await consoleService.listAudit(ADMIN_TOKEN, null);
      expect(audit.entries.map((e) => e.action)).toEqual(
        expect.arrayContaining([
          "share.hide",
          "share.approve",
          "share.feature",
        ]),
      );
    } finally {
      sqlite.close();
    }
  });
});
