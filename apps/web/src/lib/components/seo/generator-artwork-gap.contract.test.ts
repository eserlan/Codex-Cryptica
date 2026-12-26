// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  classifyArtworkOutcome,
  matchArtworkWithEvidence,
  parseCatalogue,
  selectIllustration,
} from "@codex/adventure-artwork-engine";
import {
  ArtworkGapReportSchema,
  validateOpenCatalogueAsset,
} from "@codex/adventure-artwork-engine/gaps-contract";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { NpcIdentityProposalSchema } from "schema";
import { ArtworkCatalogueLoader } from "#lib/services/adventure/artwork/artwork-catalogue-loader";
import {
  GeneratorArtworkReporter,
  reportingAllowed,
} from "./generator-artwork-report";
import {
  captureGenerator,
  curatedArtworkCues,
} from "./generator-artwork-subjects";
import {
  parseCreatureResponse,
  resolveCreature,
} from "generator-engine/public-creature";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import {
  buildNonNpcPromptCandidate,
  buildStudioCatalogueAsset,
  gapToStudioSeed,
  housePrompt,
  nextFreeId,
  planNpcHousePrompt,
  studioSeedToProposal,
  suggestedAlt,
} from "#lib/services/admin/artwork-studio";
import { toNpcIdentityCandidate } from "#lib/services/admin/artwork-studio-identity";
import { cueInputsFromSeed } from "#lib/services/admin/artwork-studio-flow";
import { adventureCoverFields } from "generator-engine/adventure/adventure-cover";
import { oneShotCoverFields } from "generator-engine/one-shot-cover";
import worker from "../../../../../workers/oracle-proxy/src/index";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";

const ADMIN_TOKEN = "contract-admin-secret";
const ORIGIN = "https://codexcryptica.com";
const MIGRATIONS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../../workers/oracle-proxy/migrations",
);

