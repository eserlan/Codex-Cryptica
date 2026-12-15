import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { AdminArtworkEnv } from "../admin-artwork";
import { handleAdminRoutes } from "../admin-routes";
import { Bucket } from "./r2-memory-bucket";

const ADMIN_TOKEN = "admin-secret";

function createEnv() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL("../../migrations/0015_artwork_cue_aliases.sql", import.meta.url),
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
  };
  return { sqlite, env };
}

async function call(
  env: AdminArtworkEnv,
  method: string,
  path: string,
  options: { body?: unknown; token?: string | null; actor?: string } = {},
) {
  const headers: Record<string, string> = {};
  const token = options.token === undefined ? ADMIN_TOKEN : options.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.actor) headers["X-Admin-Actor"] = options.actor;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await handleAdminRoutes(
    new Request(`https://worker.test${path}`, {
      method,
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    env,
    path,
  );
  if (!res) throw new Error(`Route not handled: ${path}`);
  return {
    status: res.status,
    body: await res.json().catch(() => null),
  };
}

describe("admin artwork cue aliases (/api/admin/artwork/aliases, #5991)", () => {
  it("returns 404 when unauthenticated across GET, PUT, and DELETE", async () => {
    const { sqlite, env } = createEnv();
    try {
      expect(
        (await call(env, "GET", "/api/admin/artwork/aliases", { token: null }))
          .status,
      ).toBe(404);
      expect(
        (
          await call(env, "PUT", "/api/admin/artwork/aliases", {
            token: "wrong-token",
            body: { alias: "warrior", canonicalCue: "fighter" },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await call(env, "DELETE", "/api/admin/artwork/aliases/warrior", {
            token: null,
          })
        ).status,
      ).toBe(404);
    } finally {
      sqlite.close();
    }
  });

  it("supports GET, PUT upsert, DELETE, and records artwork.alias audit logs", async () => {
    const { sqlite, env } = createEnv();
    try {
      const empty = await call(env, "GET", "/api/admin/artwork/aliases");
      expect(empty.status).toBe(200);
      expect(empty.body).toEqual({ items: [] });

      const put1 = await call(env, "PUT", "/api/admin/artwork/aliases", {
        body: { alias: "warrior", canonicalCue: "fighter", reviewer: "Mira" },
      });
      expect(put1.status).toBe(200);
      expect(put1.body).toMatchObject({
        ok: true,
        item: {
          alias: "warrior",
          canonicalCue: "fighter",
          updatedBy: "Mira",
        },
      });

      const put2 = await call(env, "PUT", "/api/admin/artwork/aliases", {
        body: { alias: "alehouse", canonicalCue: "tavern" },
        actor: "Soren",
      });
      expect(put2.status).toBe(200);

      // Update existing alias
      const putUpdate = await call(env, "PUT", "/api/admin/artwork/aliases", {
        body: { alias: "warrior", canonicalCue: "guard", reviewer: "Mira" },
      });
      expect(putUpdate.status).toBe(200);

      const list = await call(env, "GET", "/api/admin/artwork/aliases");
      expect(list.status).toBe(200);
      expect(
        (list.body as { items: Array<{ alias: string; canonicalCue: string }> })
          .items,
      ).toMatchObject([
        { alias: "alehouse", canonicalCue: "tavern", updatedBy: "Soren" },
        { alias: "warrior", canonicalCue: "guard", updatedBy: "Mira" },
      ]);

      const del = await call(
        env,
        "DELETE",
        "/api/admin/artwork/aliases/alehouse",
        { actor: "Mira" },
      );
      expect(del.status).toBe(200);
      expect(del.body).toEqual({ ok: true, alias: "alehouse" });

      const afterDelete = await call(env, "GET", "/api/admin/artwork/aliases");
      expect(
        (afterDelete.body as { items: Array<{ alias: string }> }).items.map(
          (item) => item.alias,
        ),
      ).toEqual(["warrior"]);

      const listed = await env.BUCKET.list({ prefix: "moderation/audit/" });
      expect(listed.objects).toHaveLength(4);
      const latest = JSON.parse(
        await (await env.BUCKET.get(listed.objects[0]!.key))!.text(),
      );
      expect(latest).toMatchObject({
        action: "artwork.alias",
        target: { kind: "artwork", id: "alias:alehouse" },
        actor: "Mira",
      });
    } finally {
      sqlite.close();
    }
  });

  it("rejects invalid cues, self-aliases, meta labels with 400, unknown deletes with 404, and missing DB with 503", async () => {
    const { sqlite, env } = createEnv();
    try {
      const invalidCases = [
        { alias: "Bad Cue", canonicalCue: "fighter" },
        { alias: "a", canonicalCue: "fighter" },
        { alias: "warrior", canonicalCue: "warrior" },
        { alias: "swashbuckler", canonicalCue: "pirate" },
        { alias: "card-guy", canonicalCue: "table-card" },
        { alias: "warrior", canonicalCue: "fighter", extra: "nope" },
      ];
      for (const body of invalidCases) {
        const res = await call(env, "PUT", "/api/admin/artwork/aliases", {
          body,
        });
        expect(res.status).toBe(400);
      }

      const badDelete = await call(
        env,
        "DELETE",
        "/api/admin/artwork/aliases/Bad%20Cue",
      );
      expect(badDelete.status).toBe(400);

      const missingDelete = await call(
        env,
        "DELETE",
        "/api/admin/artwork/aliases/unknown-alias",
      );
      expect(missingDelete.status).toBe(404);

      const methodNotAllowed = await call(
        env,
        "POST",
        "/api/admin/artwork/aliases",
      );
      expect(methodNotAllowed.status).toBe(405);

      const noDbRes = await call(
        { ...env, ANSWER_AGGREGATES: undefined },
        "GET",
        "/api/admin/artwork/aliases",
      );
      expect(noDbRes.status).toBe(503);
    } finally {
      sqlite.close();
    }
  });
});
