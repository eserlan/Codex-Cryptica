/**
 * @vitest-environment node
 *
 * Cross-layer contract test (#6235 Slice 2): wires real SQLite
 * (`0014_generator_shares.sql` + `0018_generator_shares_public_gallery.sql`)
 * -> real `oracle-proxy` `handleGeneratorSharesRoute`
 * -> `functions/shares.ts` `createOnRequest`
 * -> real `build/shares.html` template built via `injectShellOg`.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { createOnRequest } from "./shares";
import {
  injectShellOg,
  SHELL_PAGES,
} from "../apps/web/scripts/inject-shell-og.mjs";
import { PublicShareGalleryResponseSchema } from "../packages/schema/src/generator-share";
import {
  SHARES_GALLERY_CANONICAL,
  SHARES_GALLERY_SSR_ATTR,
  SHARES_INITIAL_DATA_ID,
} from "../packages/schema/src/shares-gallery-html";
import { handleGeneratorSharesRoute } from "../apps/workers/oracle-proxy/src/generator-shares";
import type { Env } from "../apps/workers/oracle-proxy/src/env";

const REAL_SHELL_TEMPLATE = [
  "<!doctype html>",
  '<html lang="en">',
  "<head>",
  '\t<meta charset="utf-8" />',
  '\t<meta name="viewport" content="width=device-width, initial-scale=1" />',
  "</head>",
  '<body><div style="display: contents"><div id="app"></div></div></body>',
  "</html>",
].join("\n");

function buildRealSharesShellHtml(): string {
  const sharesPage = SHELL_PAGES.find(({ file }) => file === "shares.html");
  if (!sharesPage) {
    throw new Error("Expected shares.html in SHELL_PAGES");
  }
  const result = injectShellOg(REAL_SHELL_TEMPLATE, sharesPage.meta);
  if (result.status !== "injected") {
    throw new Error(`Expected injected shell HTML, got ${result.status}`);
  }
  return result.html;
}

function createContractEnv() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    readFileSync(
      new URL(
        "../apps/workers/oracle-proxy/migrations/0014_generator_shares.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  sqlite.exec(
    readFileSync(
      new URL(
        "../apps/workers/oracle-proxy/migrations/0018_generator_shares_public_gallery.sql",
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

function extractInitialJson(html: string): {
  items: unknown[];
  cursor: string | null;
  query: { generator: string; theme: string; q: string };
} {
  const match = html.match(
    new RegExp(
      `<script[^>]*id="${SHARES_INITIAL_DATA_ID}"[^>]*>([\\s\\S]*?)<\\/script>`,
    ),
  );
  if (!match) {
    throw new Error("Missing #codex-shares-initial-data script tag");
  }
  return JSON.parse(match[1]);
}

describe("functions/shares cross-layer contract (#6235 Slice 2)", () => {
  it("serves approved public shares from SQLite into raw HTML and hydration JSON, excludes private/moderated/revoked shares, and escapes XSS", async () => {
    const { sqlite, env } = createContractEnv();
    try {
      const insertRow = sqlite.prepare(`
        INSERT INTO generator_shares (
          share_id, generator_id, title, title_search, content, metadata_json, theme,
          management_token_hash, created_at, revoked_at, view_count, is_public, moderation_status, featured
        ) VALUES (?, ?, ?, ?, '# Body', ?, 'fantasy', 'hash', ?, ?, 5, ?, ?, ?)
      `);

      const seed = (opts: {
        shareId: string;
        generatorId: string;
        title: string;
        description: string;
        createdAt: string;
        isPublic: number;
        moderationStatus: string;
        featured?: number;
        revokedAt?: string | null;
      }) => {
        insertRow.run(
          opts.shareId,
          opts.generatorId,
          opts.title,
          opts.title.toLowerCase(),
          JSON.stringify({
            description: opts.description,
            theme: "fantasy",
            generatorPath: `/generators/${opts.generatorId}`,
          }),
          opts.createdAt,
          opts.revokedAt ?? null,
          opts.isPublic,
          opts.moderationStatus,
          opts.featured ?? 0,
        );
      };

      seed({
        shareId: "npc-mara-venn-111111",
        generatorId: "npc",
        title: `Mara "$&" </script><script>alert(1)</script> Venn`,
        description: `Watchful "><img onerror=alert(1)> ranger $&`,
        createdAt: "2026-12-22T10:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
        featured: 1,
      });
      seed({
        shareId: "tavern-copper-kettle-222222",
        generatorId: "tavern",
        title: "The Copper Kettle",
        description: "Warm hearth by the docks.",
        createdAt: "2026-12-22T09:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
      });

      // Must never appear in raw HTML or hydration JSON
      seed({
        shareId: "npc-unlisted-333333",
        generatorId: "npc",
        title: "Secret Unlisted NPC",
        description: "Hidden from gallery.",
        createdAt: "2026-12-22T11:00:00.000Z",
        isPublic: 0,
        moderationStatus: "none",
      });
      seed({
        shareId: "npc-pending-444444",
        generatorId: "npc",
        title: "Secret Pending NPC",
        description: "Awaiting moderation.",
        createdAt: "2026-12-22T12:00:00.000Z",
        isPublic: 1,
        moderationStatus: "pending",
      });
      seed({
        shareId: "npc-hidden-555555",
        generatorId: "npc",
        title: "Secret Hidden NPC",
        description: "Moderated out.",
        createdAt: "2026-12-22T13:00:00.000Z",
        isPublic: 1,
        moderationStatus: "hidden",
      });
      seed({
        shareId: "npc-revoked-666666",
        generatorId: "npc",
        title: "Secret Revoked NPC",
        description: "Revoked by creator.",
        createdAt: "2026-12-22T14:00:00.000Z",
        isPublic: 1,
        moderationStatus: "approved",
        revokedAt: "2026-12-22T15:00:00.000Z",
      });

      const shellHtml = buildRealSharesShellHtml();
      const handler = createOnRequest({
        fetch: workerFetch(env),
        proxyOrigin: "https://oracle-proxy.test",
      });

      // Bare /shares
      const bareRes = await handler({
        request: new Request("https://staging.codexcryptica.com/shares"),
        env: {},
        next: vi.fn().mockResolvedValue(
          new Response(shellHtml, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        ),
      } as never);
      const bareHtml = await bareRes.text();

      expect(bareRes.status).toBe(200);
      expect(bareRes.headers.get("x-robots-tag")).toBe("index, follow");
      expect(bareRes.headers.get("cache-control")).toBe("no-store");
      expect(bareHtml).toContain(
        '<meta name="robots" content="index, follow" data-shell-meta />',
      );
      expect(bareHtml).toContain(
        `<link rel="canonical" href="${SHARES_GALLERY_CANONICAL}" data-shell-canonical />`,
      );
      expect(bareHtml).toContain(`<main ${SHARES_GALLERY_SSR_ATTR}="true"`);
      expect(bareHtml).toContain('href="/share/npc-mara-venn-111111"');
      expect(bareHtml).toContain('href="/share/tavern-copper-kettle-222222"');
      expect(bareHtml).toContain("The Copper Kettle");

      // XSS safety in raw HTML
      expect(bareHtml).not.toContain("<script>alert(1)</script>");
      expect(bareHtml).not.toContain("<img onerror=alert(1)>");
      expect(bareHtml).toContain(
        "Mara &quot;$&amp;&quot; &lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt; Venn",
      );

      // Excluded shares never appear
      for (const secret of [
        "Secret Unlisted NPC",
        "Secret Pending NPC",
        "Secret Hidden NPC",
        "Secret Revoked NPC",
      ]) {
        expect(bareHtml).not.toContain(secret);
      }

      // Hydration JSON passes PublicShareGalleryResponseSchema
      const initial = extractInitialJson(bareHtml);
      const parsed = PublicShareGalleryResponseSchema.parse({
        items: initial.items,
        cursor: initial.cursor,
      });
      expect(parsed.items.map((i) => i.shareId)).toEqual([
        "npc-mara-venn-111111",
        "tavern-copper-kettle-222222",
      ]);

      // Filtered /shares?generator=npc
      const filteredRes = await handler({
        request: new Request("https://codexcryptica.com/shares?generator=npc"),
        env: {},
        next: vi.fn().mockResolvedValue(
          new Response(shellHtml, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        ),
      } as never);
      const filteredHtml = await filteredRes.text();

      expect(filteredRes.status).toBe(200);
      expect(filteredRes.headers.get("x-robots-tag")).toBe("noindex, follow");
      expect(filteredRes.headers.get("cache-control")).toBe("no-store");
      expect(filteredHtml).toContain(
        '<meta name="robots" content="noindex, follow" data-shell-meta />',
      );
      expect(filteredHtml).toContain(
        `<link rel="canonical" href="${SHARES_GALLERY_CANONICAL}" data-shell-canonical />`,
      );
      expect(filteredHtml).toContain('href="/share/npc-mara-venn-111111"');
      expect(filteredHtml).not.toContain("The Copper Kettle");

      const filteredInitial = extractInitialJson(filteredHtml);
      const parsedFiltered = PublicShareGalleryResponseSchema.parse({
        items: filteredInitial.items,
        cursor: filteredInitial.cursor,
      });
      expect(parsedFiltered.items.map((i) => i.shareId)).toEqual([
        "npc-mara-venn-111111",
      ]);
      expect(filteredInitial.query).toEqual({
        generator: "npc",
        theme: "",
        q: "",
      });

      // Regression: after a warmed bare /shares response, unlisting or revoking
      // a share removes it from both raw HTML and hydration JSON on the next request.
      sqlite
        .prepare("UPDATE generator_shares SET is_public = 0 WHERE share_id = ?")
        .run("npc-mara-venn-111111");
      sqlite
        .prepare(
          "UPDATE generator_shares SET revoked_at = ? WHERE share_id = ?",
        )
        .run("2026-12-23T12:00:00.000Z", "tavern-copper-kettle-222222");

      const afterWithdrawRes = await handler({
        request: new Request("https://staging.codexcryptica.com/shares"),
        env: {},
        next: vi.fn().mockResolvedValue(
          new Response(shellHtml, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        ),
      } as never);
      const afterWithdrawHtml = await afterWithdrawRes.text();
      expect(afterWithdrawRes.status).toBe(200);
      expect(afterWithdrawRes.headers.get("cache-control")).toBe("no-store");
      expect(afterWithdrawHtml).not.toContain("npc-mara-venn-111111");
      expect(afterWithdrawHtml).not.toContain("tavern-copper-kettle-222222");
      expect(afterWithdrawHtml).not.toContain("The Copper Kettle");

      const afterWithdrawInitial = extractInitialJson(afterWithdrawHtml);
      expect(afterWithdrawInitial.items).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});