function createWorkerHarness() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of [
    "0008_artwork_vocabulary_admin.sql",
    "0009_artwork_catalogue_assets.sql",
    "0010_artwork_catalogue_source.sql",
    "0013_artwork_gaps.sql",
    "0017_artwork_gap_cue_categories.sql",
  ]) {
    sqlite.exec(readFileSync(join(MIGRATIONS_DIR, name), "utf8"));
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
  const bucket = new Bucket();
  const env = {
    BUCKET: bucket,
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    ANSWER_AGGREGATES: db,
    ALLOWED_ORIGINS: ORIGIN,
  } as unknown as Env;
  const ctx = {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;

  const fetchThroughWorker: typeof fetch = async (input, init) => {
    const req = new Request(String(input), init);
    if (!req.headers.has("Origin")) {
      const headers = new Headers(req.headers);
      headers.set("Origin", ORIGIN);
      return worker.fetch(new Request(req, { headers }), env, ctx);
    }
    return worker.fetch(req, env, ctx);
  };

  return { sqlite, bucket, env, ctx, fetchThroughWorker };
}

describe("KISS artwork gap -> Studio -> public catalogue contract (#5977)", () => {
  it("runs Generator miss -> POST /api/artwork-gaps -> D1 -> Studio publish & resolve -> GET /api/artwork-catalogue -> exact match", async () => {
    const { sqlite, bucket, fetchThroughWorker } = createWorkerHarness();
    try {
      // 1. Initial catalogue fetch returns seedArtwork (no farmer yet).
      const initialLoader = new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      });
      const initialCatalogue = await initialLoader.resolve();
      expect(initialCatalogue.source).toBe("remote");
      expect(
        initialCatalogue.assets.some((a) => a.id === "npc-fantasy-farmer-01"),
      ).toBe(false);

      // 2. Public NPC generator produces Farmer + Human with curated provenance.
      const forms = {
        npc: { theme: "Fantasy", role: "Farmer", ancestry: "Human" },
        curatedSelections: { npc: { role: true, ancestry: true } },
      } as never;
      const cues = curatedArtworkCues("npc", forms);
      expect(cues).toEqual(["farmer", "human"]);

      const batch = captureGenerator("npc", forms, "Fantasy")!({
        title: "Old Barnaby",
        summary: "A weathered turnip farmer.",
        content: "Old Barnaby tends the lower fields.",
        labels: ["farmer"],
        visualCues: ["human", "farmer"],
      } as unknown as GeneratorOutput)!;

      // 3. GeneratorArtworkReporter detects missing match and reports to POST /api/artwork-gaps.
      const postedUrls: string[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => initialCatalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          postedUrls.push(url);
          expect(init.credentials).toBe("omit");
          expect(init.referrerPolicy).toBe("no-referrer");
          return fetchThroughWorker(url, init);
        },
      });
      await reporter.report({}, batch, new AbortController().signal);
      expect(postedUrls).toEqual(["https://proxy.test/api/artwork-gaps"]);

      // 4. Admin lists open gaps and sees the farmer+human gap with 1 hit.
      const listRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&q=farmer",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as {
        items: Array<{
          gapKey: string;
          requestedCues: string[];
          hits: number;
          status: string;
        }>;
      };
      expect(listJson.items).toHaveLength(1);
      expect(listJson.items[0]?.requestedCues).toEqual(["farmer", "human"]);
      expect(listJson.items[0]?.hits).toBe(1);
      const gapKey = listJson.items[0]!.gapKey;

      // 5. Studio uploads variants to R2, publishes npc-fantasy-farmer-01, and resolves gap.
      const previewKey =
        "adventure-artwork/npc-fantasy-farmer-01-preview-aaaaaaaaaaaa.webp";
      const displayKey =
        "adventure-artwork/npc-fantasy-farmer-01-display-bbbbbbbbbbbb.webp";
      await bucket.put(previewKey, new Uint8Array(1200));
      await bucket.put(displayKey, new Uint8Array(4000));

      const baseNpc = seedArtwork.find((a) => a.type === "npc")!;
      const farmerAsset = {
        ...structuredClone(baseNpc),
        id: "npc-fantasy-farmer-01",
        genres: ["fantasy"],
        primaryCues: ["human", "farmer"],
        demographicCues: [],
        alt: "A fantasy human farmer leaning on a pitchfork.",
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

      const putRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/catalogue/assets/npc-fantasy-farmer-01",
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
            "X-Admin-Actor": "curie",
          },
          body: JSON.stringify({ asset: farmerAsset }),
        },
      );
      expect(putRes.status).toBe(200);

      const patchRes = await fetchThroughWorker(
        `https://proxy.test/api/admin/artwork/gaps/${gapKey}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
            "X-Admin-Actor": "curie",
          },
          body: JSON.stringify({ status: "resolved" }),
        },
      );
      expect(patchRes.status).toBe(200);

      // 6. Fresh client catalogue load sees npc-fantasy-farmer-01, LibraryPicture matches it, and reporter stays silent!
      const freshLoader = new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      });
      const freshCatalogue = await freshLoader.resolve();
      const matched = selectIllustration(
        freshCatalogue.assets,
        { type: "npc", title: "Old Barnaby", cues },
        "Fantasy",
      );
      expect(matched?.id).toBe("npc-fantasy-farmer-01");

      const followupPosts: string[] = [];
      const freshReporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => freshCatalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          followupPosts.push(url);
          return fetchThroughWorker(url, init);
        },
      });
      await freshReporter.report({}, batch, new AbortController().signal);
      expect(followupPosts).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("enforces privacy, validation, admin auth, R2 upload, optimistic concurrency, and rollout shims", async () => {
    const { sqlite, bucket, env, ctx, fetchThroughWorker } =
      createWorkerHarness();
    try {
      // 1. GPC & webdriver suppression.
      expect(
        reportingAllowed(
          { onLine: true, webdriver: false, globalPrivacyControl: true },
          ORIGIN,
        ),
      ).toBe(false);
      expect(
        reportingAllowed(
          { onLine: true, webdriver: true, globalPrivacyControl: false },
          ORIGIN,
        ),
      ).toBe(false);

      // 2. Custom PII and prompt text never enter cues or gap reports.
      const piiForms = {
        npc: {
          theme: "Fantasy",
          role: "Alaric Vance",
          campaignContext: "Secret informant",
        },
        curatedSelections: { npc: { role: false } },
      } as never;
      const piiBatch = captureGenerator("npc", piiForms, "Fantasy")!({
        title: "Alaric Vance",
        content: "Informant.",
        labels: [],
        visualCues: ["alaric", "secret", "informant", "scarred"],
      } as unknown as GeneratorOutput)!;
      expect(piiBatch.subjects[0]?.cues).toEqual(["informant", "scarred"]);

      // 3. Disallowed Origin -> 403, invalid payload -> 400.
      const badOrigin = await worker.fetch(
        new Request("https://proxy.test/api/artwork-gaps", {
          method: "POST",
          headers: {
            Origin: "https://evil.example",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({}),
        }),
        env,
        ctx,
      );
      expect(badOrigin.status).toBe(403);

      const badPayload = await fetchThroughWorker(
        "https://proxy.test/api/artwork-gaps",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ genre: "fantasy", type: "npc" }),
        },
      );
      expect(badPayload.status).toBe(400);

      // 4. Unauthenticated admin -> 404, missing R2 -> 400, stale revision -> 409.
      const unauthAdmin = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps",
      );
      expect(unauthAdmin.status).toBe(404);

      const baseNpc = seedArtwork.find((a) => a.type === "npc")!;
      const missingR2Res = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/catalogue/assets/npc-fantasy-missing-01",
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            asset: {
              ...structuredClone(baseNpc),
              id: "npc-fantasy-missing-01",
              variants: {
                preview: {
                  ...baseNpc.variants.preview,
                  url: "https://assets.codexcryptica.com/adventure-artwork/nope-p.webp",
                },
                display: {
                  ...baseNpc.variants.display,
                  url: "https://assets.codexcryptica.com/adventure-artwork/nope-d.webp",
                },
              },
            },
          }),
        },
      );
      expect(missingR2Res.status).toBe(400);

      const revPreviewKey =
        "adventure-artwork/npc-fantasy-rev-01-preview-aaaaaaaaaaaa.webp";
      const revDisplayKey =
        "adventure-artwork/npc-fantasy-rev-01-display-bbbbbbbbbbbb.webp";
      await bucket.put(revPreviewKey, new Uint8Array(1200));
      await bucket.put(revDisplayKey, new Uint8Array(4000));
      const revAsset = {
        ...structuredClone(baseNpc),
        id: "npc-fantasy-rev-01",
        variants: {
          preview: {
            url: `https://assets.codexcryptica.com/${revPreviewKey}`,
            mime: "image/webp" as const,
            width: 240,
            height: 320,
            bytes: 1200,
            sha256: "a".repeat(64),
          },
          display: {
            url: `https://assets.codexcryptica.com/${revDisplayKey}`,
            mime: "image/webp" as const,
            width: 768,
            height: 1024,
            bytes: 4000,
            sha256: "b".repeat(64),
          },
        },
      };
      const firstPut = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/catalogue/assets/npc-fantasy-rev-01",
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ asset: revAsset }),
        },
      );
      expect(firstPut.status).toBe(200);

      const stalePut = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/catalogue/assets/npc-fantasy-rev-01",
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ asset: revAsset, expectedRevision: 99 }),
        },
      );
      expect(stalePut.status).toBe(409);

      // 5. Rollout deprecation shims return 200 OK with CORS and zero D1 writes.
      const beforeGaps = sqlite
        .prepare("SELECT COUNT(*) AS count FROM artwork_gaps")
        .all() as Array<{ count: number }>;
      for (const [method, path] of [
        ["GET", "/api/artwork-vocabulary?env=staging"],
        ["POST", "/api/artwork-demand"],
        ["POST", "/api/artwork-demand/v2"],
        ["POST", "/api/artwork-demand/v3"],
        ["POST", "/api/artwork-demand/v4"],
        ["POST", "/api/artwork-demand/candidates"],
      ] as const) {
        const res = await fetchThroughWorker(`https://proxy.test${path}`, {
          method,
          body: method === "POST" ? JSON.stringify({}) : undefined,
        });
        expect(res.status, path).toBe(200);
        expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
      }
      const afterGaps = sqlite
        .prepare("SELECT COUNT(*) AS count FROM artwork_gaps")
        .all() as Array<{ count: number }>;
      expect(afterGaps[0]?.count).toBe(beforeGaps[0]?.count);
    } finally {
      sqlite.close();
    }
  });

  it("closes end-to-end Mirage Cantor monster loop: parseCreatureResponse -> gap report -> Studio seed -> publish -> exact match (#6002)", async () => {
    const { sqlite, bucket, fetchThroughWorker } = createWorkerHarness();
    try {
      const initialCatalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const resolvedCreature = resolveCreature({
        genre: "Classic Fantasy",
        category: "Magical Beast / Chimera",
        size: "Large / Steed-sized",
        habitat: "Deserts & Arid Badlands",
        temperament: "Fully Sapient / Cultured",
      });
      const parsed = parseCreatureResponse(
        JSON.stringify({
          title: "Mirage Cantor",
          summary: "A sapient desert chimera with three distinct heads.",
          content:
            "### At a Glance\n- **Classification**: Magical Beast / Chimera\n- **Habitat**: Deserts & Arid Badlands\n### Appearance & Anatomy\nThree heads, feline forebody, split hind hooves, pale feathered spine.",
          lore: "### True Origin\nAncient desert singer.",
          labels: ["creature", "monster-generator"],
          visualCues: [
            "chimera",
            "large",
            "quadruped",
            "three-heads-total",
            "Lioness Main Head",
            "ibex shoulder head",
            "serpent headed tail",
            "feline-forebody",
            "Split Hind Hooves",
            "pale-feathered-spine",
            "desert",
            "tawny-fur",
            "pebbled-flanks",
            "heat-shimmer",
            "sapient",
          ],
        }),
        resolvedCreature,
      );

      const forms = {
        creature: {
          genre: "Classic Fantasy",
          category: "Magical Beast / Chimera",
          size: "Large / Steed-sized",
          habitat: "Deserts & Arid Badlands",
          temperament: "Fully Sapient / Cultured",
        },
      } as never;
      const batch = captureGenerator("creature", forms, "Classic Fantasy")!(
        parsed as unknown as GeneratorOutput,
      )!;
      expect(batch.subjects[0]?.cues).toHaveLength(15);

      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => initialCatalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: (url, init) => fetchThroughWorker(url, init),
      });
      await reporter.report({}, batch, new AbortController().signal);

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=monster",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(gapsRes.status).toBe(200);
      const gapsJson = (await gapsRes.json()) as {
        items: Array<{
          gapKey: string;
          environment: "production" | "staging";
          genre: "fantasy";
          type: "monster";
          requestedCues: string[];
          demographicCues: [];
          matchedAssetId: null;
          outcome: "missing";
          hits: number;
          status: "open";
          firstSeenAt: string;
          lastSeenAt: string;
        }>;
      };
      expect(gapsJson.items).toHaveLength(1);
      const gap = gapsJson.items[0]!;
      expect(gap.requestedCues).toEqual(
        expect.arrayContaining([
          "chimera",
          "large",
          "quadruped",
          "three-heads-total",
          "lioness-main-head",
          "ibex-shoulder-head",
          "serpent-headed-tail",
          "feline-forebody",
          "split-hind-hooves",
          "pale-feathered-spine",
          "desert",
          "tawny-fur",
          "pebbled-flanks",
          "heat-shimmer",
          "sapient",
        ]),
      );

      const seed = gapToStudioSeed(gap);
      expect(seed.settingCues).toEqual(["desert"]);
      expect(seed.primaryCues).not.toContain("desert");

      const candidate = buildNonNpcPromptCandidate(
        seed,
        housePrompt(seed),
        false,
      )!;
      expect(candidate.requiredAnatomyCues).toHaveLength(10);
      expect(candidate.preferredCues).toEqual(
        expect.arrayContaining([
          "tawny-fur",
          "pebbled-flanks",
          "heat-shimmer",
          "sapient",
        ]),
      );

      const assetId = nextFreeId(seed, new Set());
      expect(assetId.length).toBeLessThanOrEqual(100);
      const alt = suggestedAlt(seed);
      expect(alt.length).toBeLessThanOrEqual(240);

      const previewKey = `adventure-artwork/${assetId}-preview-aaaaaaaaaaaa.webp`;
      const displayKey = `adventure-artwork/${assetId}-display-bbbbbbbbbbbb.webp`;
      await bucket.put(previewKey, new Uint8Array(1200));
      await bucket.put(displayKey, new Uint8Array(4000));

      const asset = buildStudioCatalogueAsset({
        seed,
        id: assetId,
        alt,
        prompt:
          "Painterly tabletop RPG creature illustration, vertical 3:4 portrait with a clear full-body silhouette: A large sapient desert chimera with a feline forebody, tawny fur, pebbled flanks, split hind hooves, pale feathered spine, three heads in total (lioness main head, ibex shoulder head, serpent-headed tail), heat shimmer. Cohesive fantasy palette. No text, watermarks, borders or UI.",
        date: "2026-12-15",
        preview: {
          key: previewKey,
          url: `https://assets.codexcryptica.com/${previewKey}`,
          width: 240,
          height: 320,
          bytes: 1200,
          sha256: "a".repeat(64),
          existed: false,
        },
        display: {
          key: displayKey,
          url: `https://assets.codexcryptica.com/${displayKey}`,
          width: 768,
          height: 1024,
          bytes: 4000,
          sha256: "b".repeat(64),
          existed: false,
        },
      });

      const putRes = await fetchThroughWorker(
        `https://proxy.test/api/admin/artwork/catalogue/assets/${assetId}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ asset }),
        },
      );
      expect(putRes.status).toBe(200);

      const patchRes = await fetchThroughWorker(
        `https://proxy.test/api/admin/artwork/gaps/${gap.gapKey}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ status: "resolved" }),
        },
      );
      expect(patchRes.status).toBe(200);

      const freshCatalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();
      const matched = selectIllustration(
        freshCatalogue.assets,
        {
          type: "creature",
          title: "Mirage Cantor",
          cues: batch.subjects[0]!.cues,
        },
        "Classic Fantasy",
      );
      expect(matched?.id).toBe(assetId);

      const followupPosts: string[] = [];
      const freshReporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => freshCatalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          followupPosts.push(url);
          return fetchThroughWorker(url, init);
        },
      });
      await freshReporter.report({}, batch, new AbortController().signal);
      expect(followupPosts).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it.each([
    [["cold-appraising", "stiff-backed", "coin-turning"], true],
    [["measured", "watchful"], false],
  ])(
    "carries bearing cues %j from the generator to the Studio portrait: capture -> report -> D1 -> seed -> prompt (#6365)",
    async (mood, namesExpression) => {
      const { fetchThroughWorker, sqlite } = createWorkerHarness();
      try {
        const batch = captureGenerator(
          "npc",
          {
            npc: { theme: "Classic Fantasy", role: "Innkeeper" },
            curatedSelections: { npc: { role: true } },
          } as never,
          "Classic Fantasy",
        )!({
          title: "Oda Venn",
          summary: "An innkeeper who counts every debt.",
          content: "Oda Venn keeps the taproom.",
          labels: ["innkeeper"],
          visualCueGroups: {
            primary: ["innkeeper"],
            demographics: ["female", "adult"],
            features: ["linen-shirt"],
            mood,
          },
        } as unknown as GeneratorOutput)!;
        await new GeneratorArtworkReporter({
          enabled: async () => true,
          catalogue: async () => [],
          url: () => "https://proxy.test",
          wait: async () => {},
          post: (url, init) => fetchThroughWorker(url, init),
        }).report({}, batch, new AbortController().signal);
        const listRes = await fetchThroughWorker(
          "https://proxy.test/api/admin/artwork/gaps?status=open&q=innkeeper",
          { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
        );
        const { items } = (await listRes.json()) as {
          items: Parameters<typeof gapToStudioSeed>[0][];
        };
        expect(items).toHaveLength(1);
        const seed = gapToStudioSeed(items[0]!);
        expect([...seed.moodCues].sort()).toEqual([...mood].sort());

        const plans = Array.from({ length: 8 }, (_, variantIndex) =>
          planNpcHousePrompt(seed, { variantIndex }),
        );
        const expressions = new Set(
          plans.map(({ plan }) => plan.composition.expression),
        );
        const { prompt, plan } = plans[0]!;
        const { optionalCues } = toNpcIdentityCandidate(
          studioSeedToProposal(seed),
          plan.composition,
          plan.clauses,
        ).proposal;
        if (namesExpression) {
          expect([...expressions]).toEqual(["cold-appraising"]);
          expect(prompt).toContain("cold, appraising stare");
          for (const variant of plans) {
            expect(variant.plan.composition.pose).toBe("own-bearing");
            expect(variant.prompt).toContain("posture and gesture: ");
            expect(variant.prompt.match(/stiff backed/g)).toHaveLength(1);
            expect(variant.prompt.match(/coin turning/g)).toHaveLength(1);
          }
          const candidate = toNpcIdentityCandidate(
            studioSeedToProposal(seed),
            plan.composition,
            plan.clauses,
          );
          expect(
            NpcIdentityProposalSchema.safeParse(candidate.proposal).success,
          ).toBe(true);
          expect(candidate.clauses?.pose).toContain("coin turning");
          expect(prompt).not.toContain("cold appraising");
          expect(optionalCues).toEqual(["linen-shirt"]);
        } else {
          expect(expressions.size).toBeGreaterThan(1);
          expect(optionalCues).toContain("watchful");
          expect(
            plans.map((variant) => variant.plan.composition.pose),
          ).not.toContain("own-bearing");
        }
      } finally {
        sqlite.close();
      }
    },
  );

  it.each([
    ["middle-aged", true],
    ["adult", false],
  ])(
    "carries a full report for a character generated as %s to a drawable, publishable Studio asset (#6369)",
    async (age, middleAged) => {
      const { fetchThroughWorker, sqlite } = createWorkerHarness();
      const features = [
        "braided-hair",
        "pointed-ears",
        "leather-apron",
        "smithing-hammer",
        "heavy-gloves",
        "soot-streaked",
        "copper-bracelet",
        ...(middleAged ? [] : ["burn-scarred"]),
      ];
      const setting = [
        "roadside-forge",
        "mountain-pass",
        "stone-chimney",
        "timber-awning",
        "gravel-yard",
        "water-trough",
        "anvil-block",
        "coal-heap",
      ];
      const time = [
        "emberlit",
        "drizzling",
        "late-autumn",
        "windswept",
        "low-sun",
        "smoke-hazed",
        "frost-rimed",
        "cloud-streaked",
      ];
      const mood = [
        "focused-calm",
        "standing-behind-weathered-anvil-block",
        "wrapped-around-iron-tongs",
      ];
      try {
        const batch = captureGenerator(
          "npc",
          {
            npc: { theme: "Classic Fantasy", role: "Blacksmith" },
            curatedSelections: { npc: { role: true } },
          } as never,
          "Classic Fantasy",
        )!({
          title: "Oda Venn",
          summary: "A blacksmith.",
          content: "Oda Venn keeps the forge.",
          labels: ["blacksmith"],
          visualCueGroups: {
            primary: ["half-elf", "blacksmith"],
            demographics: ["female", "adult", age],
            features,
            setting,
            mood,
            time,
          },
        } as unknown as GeneratorOutput)!;
        await new GeneratorArtworkReporter({
          enabled: async () => true,
          catalogue: async () => [],
          url: () => "https://proxy.test",
          wait: async () => {},
          post: (url, init) => fetchThroughWorker(url, init),
        }).report({}, batch, new AbortController().signal);
        const listRes = await fetchThroughWorker(
          "https://proxy.test/api/admin/artwork/gaps?status=open&q=half-elf",
          { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
        );
        const { items } = (await listRes.json()) as {
          items: Parameters<typeof gapToStudioSeed>[0][];
        };
        expect(items).toHaveLength(1);
        // Matching still sees one ordinary adult.
        expect(items[0]!.demographicCues).toEqual(["adult", "female"]);

        const seed = gapToStudioSeed(items[0]!);
        const sorted = (cues: readonly string[]) => [...cues].sort();
        expect(sorted(seed.featureCues)).toEqual(
          sorted(middleAged ? [...features, "middle-aged"] : features),
        );
        expect(sorted(seed.settingCues)).toEqual(sorted(setting));
        expect(sorted(seed.moodCues)).toEqual(sorted(mood));
        expect(sorted(seed.timeCues)).toEqual(sorted(time));

        const plans = Array.from({ length: 6 }, (_, variantIndex) =>
          planNpcHousePrompt(seed, { variantIndex }),
        );
        for (const { plan } of plans) {
          expect(plan.composition.age).toBe(age);
        }
        const { proposal } = toNpcIdentityCandidate(
          studioSeedToProposal(seed),
          plans[0]!.plan.composition,
          plans[0]!.plan.clauses,
        );
        expect(proposal.optionalCues).toHaveLength(24);
        expect(NpcIdentityProposalSchema.safeParse(proposal).success).toBe(
          true,
        );

        const id = nextFreeId(seed, new Set());
        const variant = (name: string, width: number, height: number) => ({
          key: `adventure-artwork/${id}-${name}-aaaaaaaaaaaa.webp`,
          url: `https://assets.codexcryptica.com/adventure-artwork/${id}-${name}-aaaaaaaaaaaa.webp`,
          width,
          height,
          bytes: 1200,
          sha256: "a".repeat(64),
          existed: false,
        });
        const asset = buildStudioCatalogueAsset({
          seed,
          id,
          alt: "Half-elf blacksmith at her forge.",
          prompt: plans[0]!.prompt,
          date: "2026-12-25",
          preview: variant("preview", 240, 320),
          display: variant("display", 768, 1024),
        });
        expect(validateOpenCatalogueAsset(asset)).toMatchObject({ ok: true });
        // The public gallery reads what the Studio publishes.
        expect(parseCatalogue([asset])).toHaveLength(1);
      } finally {
        sqlite.close();
      }
    },
  );

  it("refuses a report with more cues than a category allows (#6369)", () => {
    const report = (count: number) =>
      ArtworkGapReportSchema.safeParse({
        genre: "fantasy",
        type: "npc",
        requestedCues: ["smith"],
        outcome: "missing",
        featureCues: Array.from({ length: count }, (_, i) => `mark-${i}`),
      }).success;
    expect(report(8)).toBe(true);
    expect(report(9)).toBe(false);
  });

  it("propagates categorized NPC cues and compound-deduped primaries end-to-end: capture -> report -> D1 0017 -> admin list -> Studio seed -> publish -> exact match", async () => {
    const { sqlite, bucket, fetchThroughWorker } = createWorkerHarness();
    try {
      const initialCatalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const forms = {
        npc: {
          theme: "Cyberpunk / Corporate",
          role: "Corporate Agent",
          ancestry: "Corporate Clone",
        },
        curatedSelections: { npc: { role: true, ancestry: true } },
      } as never;

      const batch = captureGenerator("npc", forms, "Cyberpunk / Corporate")!({
        title: "Toma Zoric",
        summary: "A corporate agent clone.",
        content: "Toma Zoric meets a contact in a neon-lit alley.",
        labels: ["corporate-agent"],
        visualCueGroups: {
          primary: ["corporate-agent", "agent", "corporate-clone", "clone"],
          demographics: ["female", "adult"],
          features: ["wire glasses", "scarred", "Toma Zoric"],
          setting: ["alley wall"],
          mood: ["neon lit"],
          time: ["night"],
        },
      } as unknown as GeneratorOutput)!;

      expect(batch.subjects[0]?.cues).toEqual([
        "corporate-agent",
        "corporate-clone",
      ]);

      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => initialCatalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: (url, init) => fetchThroughWorker(url, init),
      });
      await reporter.report({}, batch, new AbortController().signal);

      const listRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&q=wire-glasses",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as {
        items: Array<{
          gapKey: string;
          environment: "production" | "staging";
          genre: "cyberpunk";
          type: "npc";
          requestedCues: string[];
          demographicCues: string[];
          featureCues: string[];
          settingCues: string[];
          moodCues: string[];
          timeCues: string[];
          matchedAssetId: string | null;
          outcome: "missing" | "fallback" | "partial";
          identityHints: null;
          status: "open" | "resolved" | "ignored";
          hits: number;
          firstSeenAt: string;
          lastSeenAt: string;
        }>;
      };
      expect(listJson.items).toHaveLength(1);
      const gap = listJson.items[0]!;
      expect(gap.requestedCues).toEqual(["corporate-agent", "corporate-clone"]);
      expect(gap.demographicCues).toEqual(["adult", "female"]);
      expect(gap.featureCues).toEqual(["scarred", "wire-glasses"]);
      expect(gap.settingCues).toEqual(["alley-wall"]);
      expect(gap.moodCues).toEqual(["neon-lit"]);
      expect(gap.timeCues).toEqual(["night"]);

      const seed = gapToStudioSeed(gap);
      expect(seed.primaryCues).toEqual(["corporate-agent", "corporate-clone"]);
      expect(seed.featureCues).toEqual(["scarred", "wire-glasses"]);
      expect(seed.settingCues).toEqual(["alley-wall"]);
      expect(seed.moodCues).toEqual(["neon-lit"]);
      expect(seed.timeCues).toEqual(["night"]);

      const assetId = nextFreeId(seed, new Set());
      const previewKey = `adventure-artwork/${assetId}-preview-aaaaaaaaaaaa.webp`;
      const displayKey = `adventure-artwork/${assetId}-display-bbbbbbbbbbbb.webp`;
      await bucket.put(previewKey, new Uint8Array(1200));
      await bucket.put(displayKey, new Uint8Array(4000));

      const asset = buildStudioCatalogueAsset({
        seed,
        id: assetId,
        alt: "Female corporate agent clone wearing wire glasses in a neon-lit alley at night.",
        prompt: "Painterly cyberpunk portrait of a corporate agent clone.",
        date: "2026-12-15",
        preview: {
          key: previewKey,
          url: `https://assets.codexcryptica.com/${previewKey}`,
          width: 240,
          height: 320,
          bytes: 1200,
          sha256: "a".repeat(64),
          existed: false,
        },
        display: {
          key: displayKey,
          url: `https://assets.codexcryptica.com/${displayKey}`,
          width: 768,
          height: 1024,
          bytes: 4000,
          sha256: "b".repeat(64),
          existed: false,
        },
      });
      expect(validateOpenCatalogueAsset(asset).ok).toBe(true);

      const putRes = await fetchThroughWorker(
        `https://proxy.test/api/admin/artwork/catalogue/assets/${assetId}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ asset }),
        },
      );
      expect(putRes.status).toBe(200);

      const patchRes = await fetchThroughWorker(
        `https://proxy.test/api/admin/artwork/gaps/${gap.gapKey}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ status: "resolved" }),
        },
      );
      expect(patchRes.status).toBe(200);

      const freshCatalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();
      const matched = selectIllustration(
        freshCatalogue.assets,
        {
          type: "npc",
          title: batch.subjects[0]!.display!.subject.title,
          cues: batch.subjects[0]!.cues,
          featureCues: batch.subjects[0]!.featureCues,
          settingCues: batch.subjects[0]!.settingCues,
          moodCues: batch.subjects[0]!.moodCues,
          timeCues: batch.subjects[0]!.timeCues,
        },
        "Cyberpunk / Corporate",
      );
      expect(matched?.id).toBe(assetId);

      const followupPosts: string[] = [];
      const freshReporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => freshCatalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          followupPosts.push(url);
          return fetchThroughWorker(url, init);
        },
      });
      await freshReporter.report({}, batch, new AbortController().signal);
      expect(followupPosts).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("sends one name-free location signal for a staged adventure cover: capture -> reporter payload -> ArtworkGapReportSchema -> D1 (#6072)", async () => {
    const { sqlite, fetchThroughWorker } = createWorkerHarness();
    try {
      const catalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();
      const forms = {
        adventure: { genre: "Sci-Fi", seed: "", campaignContext: "" },
      } as never;
      const staged = {
        title: "The Drowned Lantern",
        summary: "Smugglers hide a relic under the harbour.",
        content:
          "## Overview\nCaptain Orsa Pell runs the quays at Saltmere Docks.",
        lore: "Only Pell knows.",
        labels: ["adventure"],
        status: "draft",
        coverLocation: "Saltmere Docks",
        visualCues: [
          "fog-bound harbour quays",
          "glowing magma cleft",
          "Pell's moonlit ruins",
          "Saltmere docks",
        ],
        adventureScenario: {
          locations: [{ name: "Saltmere Docks" }],
          npcs: [{ name: "Orsa Pell" }],
        },
      } as unknown as GeneratorOutput;

      const batch = captureGenerator("adventure-generator", forms, "Sci-Fi")!(
        staged,
      )!;
      expect(batch.subjects).toHaveLength(1);
      expect(batch.subjects[0]?.type).toBe("location");

      const bodies: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => catalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          bodies.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBeLessThan(300);
          return res;
        },
      });
      await reporter.report({}, batch, new AbortController().signal);

      expect(bodies).toHaveLength(1);
      const report = ArtworkGapReportSchema.parse(bodies[0]);
      expect(report.type).toBe("location");
      expect(report.genre).toBe("science-fiction");
      const sent = JSON.stringify(report).toLowerCase();
      for (const name of ["pell", "orsa", "saltmere", "drowned", "lantern"]) {
        expect(sent).not.toContain(name);
      }
      expect([
        ...report.requestedCues,
        ...(report.settingCues ?? []),
        ...(report.moodCues ?? []),
        ...(report.timeCues ?? []),
      ]).toEqual(
        // Words the library does not know yet still reach the gap log.
        expect.arrayContaining([
          "fog-bound-harbour-quays",
          "glowing-magma-cleft",
        ]),
      );

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=location",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      const gaps = (await gapsRes.json()) as {
        items: Array<{ type: string; genre: string; requestedCues: string[] }>;
      };
      expect(gaps.items).toHaveLength(1);
      expect(gaps.items[0]).toMatchObject({
        type: "location",
        genre: "science-fiction",
      });
      expect(gaps.items[0]!.requestedCues).toEqual(report.requestedCues);
    } finally {
      sqlite.close();
    }
  });

  it("propagates grouped adventure place cues end-to-end: adventureCoverFields -> capture -> report -> D1 0017 -> admin list -> Studio seed & inputs -> validateOpenCatalogueAsset (#6215)", async () => {
    const { sqlite, bucket, fetchThroughWorker } = createWorkerHarness();
    try {
      const catalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const cast = {
        keyLocations: [
          {
            name: "Saltmere Docks",
            visualCues: {
              primary: [
                "saltmere-docks",
                "lighthouse",
                "stone-pier",
                "black fire staining low clouds",
              ],
              features: ["barnacled-piles"],
              setting: ["oren-pell", "harbour-wall", "sea-cave"],
              mood: ["eerie", "tense"],
              time: ["fog", "dusk"],
            },
          },
        ],
        npcs: [{ name: "Orsa Pell" }],
      };
      const consequences = {
        climaxSetPieces: [{ title: "High Tide", location: "Saltmere Docks" }],
      };
      const coverFields = adventureCoverFields(cast, consequences, [
        "Oren Pell",
      ]);

      const staged = {
        title: "The Drowned Lantern",
        summary: "Smugglers hide a relic beneath the pier.",
        content: "## Overview\nCaptain Orsa Pell watches Saltmere Docks.",
        lore: "Only Pell knows.",
        labels: ["adventure"],
        status: "draft",
        ...coverFields,
        adventureScenario: {
          locations: [{ name: "Saltmere Docks" }],
          npcs: [{ name: "Orsa Pell" }],
        },
      } as unknown as GeneratorOutput;

      const forms = {
        adventure: {
          genre: "Classic Fantasy",
          seed: "",
          campaignContext: "",
        },
      } as never;
      const batch = captureGenerator(
        "adventure-generator",
        forms,
        "Classic Fantasy",
      )!(staged)!;
      expect(batch.subjects).toEqual([
        {
          type: "location",
          cues: ["lighthouse", "stone-pier"],
          demographicCues: [],
          settingCues: ["harbour-wall", "sea-cave"],
          moodCues: ["eerie", "tense"],
          timeCues: ["fog", "dusk"],
        },
      ]);

      const bodies: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => catalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          bodies.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBeLessThan(300);
          return res;
        },
      });
      await reporter.report({}, batch, new AbortController().signal);
      expect(bodies).toHaveLength(1);
      const report = ArtworkGapReportSchema.parse(bodies[0]);

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=location",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(gapsRes.status).toBe(200);
      const gapsJson = (await gapsRes.json()) as {
        items: Array<{
          gapKey: string;
          environment: "production" | "staging";
          genre: "fantasy";
          type: "location";
          requestedCues: string[];
          demographicCues: string[];
          featureCues: string[];
          settingCues: string[];
          moodCues: string[];
          timeCues: string[];
          matchedAssetId: string | null;
          outcome: "missing" | "fallback" | "partial";
          identityHints: null;
          status: "open" | "resolved" | "ignored";
          hits: number;
          firstSeenAt: string;
          lastSeenAt: string;
        }>;
      };
      expect(gapsJson.items).toHaveLength(1);
      const gap = gapsJson.items[0]!;
      expect(gap.requestedCues).toEqual(report.requestedCues);
      expect(gap.settingCues).toEqual(["harbour-wall", "sea-cave"]);
      expect(gap.moodCues).toEqual(["eerie", "tense"]);
      expect(gap.timeCues).toEqual(["dusk", "fog"]);

      const serialized = JSON.stringify(gap).toLowerCase();
      for (const forbidden of [
        "saltmere",
        "docks",
        "pell",
        "orsa",
        "oren",
        "drowned",
        "lantern",
        "black-fire",
        "staining",
        "barnacled",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }

      const seed = gapToStudioSeed(gap);
      const inputs = cueInputsFromSeed(seed);
      expect(inputs.primary).toBe("lighthouse, stone-pier");
      expect(inputs.setting).toBe("harbour-wall, sea-cave");
      expect(inputs.mood).toBe("eerie, tense");
      expect(inputs.time).toBe("dusk, fog");

      const assetId = nextFreeId(seed, new Set());
      const previewKey = `adventure-artwork/${assetId}-preview-aaaaaaaaaaaa.webp`;
      const displayKey = `adventure-artwork/${assetId}-display-bbbbbbbbbbbb.webp`;
      await bucket.put(previewKey, new Uint8Array(1200));
      await bucket.put(displayKey, new Uint8Array(4000));

      const asset = buildStudioCatalogueAsset({
        seed,
        id: assetId,
        alt: "Stone pier and lighthouse along a harbour wall and sea cave at dusk in eerie fog.",
        prompt: "Painterly fantasy coastal lighthouse and stone pier at dusk.",
        date: "2026-12-22",
        preview: {
          key: previewKey,
          url: `https://assets.codexcryptica.com/${previewKey}`,
          width: 320,
          height: 180,
          bytes: 1200,
          sha256: "a".repeat(64),
          existed: false,
        },
        display: {
          key: displayKey,
          url: `https://assets.codexcryptica.com/${displayKey}`,
          width: 1280,
          height: 720,
          bytes: 4000,
          sha256: "b".repeat(64),
          existed: false,
        },
      });
      expect(validateOpenCatalogueAsset(asset)).toMatchObject({ ok: true });
    } finally {
      sqlite.close();
    }
  });

  it("propagates grouped one-shot cover cues and clean NPC cast roles end-to-end (Option A): oneShotCoverFields -> capture -> report -> D1 0017 -> admin list -> Studio seed & inputs -> validateOpenCatalogueAsset", async () => {
    const { sqlite, bucket, fetchThroughWorker } = createWorkerHarness();
    try {
      const catalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const structure = {
        coverLocation: "Sunken Belfry",
        coverVisualCues: {
          primary: [
            "sunken-belfry",
            "beacon-tower",
            "stone-pier",
            "forbidden-oath",
          ],
          features: ["cracked-arch"],
          setting: ["mire-walk", "sea-cave", "harbour-wall"],
          mood: ["foreboding", "eerie"],
          time: ["midnight", "dusk"],
        },
      };
      const adventure = {
        title: "The Drowned Lantern",
        scenes: [
          { kind: "opening" as const, location: "Old Quays" },
          { kind: "climax" as const, location: "Sunken Belfry" },
        ],
        npcs: [
          { name: "Orsa Pell", role: "harbourmaster" },
          { name: "Mirek Vance", role: "diver" },
        ],
      };
      const coverFields = oneShotCoverFields(structure, adventure);

      const staged = {
        title: adventure.title,
        summary: "Smugglers signal from the flooded belfry.",
        content: "## Overview\nOrsa Pell guards Old Quays above Sunken Belfry.",
        lore: "Only Pell knows.",
        labels: ["one-shot"],
        status: "draft",
        ...coverFields,
        oneShot: adventure,
      } as unknown as GeneratorOutput;

      const forms = {
        oneShot: {
          genre: "Classic Fantasy",
          tone: "foreboding",
          premise: "smuggle cargo past Old Quays",
          boundaries: "no forbidden-oath cult",
          campaignContext: "mire-walk marsh",
          partyLevel: "midnight-tier",
        },
      } as never;
      const batch = captureGenerator(
        "one-shot-adventure-generator",
        forms,
        "Classic Fantasy",
      )!(staged)!;

      expect(batch.subjects).toMatchObject([
        {
          type: "location",
          cues: ["beacon-tower", "stone-pier"],
          demographicCues: [],
          settingCues: ["mire-walk", "sea-cave", "harbour-wall"],
          moodCues: ["foreboding", "eerie"],
          timeCues: ["midnight", "dusk"],
        },
        {
          type: "npc",
          cues: ["harbourmaster"],
          demographicCues: [],
        },
        {
          type: "npc",
          cues: ["diver"],
          demographicCues: [],
        },
      ]);

      const bodies: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => catalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          bodies.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBeLessThan(300);
          return res;
        },
      });
      await reporter.report({}, batch, new AbortController().signal);
      expect(bodies.length).toBeGreaterThanOrEqual(2);
      const reports = bodies.map((body) => ArtworkGapReportSchema.parse(body));
      const locationReport = reports.find((r) => r.type === "location")!;
      const npcReports = reports.filter((r) => r.type === "npc");
      expect(locationReport).toBeDefined();
      expect(npcReports.length).toBeGreaterThanOrEqual(1);
      for (const npcReport of npcReports) {
        expect(npcReport.requestedCues).not.toContain("beacon-tower");
        expect(npcReport.requestedCues).not.toContain("stone-pier");
        expect(npcReport.settingCues).toEqual([]);
        expect(npcReport.moodCues).toEqual([]);
        expect(npcReport.timeCues).toEqual([]);
      }

      const locGapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=location",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(locGapsRes.status).toBe(200);
      const locGapsJson = (await locGapsRes.json()) as {
        items: Array<{
          gapKey: string;
          environment: "production" | "staging";
          genre: "fantasy";
          type: "location";
          requestedCues: string[];
          demographicCues: string[];
          featureCues: string[];
          settingCues: string[];
          moodCues: string[];
          timeCues: string[];
          matchedAssetId: string | null;
          outcome: "missing" | "fallback" | "partial";
          identityHints: null;
          status: "open" | "resolved" | "ignored";
          hits: number;
          firstSeenAt: string;
          lastSeenAt: string;
        }>;
      };
      expect(locGapsJson.items).toHaveLength(1);
      const gap = locGapsJson.items[0]!;
      expect(gap.requestedCues).toEqual(["beacon-tower", "stone-pier"]);
      expect(gap.settingCues).toEqual([
        "harbour-wall",
        "mire-walk",
        "sea-cave",
      ]);
      expect(gap.moodCues).toEqual(["eerie", "foreboding"]);
      expect(gap.timeCues).toEqual(["dusk", "midnight"]);

      const npcGapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=npc",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(npcGapsRes.status).toBe(200);
      const npcGapsJson = (await npcGapsRes.json()) as {
        items: Array<{ requestedCues: string[] }>;
      };
      expect(npcGapsJson.items.length).toBeGreaterThanOrEqual(1);
      for (const npcGap of npcGapsJson.items) {
        expect(npcGap.requestedCues).not.toContain("beacon-tower");
        expect(npcGap.requestedCues).not.toContain("stone-pier");
      }

      const serialized = JSON.stringify({
        loc: locGapsJson.items,
        npc: npcGapsJson.items,
      }).toLowerCase();
      for (const forbidden of [
        "sunken",
        "belfry",
        "quays",
        "pell",
        "orsa",
        "mirek",
        "vance",
        "drowned",
        "lantern",
        "forbidden-oath",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }

      const seed = gapToStudioSeed(gap);
      const inputs = cueInputsFromSeed(seed);
      expect(inputs.primary).toBe("beacon-tower, stone-pier");
      expect(inputs.setting).toBe("harbour-wall, mire-walk, sea-cave");
      expect(inputs.mood).toBe("eerie, foreboding");
      expect(inputs.time).toBe("dusk, midnight");

      const assetId = nextFreeId(seed, new Set());
      const previewKey = `adventure-artwork/${assetId}-preview-aaaaaaaaaaaa.webp`;
      const displayKey = `adventure-artwork/${assetId}-display-bbbbbbbbbbbb.webp`;
      await bucket.put(previewKey, new Uint8Array(1200));
      await bucket.put(displayKey, new Uint8Array(4000));

      const asset = buildStudioCatalogueAsset({
        seed,
        id: assetId,
        alt: "Stone pier and tide beacon along a harbour wall and sea cave at dusk.",
        prompt: "Painterly fantasy coastal stone pier and tide beacon at dusk.",
        date: "2026-12-23",
        preview: {
          key: previewKey,
          url: `https://assets.codexcryptica.com/${previewKey}`,
          width: 320,
          height: 180,
          bytes: 1200,
          sha256: "a".repeat(64),
          existed: false,
        },
        display: {
          key: displayKey,
          url: `https://assets.codexcryptica.com/${displayKey}`,
          width: 1280,
          height: 720,
          bytes: 4000,
          sha256: "b".repeat(64),
          existed: false,
        },
      });
      expect(validateOpenCatalogueAsset(asset)).toMatchObject({ ok: true });
    } finally {
      sqlite.close();
    }
  });

  it("recovers Gooseberry Moon cover & flat crater cues end-to-end without leaking proper names: capture -> report -> ArtworkGapReportSchema -> D1 -> admin list", async () => {
    const { sqlite, fetchThroughWorker } = createWorkerHarness();
    try {
      const catalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const forms = {
        adventure: {
          genre: "Classic Fantasy",
          seed: "",
          campaignContext: "",
        },
      } as never;

      const gooseberryGrouped = {
        title: "The Dragon Beneath the Gooseberry Moon",
        summary: "An ancient dragon sleeps beneath Orroth's Tower.",
        content:
          "## Overview\nOrroth's Tower overlooks Gooseberry Market and Gooseberry Green near Merrigold Dye-Works. Pella Wren and Hushwing keep watch.",
        lore: "Only Pella Wren knows the secret.",
        labels: ["adventure"],
        status: "draft",
        coverLocation: "Orroth's Tower",
        visualCueGroups: {
          primary: ["Orroth's Tower", "floating-tower", "ruined-tower"],
          setting: ["Gooseberry Market", "market-square", "village-green"],
          mood: ["ominous"],
          time: ["night"],
        },
        visualCues: ["floating-tower", "crater"],
        adventureScenario: {
          locations: [
            { name: "Orroth's Tower" },
            { name: "Gooseberry Market" },
            { name: "Gooseberry Green" },
            { name: "Merrigold Dye-Works" },
          ],
          npcs: [{ name: "Hushwing" }, { name: "Pella Wren" }],
        },
      } as unknown as GeneratorOutput;

      const capture = captureGenerator(
        "adventure-generator",
        forms,
        "Classic Fantasy",
      )!;
      const groupedBatch = capture(gooseberryGrouped)!;
      expect(groupedBatch.subjects).toEqual([
        {
          type: "location",
          cues: ["floating-tower", "ruined-tower"],
          demographicCues: [],
          settingCues: ["market-square", "village-green"],
          moodCues: ["ominous"],
          timeCues: ["night"],
        },
      ]);

      const craterFallbackBatch = capture({
        ...gooseberryGrouped,
        visualCueGroups: {
          primary: ["Orroth's Tower", "pella-wren"],
          setting: ["Gooseberry Market", "merrigold-dye-works"],
          mood: ["ominous"],
          time: ["night"],
        },
        visualCues: ["crater", "ominous", "orroth-tower"],
      } as unknown as GeneratorOutput)!;
      expect(craterFallbackBatch.subjects).toEqual([
        {
          type: "location",
          cues: ["crater"],
          demographicCues: [],
          moodCues: ["ominous"],
          timeCues: ["night"],
        },
      ]);

      const bodies: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => catalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          bodies.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBeLessThan(300);
          return res;
        },
      });
      await reporter.report({}, groupedBatch, new AbortController().signal);
      await reporter.report(
        {},
        craterFallbackBatch,
        new AbortController().signal,
      );

      expect(bodies).toHaveLength(2);
      for (const body of bodies) {
        const parsed = ArtworkGapReportSchema.parse(body);
        expect(parsed.type).toBe("location");
      }

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=location",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(gapsRes.status).toBe(200);
      const gapsJson = (await gapsRes.json()) as {
        items: Array<{
          requestedCues: string[];
          settingCues: string[];
          moodCues: string[];
          timeCues: string[];
        }>;
      };
      expect(gapsJson.items).toHaveLength(2);
      expect(gapsJson.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            requestedCues: ["floating-tower", "ruined-tower"],
            settingCues: ["market-square", "village-green"],
            moodCues: ["ominous"],
            timeCues: ["night"],
          }),
          expect.objectContaining({
            requestedCues: ["crater"],
            settingCues: [],
            moodCues: ["ominous"],
            timeCues: ["night"],
          }),
        ]),
      );

      const serialized = JSON.stringify(gapsJson.items).toLowerCase();
      for (const forbidden of [
        "orroth",
        "gooseberry",
        "merrigold",
        "hushwing",
        "pella",
        "wren",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    } finally {
      sqlite.close();
    }
  });

  it("Captain Casse end-to-end: captureGenerator -> GeneratorArtworkReporter -> ArtworkGapReportSchema -> POST /api/artwork-gaps -> D1 -> GET /api/admin/artwork/gaps -> gapToStudioSeed", async () => {
    const { sqlite, fetchThroughWorker } = createWorkerHarness();
    try {
      const catalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const forms = {
        npc: {
          theme: "Classic Fantasy",
          role: "Random",
          ancestry: "Random",
          campaignContext: "secret oathbreaker",
        },
      } as never;

      const captainCasseOutput = {
        title: "Captain Casse",
        summary: "A warforged paladin sworn to defend the borderlands.",
        content:
          "## Overview\nCaptain Casse is a warforged paladin. Warforged knights are clockwork-driven and honor-bound, though she keeps a secret oathbreaker vow.",
        lore: "Built in an ancient foundry.",
        labels: ["paladin", "female-presenting"],
        visualCueGroups: {
          primary: [
            "paladin",
            "warforged",
            "clockwork-driven",
            "honor-bound",
            "casse-crest",
            "oathbreaker",
          ],
          demographics: ["female-presenting"],
          features: ["shield-bearing"],
          setting: [],
          mood: [],
          time: [],
        },
      } as unknown as GeneratorOutput;

      const batch = captureGenerator("npc", forms, "Classic Fantasy")!(
        captainCasseOutput,
      )!;

      expect(batch.subjects).toHaveLength(1);
      expect(batch.subjects[0]?.cues).toEqual([
        "paladin",
        "warforged",
        "clockwork-driven",
        "honor-bound",
        "oathbreaker",
      ]);
      expect(batch.subjects[0]?.demographicCues).toEqual(["female"]);

      const postedPayloads: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => catalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          postedPayloads.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBe(200);
          return res;
        },
      });
      await reporter.report({}, batch, new AbortController().signal);

      expect(postedPayloads).toHaveLength(1);
      const validated = ArtworkGapReportSchema.parse(postedPayloads[0]);
      expect(validated.outcome).toBe("partial");
      expect(validated.matchedAssetId).toBe("npc-fantasy-guard-02");
      expect(validated.demographicCues).toEqual(["female"]);
      expect(validated.requestedCues).toEqual([
        "paladin",
        "warforged",
        "clockwork-driven",
        "honor-bound",
        "oathbreaker",
      ]);

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=npc",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(gapsRes.status).toBe(200);
      const gapsJson = (await gapsRes.json()) as {
        items: Array<Parameters<typeof gapToStudioSeed>[0]>;
      };
      expect(gapsJson.items).toHaveLength(1);
      const gap = gapsJson.items[0]!;
      expect(gap.outcome).toBe("partial");
      expect(gap.matchedAssetId).toBe("npc-fantasy-guard-02");
      expect(gap.requestedCues).toEqual([
        "clockwork-driven",
        "honor-bound",
        "oathbreaker",
        "paladin",
        "warforged",
      ]);
      expect(gap.demographicCues).toEqual(["female"]);
      expect(gap.featureCues).toEqual(["shield-bearing"]);

      const serialized = JSON.stringify(gap).toLowerCase();
      expect(serialized).not.toContain("casse");
      expect(serialized).not.toContain("secret");

      const seed = gapToStudioSeed(gap);
      expect(seed.type).toBe("npc");
      expect(seed.genre).toBe("fantasy");
      expect(seed.primaryCues).toEqual([
        "clockwork-driven",
        "honor-bound",
        "oathbreaker",
        "paladin",
        "warforged",
      ]);
      expect(seed.demographicCues).toEqual(["female"]);
      expect(seed.featureCues).toEqual(["shield-bearing"]);
      expect(JSON.stringify(seed).toLowerCase()).not.toContain("casse");
      expect(JSON.stringify(seed).toLowerCase()).not.toContain("secret");
    } finally {
      sqlite.close();
    }
  });

  it("Captain Casse custom-race contract: custom ancestry warforged + paladin in campaignContext yields D1 gap while scrubbing PII/notes", async () => {
    const { sqlite, fetchThroughWorker } = createWorkerHarness();
    try {
      const catalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const customForms = {
        npc: {
          theme: "Classic Fantasy",
          role: "Random",
          ancestry: "warforged",
          campaignContext:
            "A brightly lacquered warforged paladin inspired by My secret NPC Bob Vance",
        },
        curatedSelections: { npc: { ancestry: false, role: false } },
      } as never;

      const captainCasseOutput = {
        title: "Captain Casse",
        summary: "A warforged paladin sworn to defend the borderlands.",
        content: "## Overview\nCaptain Casse is a warforged paladin.",
        lore: "Built in an ancient foundry.",
        labels: ["paladin", "female-presenting"],
        visualCueGroups: {
          primary: [
            "paladin",
            "warforged",
            "bob",
            "vance",
            "bob-vance",
            "secret",
            "secret-npc",
            "my",
            "inspired",
            "casse",
          ],
          demographics: ["female-presenting"],
          features: ["shield-bearing"],
          setting: [],
          mood: [],
          time: [],
        },
      } as unknown as GeneratorOutput;

      const batch = captureGenerator("npc", customForms, "Classic Fantasy")!(
        captainCasseOutput,
      )!;
      expect(batch.subjects[0]?.cues).toEqual([
        "paladin",
        "warforged",
        "secret",
        "inspired",
      ]);
      expect(batch.subjects[0]?.demographicCues).toEqual(["female"]);

      const postedPayloads: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => catalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          postedPayloads.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBe(200);
          return res;
        },
      });
      await reporter.report({}, batch, new AbortController().signal);

      expect(postedPayloads).toHaveLength(1);
      const validated = ArtworkGapReportSchema.parse(postedPayloads[0]);
      expect(validated.outcome).toBe("partial");
      expect(validated.matchedAssetId).toBe("npc-fantasy-guard-02");
      expect(validated.demographicCues).toEqual(["female"]);
      expect(validated.requestedCues).toEqual([
        "paladin",
        "warforged",
        "secret",
        "inspired",
      ]);

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=npc",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(gapsRes.status).toBe(200);
      const gapsJson = (await gapsRes.json()) as {
        items: Array<Parameters<typeof gapToStudioSeed>[0]>;
      };
      expect(gapsJson.items).toHaveLength(1);
      const gap = gapsJson.items[0]!;
      expect(gap.outcome).toBe("partial");
      expect(gap.matchedAssetId).toBe("npc-fantasy-guard-02");
      expect(gap.requestedCues).toEqual([
        "inspired",
        "paladin",
        "secret",
        "warforged",
      ]);
      expect(gap.demographicCues).toEqual(["female"]);
      expect(gap.featureCues).toEqual(["shield-bearing"]);

      const seed = gapToStudioSeed(gap);
      const forbiddenWords = [
        "bob",
        "vance",
        "bob-vance",
        "secret-npc",
        "casse",
        "my",
        "npc",
      ];
      for (const cueList of [
        gap.requestedCues,
        gap.featureCues,
        gap.settingCues,
        gap.moodCues,
        gap.timeCues,
        seed.primaryCues,
        seed.featureCues,
        seed.settingCues,
        seed.moodCues,
        seed.timeCues,
      ]) {
        for (const forbidden of forbiddenWords) {
          expect(cueList).not.toContain(forbidden);
        }
      }
      const gapSerialized = JSON.stringify({
        requestedCues: gap.requestedCues,
        featureCues: gap.featureCues,
        settingCues: gap.settingCues,
        moodCues: gap.moodCues,
        timeCues: gap.timeCues,
        seedPrimary: seed.primaryCues,
      }).toLowerCase();
      for (const forbidden of forbiddenWords) {
        expect(gapSerialized).not.toContain(forbidden);
      }

      // Negative check: custom taxonomy PII/proper-name inputs produce zero leaked cues
      const abuseBatch = captureGenerator(
        "npc",
        {
          npc: {
            theme: "Classic Fantasy",
            role: "Alaric Vance",
            ancestry: "alice@example.com",
          },
          curatedSelections: { npc: { ancestry: false, role: false } },
        } as never,
        "Classic Fantasy",
      )!({
        title: "Stranger",
        content: "Stranger met alaric, vance, alice, and example.",
        labels: [],
        visualCues: ["alaric", "vance", "alaric-vance", "alice", "example"],
      } as unknown as GeneratorOutput)!;
      expect(abuseBatch.subjects[0]?.cues).toEqual([]);
      await reporter.report({}, abuseBatch, new AbortController().signal);
      const afterAbuseRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=npc",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      const afterAbuseJson = (await afterAbuseRes.json()) as {
        items: Array<{ requestedCues: string[] }>;
      };
      const allCues = afterAbuseJson.items.flatMap(
        (item) => item.requestedCues,
      );
      for (const leaked of ["alaric", "vance", "alice", "example"]) {
        expect(allCues).not.toContain(leaked);
      }
    } finally {
      sqlite.close();
    }
  });

  it("Bram Kramp cross-layer contract: free-form visual cues survive into D1 artwork_gaps and gapToStudioSeed while scrubbing names and PII", async () => {
    const { sqlite, fetchThroughWorker } = createWorkerHarness();
    try {
      const catalogue = await new ArtworkCatalogueLoader({
        fetchFn: fetchThroughWorker,
        url: () => "https://proxy.test",
      }).resolve();

      const bramForms = {
        npc: {
          theme: "Classic Fantasy",
          role: "Random",
          ancestry: "Random",
          campaignContext:
            'Bram "The Switch" Kramp (The Solstice Bounty Hunter)\nA towering, horned tiefling ranger who wears heavy rusted chains and carries a massive wicker pack. He only takes contracts on the truly wicked—corrupt tax collectors, cruel landlords, and oathbreakers—and prefers to stuff his targets alive into his enchanted sack rather than kill them.',
        },
      } as never;

      const bramOutput = {
        title: 'Bram "The Switch" Kramp',
        summary: "A towering horned tiefling ranger and bounty hunter.",
        content:
          '## Overview\nBram "The Switch" Kramp is a bounty hunter who tracks oathbreakers as a tiefling ranger.',
        lore: "Wears heavy rusted chains and a massive wicker pack.",
        labels: ["bounty-hunter", "male"],
        visualCueGroups: {
          primary: [
            "bounty-hunter",
            "tiefling-ranger",
            "bram",
            "kramp",
            "bram-kramp",
            "switch",
            "solstice",
          ],
          demographics: ["male"],
          features: ["rusted-chains", "wicker-pack"],
          setting: [],
          mood: [],
          time: [],
        },
      } as unknown as GeneratorOutput;

      const batch = captureGenerator("npc", bramForms, "Classic Fantasy")!(
        bramOutput,
      )!;
      expect(batch.subjects[0]?.cues).toEqual([
        "bounty-hunter",
        "tiefling-ranger",
      ]);
      expect(batch.subjects[0]?.demographicCues).toEqual(["male"]);
      expect(batch.subjects[0]?.featureCues).toEqual([
        "rusted-chains",
        "wicker-pack",
      ]);

      const postedPayloads: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => catalogue.assets,
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          postedPayloads.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBe(200);
          return res;
        },
      });
      await reporter.report({}, batch, new AbortController().signal);

      expect(postedPayloads).toHaveLength(1);
      const validated = ArtworkGapReportSchema.parse(postedPayloads[0]);
      expect(validated.outcome).toBe("missing");
      expect(validated.matchedAssetId).toBeNull();
      expect(validated.requestedCues).toEqual([
        "bounty-hunter",
        "tiefling-ranger",
      ]);
      expect(validated.demographicCues).toEqual(["male"]);
      expect(validated.featureCues).toEqual(["rusted-chains", "wicker-pack"]);

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=npc",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(gapsRes.status).toBe(200);
      const gapsJson = (await gapsRes.json()) as {
        items: Array<Parameters<typeof gapToStudioSeed>[0]>;
      };
      expect(gapsJson.items).toHaveLength(1);
      const gap = gapsJson.items[0]!;
      expect(gap.outcome).toBe("missing");
      expect(gap.matchedAssetId).toBeNull();
      expect(gap.requestedCues).toEqual(["bounty-hunter", "tiefling-ranger"]);
      expect(gap.demographicCues).toEqual(["male"]);
      expect(gap.featureCues).toEqual(["rusted-chains", "wicker-pack"]);

      const seed = gapToStudioSeed(gap);
      const serialized = JSON.stringify({ gap, seed }).toLowerCase();
      for (const forbidden of [
        "bram",
        "kramp",
        "bram-kramp",
        "switch",
        "solstice",
        "bob",
        "vance",
        "bob-vance",
        "alice",
        "example",
        "evil",
        "bobby",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }

      // Negative PII pass: PII & proper names with lowercase prose echoes emit zero cues to D1
      const piiAbuseBatch = captureGenerator(
        "npc",
        {
          npc: {
            theme: "Classic Fantasy",
            role: "Random",
            ancestry: "alice@example.com",
            campaignContext:
              "Inspired by Bob Vance, alice@example.com, https://evil.test, @bobby_v, 555-0199",
          },
          curatedSelections: { npc: { ancestry: false, role: false } },
        } as never,
        "Classic Fantasy",
      )!({
        title: "Stranger",
        content: "Stranger met Bob Vance, alice, example, evil, and bobby.",
        labels: [],
        visualCues: [
          "bob",
          "vance",
          "bob-vance",
          "alice",
          "example",
          "evil",
          "bobby",
          "bobbyv",
          "inspired",
        ],
      } as unknown as GeneratorOutput)!;
      expect(piiAbuseBatch.subjects[0]?.cues).toEqual([]);
      await reporter.report({}, piiAbuseBatch, new AbortController().signal);
      const afterRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=npc",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      const afterJson = (await afterRes.json()) as {
        items: Array<{ requestedCues: string[] }>;
      };
      const allCues = afterJson.items.flatMap((item) => item.requestedCues);
      for (const leaked of [
        "bob",
        "vance",
        "alice",
        "example",
        "evil",
        "bobby",
        "bobbyv",
        "inspired",
      ]) {
        expect(allCues).not.toContain(leaked);
      }
    } finally {
      sqlite.close();
    }
  });

  it("Lady Dulce & role-only NPC ancestry contract: preserves lowercase prose title cues, grades unrequested non-human portraits as partial through Worker -> D1 -> gapToStudioSeed, and scrubs PII", async () => {
    const { sqlite, fetchThroughWorker } = createWorkerHarness();
    try {
      const baseNpc = seedArtwork.find((a) => a.type === "npc")!;
      const orcNobleAsset = {
        ...structuredClone(baseNpc),
        id: "npc-fantasy-noble-official-orc-01",
        genres: ["fantasy" as const],
        primaryCues: ["noble", "official", "orc"],
        demographicCues: ["female", "adult"],
        featureCues: [],
        settingCues: [],
        moodCues: [],
        timeCues: [],
      };

      const dndForms = {
        dndNpc: {
          role: "Random",
          race: "Random",
          background:
            "Inspired by Bram Kramp, Casse, and Vex at alice@example.com or @dulce_handle",
        },
      } as never;

      // Case A: Lady Dulce (Archfey + noble)
      const ladyDulceOutput = {
        title: "Lady Dulce the Confectioner (Archfey)",
        summary: "An archfey noble of the twilight confection court.",
        content:
          "## Overview\nLady Dulce the Confectioner is an archfey noble who bargains in candied oaths.",
        lore: "She remembers every promise made to Vex and Bram Kramp.",
        labels: ["archfey", "noble", "female", "adult"],
        visualCueGroups: {
          primary: [
            "archfey",
            "noble",
            "dulce",
            "lady-dulce",
            "lady-dulce-the-confectioner-archfey",
          ],
          demographics: ["female", "adult"],
          features: [],
          setting: [],
          mood: [],
          time: [],
        },
      } as unknown as GeneratorOutput;

      const batchA = captureGenerator("dnd-npc", dndForms, "Fantasy")!(
        ladyDulceOutput,
      )!;
      expect(batchA.subjects[0]?.cues).toEqual(["archfey", "noble"]);
      expect(batchA.subjects[0]?.demographicCues).toEqual(["female", "adult"]);

      const postedPayloads: unknown[] = [];
      const reporter = new GeneratorArtworkReporter({
        enabled: async () => true,
        catalogue: async () => [orcNobleAsset],
        url: () => "https://proxy.test",
        wait: async () => {},
        post: async (url, init) => {
          postedPayloads.push(JSON.parse(String(init.body)));
          const res = await fetchThroughWorker(url, init);
          expect(res.status).toBe(200);
          return res;
        },
      });
      await reporter.report({}, batchA, new AbortController().signal);

      expect(postedPayloads).toHaveLength(1);
      const validatedA = ArtworkGapReportSchema.parse(postedPayloads[0]);
      expect(validatedA).toMatchObject({
        genre: "fantasy",
        type: "npc",
        requestedCues: ["archfey", "noble"],
        demographicCues: ["female", "adult"],
        matchedAssetId: "npc-fantasy-noble-official-orc-01",
        outcome: "partial",
      });

      const matchA = matchArtworkWithEvidence([orcNobleAsset], {
        type: "npc",
        genre: "fantasy",
        primaryCues: batchA.subjects[0]!.cues,
        demographicCues: batchA.subjects[0]!.demographicCues,
      })!;
      expect(
        classifyArtworkOutcome({
          type: "npc",
          genre: "fantasy",
          primaryCues: batchA.subjects[0]!.cues,
          unmapped: false,
          candidateEvidence: matchA.evidence,
          selection: {
            source: "catalogue",
            assetType: "npc",
            evidence: matchA.evidence,
          },
        }).outcome,
      ).not.toBe("exact");

      // Case B: Role-only ["noble"] against orc portrait (no archfey cue)
      const roleOnlyOutput = {
        title: "Lady Dulce the Confectioner",
        summary: "A courtly noble.",
        content: "## Overview\nLady Dulce the Confectioner is a noble patron.",
        lore: "Known by Casse and Bram Kramp.",
        labels: ["noble", "female", "adult"],
        visualCueGroups: {
          primary: ["noble", "dulce", "lady-dulce"],
          demographics: ["female", "adult"],
          features: [],
          setting: [],
          mood: [],
          time: [],
        },
      } as unknown as GeneratorOutput;

      const batchB = captureGenerator("dnd-npc", dndForms, "Fantasy")!(
        roleOnlyOutput,
      )!;
      expect(batchB.subjects[0]?.cues).toEqual(["noble"]);
      expect(batchB.subjects[0]?.demographicCues).toEqual(["female", "adult"]);

      const matchB = matchArtworkWithEvidence([orcNobleAsset], {
        type: "npc",
        genre: "fantasy",
        primaryCues: batchB.subjects[0]!.cues,
        demographicCues: batchB.subjects[0]!.demographicCues,
      })!;
      expect(
        classifyArtworkOutcome({
          type: "npc",
          genre: "fantasy",
          primaryCues: batchB.subjects[0]!.cues,
          unmapped: false,
          candidateEvidence: matchB.evidence,
          selection: {
            source: "catalogue",
            assetType: "npc",
            evidence: matchB.evidence,
          },
        }).outcome,
      ).toBe("partial");

      await reporter.report({}, batchB, new AbortController().signal);
      expect(postedPayloads).toHaveLength(2);
      const validatedB = ArtworkGapReportSchema.parse(postedPayloads[1]);
      expect(validatedB).toMatchObject({
        genre: "fantasy",
        type: "npc",
        requestedCues: ["noble"],
        demographicCues: ["female", "adult"],
        matchedAssetId: "npc-fantasy-noble-official-orc-01",
        outcome: "partial",
      });

      const gapsRes = await fetchThroughWorker(
        "https://proxy.test/api/admin/artwork/gaps?status=open&type=npc",
        { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } },
      );
      expect(gapsRes.status).toBe(200);
      const gapsJson = (await gapsRes.json()) as {
        items: Array<Parameters<typeof gapToStudioSeed>[0]>;
      };
      expect(gapsJson.items).toHaveLength(2);

      const archfeyGap = gapsJson.items.find((item) =>
        item.requestedCues.includes("archfey"),
      )!;
      const roleOnlyGap = gapsJson.items.find(
        (item) =>
          item.requestedCues.length === 1 && item.requestedCues[0] === "noble",
      )!;
      expect(archfeyGap).toMatchObject({
        requestedCues: ["archfey", "noble"],
        demographicCues: ["adult", "female"],
        matchedAssetId: "npc-fantasy-noble-official-orc-01",
        outcome: "partial",
      });
      expect(roleOnlyGap).toMatchObject({
        requestedCues: ["noble"],
        demographicCues: ["adult", "female"],
        matchedAssetId: "npc-fantasy-noble-official-orc-01",
        outcome: "partial",
      });

      const archfeySeed = gapToStudioSeed(archfeyGap);
      const roleOnlySeed = gapToStudioSeed(roleOnlyGap);

      // Case C: PII / proper-name non-regression across surviving cues, payloads, D1 rows, and studio seeds
      const serialized = JSON.stringify({
        cuesA: batchA.subjects[0]?.cues,
        displayCuesA: batchA.subjects[0]?.display?.subject.cues,
        cuesB: batchB.subjects[0]?.cues,
        displayCuesB: batchB.subjects[0]?.display?.subject.cues,
        postedPayloads,
        gaps: gapsJson.items,
        archfeySeed,
        roleOnlySeed,
      }).toLowerCase();
      for (const forbidden of [
        "dulce",
        "lady-dulce",
        "bram",
        "kramp",
        "casse",
        "vex",
        "alice@example.com",
        "alice",
        "@dulce_handle",
        "dulce_handle",
        "lady-dulce-the-confectioner",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
    } finally {
      sqlite.close();
    }
  });
});
