/** @vitest-environment jsdom */
import { render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { D1DatabaseLike } from "../../../../../../apps/workers/oracle-proxy/src/answer-aggregates";
import { Bucket } from "../../../../../../apps/workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import {
  handleCreateGeneratorShare,
  handleDeleteGeneratorShare,
  handleGetGeneratorShare,
} from "../../../../../../apps/workers/oracle-proxy/src/generator-shares";
import { createOnRequest as createShareOgMiddleware } from "../../../../../../functions/share/[shareId]";
import { injectShellOg } from "../../../../scripts/inject-shell-og.mjs";
import { createGeneratorPageSharing } from "#lib/components/seo/generator-page-sharing";
import {
  GeneratorShareService,
  generatorShareService,
} from "./GeneratorShareService";
import SharePage from "../../../routes/(marketing)/share/[shareId]/+page.svelte";

function createMemoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock(
  "#lib/services/adventure/artwork/artwork-catalogue-loader",
  async () => {
    const { seedArtwork } =
      await import("@codex/adventure-artwork-engine/seed");
    return {
      artworkCatalogueLoader: {
        resolve: async () => ({ source: "seed" as const, assets: seedArtwork }),
      },
    };
  },
);

const BASE_HTML =
  "<!doctype html><html lang='en'><head><meta charset='utf-8' /></head><body><div id='app'></div></body></html>";
const WORKER_ORIGIN = "https://oracle-proxy.espen-erlandsen.workers.dev";

interface StoredShareRow {
  share_id: string;
  generator_id: string;
  title: string;
  content: string;
  metadata_json: string;
  theme: string | null;
  management_token_hash: string;
  created_at: string;
  revoked_at: string | null;
  view_count: number;
  last_viewed_at: string | null;
  is_public: number;
  moderation_status: "none" | "pending" | "approved" | "hidden";
}

function createMemorySharesDb(): {
  db: D1DatabaseLike;
  rows: Map<string, StoredShareRow>;
} {
  const rows = new Map<string, StoredShareRow>();
  const db: D1DatabaseLike = {
    prepare: (query: string) => ({
      bind: (...values: unknown[]) => ({
        run: async () => {
          if (query.includes("INSERT INTO generator_shares")) {
            const [
              share_id,
              generator_id,
              title,
              _title_search,
              content,
              metadata_json,
              theme,
              management_token_hash,
              created_at,
              is_public = 0,
              moderation_status = "none",
            ] = values as [
              string,
              string,
              string,
              string,
              string,
              string,
              string | null,
              string,
              string,
              number?,
              ("none" | "pending" | "approved" | "hidden")?,
            ];
            rows.set(share_id, {
              share_id,
              generator_id,
              title,
              content,
              metadata_json,
              theme,
              management_token_hash,
              created_at,
              revoked_at: null,
              view_count: 0,
              last_viewed_at: null,
              is_public,
              moderation_status,
            });
          } else if (query.includes("view_count = view_count + 1")) {
            const [last_viewed_at, share_id] = values as [string, string];
            const row = rows.get(share_id);
            if (row && !row.revoked_at) {
              row.view_count += 1;
              row.last_viewed_at = last_viewed_at;
            }
          } else if (query.includes("SET revoked_at")) {
            const [revoked_at, share_id] = values as [string, string];
            const row = rows.get(share_id);
            if (row && !row.revoked_at) {
              row.revoked_at = revoked_at;
            }
          }
          return { success: true };
        },
        all: async <T>() => {
          const share_id = values[0] as string;
          const row = rows.get(share_id);
          return { results: (row ? [row] : []) as T[] };
        },
      }),
    }),
  };
  return { db, rows };
}

function createWorkerFetch(bucket: Bucket, db: D1DatabaseLike): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req =
      input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(req.url);
    const headers = new Headers(req.headers);
    if (!headers.has("Origin")) {
      headers.set("Origin", "https://codexcryptica.com");
    }
    const request = new Request(req, { headers });
    const env = { BUCKET: bucket, ANSWER_AGGREGATES: db };

    if (url.pathname === "/api/generator-shares" && request.method === "POST") {
      return handleCreateGeneratorShare(request, env, {
        randomBytes: (len) =>
          Uint8Array.from({ length: len }, (_, idx) => idx + 10),
      });
    }
    const match = url.pathname.match(/^\/api\/generator-shares\/([^/]+)$/);
    if (match) {
      const shareId = decodeURIComponent(match[1]);
      if (request.method === "GET") {
        return handleGetGeneratorShare(request, env, shareId);
      }
      if (request.method === "DELETE") {
        return handleDeleteGeneratorShare(request, env, shareId);
      }
    }
    throw new Error(
      `Unexpected fetch in contract test: ${request.method} ${url}`,
    );
  }) as typeof fetch;
}

function setupContractHarness() {
  const bucket = new Bucket();
  const { db, rows } = createMemorySharesDb();
  const workerFetch = createWorkerFetch(bucket, db);
  const shareService = new GeneratorShareService({
    fetch: workerFetch,
    baseUrl: WORKER_ORIGIN,
    storage: createMemoryStorage(),
  });
  vi.spyOn(generatorShareService, "get").mockImplementation((id) =>
    shareService.get(id),
  );
  vi.spyOn(generatorShareService, "listPublic").mockResolvedValue({
    items: [],
    cursor: null,
  });
  vi.spyOn(generatorShareService, "hasManagementToken").mockImplementation(
    (id) => shareService.hasManagementToken(id),
  );
  const pageSharing = createGeneratorPageSharing({
    getGeneratorType: () => "npc",
    getTheme: () => "fantasy",
    getWorldTheme: () => "workspace",
    getCanonicalPath: () => "/generators/npc",
    getOgImage: () =>
      "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
    createShare: (input) => shareService.create(input),
    revokeShare: (id) => shareService.revoke(id),
    onShareCreated: vi.fn(),
  });
  return { bucket, db, rows, workerFetch, shareService, pageSharing };
}

