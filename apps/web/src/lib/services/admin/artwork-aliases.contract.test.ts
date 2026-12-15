// @vitest-environment node
/**
 * Real cross-layer contract test (#5991):
 * CORS preflight + D1 `0015_artwork_cue_aliases.sql` + `handleAdminRoutes`
 * (`/api/admin/artwork/aliases`, `/api/admin/audit`) + `ArtworkAliasesService`
 * + `GET /api/artwork-catalogue` + `ArtworkCatalogueLoader` + `ArtworkCatalogueService`
 * + `selectIllustration`.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { selectIllustration } from "@codex/adventure-artwork-engine";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork";
import { handleAdminRoutes } from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { D1DatabaseLike } from "../../../../../workers/oracle-proxy/src/answer-aggregates";
import { handleArtworkCatalogueRoute } from "../../../../../workers/oracle-proxy/src/artwork-catalogue";
import { handleCorsPreflight } from "../../../../../workers/oracle-proxy/src/cors";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import { ArtworkCatalogueLoader } from "../adventure/artwork/artwork-catalogue-loader";
import { ArtworkCatalogueService } from "../adventure/artwork/catalogue-service";
import { ArtworkAliasesService } from "./artwork-aliases";

const ADMIN_TOKEN = "alias-contract-admin-token";
const WORKER_BASE = "https://oracle-proxy.test";
const STAGING_ORIGIN = "https://staging.codexcryptica.com";
const MIGRATIONS = [
  "0008_artwork_vocabulary_admin.sql",
  "0009_artwork_catalogue_assets.sql",
  "0010_artwork_catalogue_source.sql",
  "0015_artwork_cue_aliases.sql",
];

const openDbs: DatabaseSync[] = [];
afterEach(() => openDbs.splice(0).forEach((db) => db.close()));

function makeD1(): D1DatabaseLike {
  const sqlite = new DatabaseSync(":memory:");
  openDbs.push(sqlite);
  for (const name of MIGRATIONS) {
    sqlite.exec(
      readFileSync(
        new URL(
          `../../../../../workers/oracle-proxy/migrations/${name}`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
  }
  return {
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          const args = values as SQLInputValue[];
          const exec = () => {
            const res = stmt.run(...args);
            return { success: true, meta: { changes: Number(res.changes) } };
          };
          return {
            exec,
            run: async () => exec(),
            all: async <T>() => ({ results: stmt.all(...args) as T[] }),
          };
        },
      };
    },
  };
}

function makeFetch(
  env: AdminArtworkEnv & Env,
  origin = STAGING_ORIGIN,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url,
    );
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    if (!headers.has("Origin") && init?.credentials !== "omit") {
      headers.set("Origin", origin);
    }

    if (method !== "GET" && headers.has("Origin")) {
      const preflight = handleCorsPreflight(
        new Request(url, { method: "OPTIONS", headers }),
        env,
      );
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    }

    const req = new Request(url, {
      method,
      headers,
      body: init?.body ?? undefined,
    });
    const res =
      (await handleArtworkCatalogueRoute(req, env, url.pathname)) ??
      (await handleAdminRoutes(req, env, url.pathname));
    if (!res) throw new Error(`Unhandled route: ${method} ${url.pathname}`);
    return res;
  }) as typeof fetch;
}

describe("artwork cue aliases end-to-end contract (#5991)", () => {
  it("persists aliases in D1, invalidates catalogue ETag & version, and resolves client-side illustrations", async () => {
    const db = makeD1();
    const bucket = new Bucket();
    const env: AdminArtworkEnv & Env = {
      BUCKET: bucket,
      CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
      ANSWER_AGGREGATES: db,
      GEMINI_API_KEY: "test-key",
    };
    const fetchImpl = makeFetch(env);
    const aliasesService = new ArtworkAliasesService(fetchImpl, WORKER_BASE);

    // 1. Initial public catalogue has no custom aliases; "watchman" does not match guard
    const rawBefore = await fetchImpl(`${WORKER_BASE}/api/artwork-catalogue`);
    const etagBefore = rawBefore.headers.get("ETag")!;
    const loaderBefore = new ArtworkCatalogueLoader({
      fetchFn: fetchImpl,
      url: () => WORKER_BASE,
    });
    const serviceBefore = new ArtworkCatalogueService(async () => {
      const { assets, aliases } = await loaderBefore.resolve();
      return { assets, ...(aliases ? { aliases } : {}) };
    });
    const assetsBefore = (await serviceBefore.get())!;
    const aliasesBefore = await serviceBefore.getAliases();
    const readyBefore = await serviceBefore.readiness();
    expect(aliasesBefore).toEqual({});
    expect(
      selectIllustration(
        assetsBefore,
        { type: "npc", title: "Kael", cues: ["watchman"] },
        "fantasy",
        aliasesBefore,
      ),
    ).toBeNull();

    // 2. Admin upserts "watchman" -> "guard" via real ArtworkAliasesService + handleAdminRoutes
    const saved = await aliasesService.upsert(
      ADMIN_TOKEN,
      "watchman",
      "guard",
      "Mira",
    );
    expect(saved.item).toMatchObject({
      alias: "watchman",
      canonicalCue: "guard",
      updatedBy: "Mira",
    });

    const listRes = await aliasesService.list(ADMIN_TOKEN);
    expect(listRes.items.map((item) => item.alias)).toEqual(["watchman"]);

    // 3. Catalogue ETag changed (previous ETag does NOT 304) and client version + matching update
    const rawAfter = await fetchImpl(`${WORKER_BASE}/api/artwork-catalogue`, {
      headers: { "If-None-Match": etagBefore },
    });
    expect(rawAfter.status).toBe(200);
    const etagAfter = rawAfter.headers.get("ETag")!;
    expect(etagAfter).not.toBe(etagBefore);

    const loaderAfter = new ArtworkCatalogueLoader({
      fetchFn: fetchImpl,
      url: () => WORKER_BASE,
    });
    const serviceAfter = new ArtworkCatalogueService(async () => {
      const { assets, aliases } = await loaderAfter.resolve();
      return { assets, ...(aliases ? { aliases } : {}) };
    });
    const assetsAfter = (await serviceAfter.get())!;
    const aliasesAfter = await serviceAfter.getAliases();
    const readyAfter = await serviceAfter.readiness();
    expect(aliasesAfter).toEqual({ watchman: "guard" });
    if (readyBefore?.status === "ready" && readyAfter?.status === "ready") {
      expect(readyAfter.catalogueVersion).not.toBe(
        readyBefore.catalogueVersion,
      );
    }

    const matched = selectIllustration(
      assetsAfter,
      { type: "npc", title: "Kael", cues: ["watchman"] },
      "fantasy",
      aliasesAfter,
    );
    expect(matched?.type).toBe("npc");
    expect(matched?.primaryCues).toContain("guard");

    // 4. Admin deletes alias and audit log records both "artwork.alias" writes
    await aliasesService.remove(ADMIN_TOKEN, "watchman", "Mira");
    const rawFinal = await fetchImpl(`${WORKER_BASE}/api/artwork-catalogue`, {
      headers: { "If-None-Match": etagAfter },
    });
    expect(rawFinal.status).toBe(200);
    expect(
      ((await rawFinal.json()) as { aliases: Record<string, string> }).aliases,
    ).toEqual({});

    const auditRes = await handleAdminRoutes(
      new Request(`${WORKER_BASE}/api/admin/audit`, {
        headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      }),
      env,
      "/api/admin/audit",
    );
    const auditBody = (await auditRes!.json()) as {
      entries: Array<{
        action: string;
        target: { id: string };
        actor?: string;
      }>;
    };
    expect(auditBody.entries).toHaveLength(2);
    expect(auditBody.entries[0]).toMatchObject({
      action: "artwork.alias",
      target: { id: "alias:watchman" },
      actor: "Mira",
    });
  });
});