describe("Generator share portrait cross-layer contract", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.head.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("flows a matched NPC portrait across sharing, Worker storage, Edge OG injection, and /share/[shareId]", async () => {
    const { bucket, db, rows, workerFetch, pageSharing } =
      setupContractHarness();

    const created = await pageSharing.prepareCurrentOutputShare({
      type: "character",
      title: "Mara Venn",
      summary: "Watchful wayfarer.",
      labels: ["npc", "ally"],
      visualCues: ["female", "ranger", "young"],
      content: "Travels light along the border road.",
      lore: "Hides a royal seal.",
    });

    const shareId = created.url.split("/").pop()!;
    const expectedPortrait =
      "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";

    // Layer 1 & 2: Worker stored allowlisted portrait metadata in D1 (not R2)
    expect(bucket.store.size).toBe(0);
    const workerGet = await handleGetGeneratorShare(
      new Request(`${WORKER_ORIGIN}/api/generator-shares/${shareId}`),
      { BUCKET: bucket, ANSWER_AGGREGATES: db },
      shareId,
    );
    expect(workerGet.status).toBe(200);
    const stored = await workerGet.json();
    expect(stored.metadata).toMatchObject({
      portraitUrl: expectedPortrait,
      imageUrl: expectedPortrait,
      imageWidth: 768,
      imageHeight: 1024,
      labels: ["npc", "ally"],
    });

    // Layer 3: Cloudflare Pages Function misses R2, falls back to oracle-proxy with X-Codex-Share-Og: 1
    const { html: shellHtml } = injectShellOg(BASE_HTML);
    const edgeOnRequest = createShareOgMiddleware({ fetch: workerFetch });
    const edgeRes = await edgeOnRequest({
      request: new Request(`https://codexcryptica.com/share/${shareId}`),
      params: { shareId },
      env: { BUCKET: bucket },
      next: async () =>
        new Response(shellHtml, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    });
    // Preview fetch should not increment view count beyond the 1 public read above.
    expect(rows.get(shareId)?.view_count).toBe(1);
    const edgeHtml = await edgeRes.text();
    expect(edgeHtml).toContain(
      `<meta property="og:image" content="${expectedPortrait}" />`,
    );
    expect(edgeHtml).toContain(
      '<meta property="og:image:width" content="768" />',
    );
    expect(edgeHtml).toContain(
      '<meta property="og:image:height" content="1024" />',
    );
    expect(edgeHtml.match(/property="og:image"/g)).toHaveLength(1);
    expect(edgeRes.headers.get("cache-control")).toBe("no-store");
    expect(edgeRes.headers.get("x-robots-tag")).toBe("noindex, follow");

    // Layer 4: /share/[shareId] page renders the portrait and sets SeoHead tags
    render(SharePage, { props: { data: { shareId } } });
    const img = await screen.findByRole("img", {
      name: stored.metadata.portraitAlt,
    });
    expect(img.getAttribute("src")).toBe(expectedPortrait);
    expect(
      document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute("content"),
    ).toBe(expectedPortrait);
    expect(
      document
        .querySelector('meta[property="og:image:width"]')
        ?.getAttribute("content"),
    ).toBe("768");
  });

  it("rejects forged URLs, handles revocation across Worker and Edge, and falls back for unmatched NPCs", async () => {
    const { bucket, rows, workerFetch, shareService, pageSharing } =
      setupContractHarness();

    // Negative 1: Forged URLs rejected with 400 and never persisted
    await expect(
      shareService.create({
        generatorId: "npc",
        title: "Forged",
        content: "Body",
        metadata: {
          generatorPath: "/generators/npc",
          portraitUrl: "https://evil.example/adventure-artwork/npc.webp",
        },
      }),
    ).rejects.toThrow(/Invalid share payload/i);
    expect(bucket.store.size).toBe(0);
    expect(rows.size).toBe(0);

    // Negative 2: Unmatched NPC omits portraitUrl, uses allowlisted ogImage and SilhouetteGlyph
    const unmatched = await pageSharing.prepareCurrentOutputShare({
      type: "character",
      title: "Rhogar Flamecaller",
      labels: ["npc"],
      visualCues: ["tiefling", "noble"],
      content: "Obsidian horns gleam in court.",
    });
    const unmatchedId = unmatched.url.split("/").pop()!;

    render(SharePage, { props: { data: { shareId: unmatchedId } } });
    await screen.findByRole("heading", { name: "Rhogar Flamecaller" });
    expect(screen.getByTestId("silhouette-glyph")).toBeTruthy();
    expect(
      document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute("content"),
    ).toBe("https://assets.codexcryptica.com/screenshots/generator-npc.jpg");

    // Negative 3: Revoking marks D1 snapshot revoked so Worker returns 404 and Edge fails open to shell HTML
    await unmatched.cleanup();
    const afterRevoke = await shareService.get(unmatchedId);
    expect(afterRevoke).toBeNull();

    const { html: shellHtml } = injectShellOg(BASE_HTML);
    const edgeRes = await createShareOgMiddleware({ fetch: workerFetch })({
      request: new Request(`https://codexcryptica.com/share/${unmatchedId}`),
      params: { shareId: unmatchedId },
      env: { BUCKET: bucket },
      next: async () =>
        new Response(shellHtml, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    });
    expect(await edgeRes.text()).toBe(shellHtml);
    expect(edgeRes.headers.get("cache-control")).toBe("no-store");
  });
});
