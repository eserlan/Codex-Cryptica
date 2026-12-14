// @vitest-environment node
/**
 * Real cross-layer contract test (#5960):
 * Public NPC-capable generators (parseNpcResponse, dnd-npc,
 * one-shot-adventure-generator, business) -> captureGenerator ->
 * GeneratorArtworkReporter (identityEnabled flag + privacy gates) ->
 * Worker handleArtworkDemandRoute (/api/artwork-demand/v4) backed by SQLite
 * with production migrations 0002-0012 applied ->
 * Worker handleAdminRoutes (/api/admin/artwork/demand and /demand/identity) +
 * ArtworkCurationService -> replayArtworkDemand parity.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { buildNpcPrompt, parseNpcResponse } from "generator-engine/public-npc";
import {
  parseCatalogue,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  buildArtworkRelease,
} from "@codex/adventure-artwork-engine/vocabulary";
import {
  ARTWORK_MATCHER_VERSION,
  RELEASED_DEMAND_VERSIONS,
  publicArtworkIds,
  validateDemandCatalogue,
} from "@codex/adventure-artwork-engine/demand";
import { evaluateIdentityDemandCoverage } from "@codex/adventure-artwork-engine/curation";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { replayArtworkDemand } from "../../../../../../packages/adventure-artwork-engine/src/demand-replay";
import { selectPresentNpcPortrait } from "#lib/services/adventure/artwork/npc-portrait-selection";
import { handleAdminRoutes } from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork";
import { handleArtworkDemandRoute } from "../../../../../workers/oracle-proxy/src/artwork-demand";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import type { D1DatabaseLike } from "../../../../../workers/oracle-proxy/src/answer-aggregates";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import { ArtworkCurationService } from "#lib/services/admin/artwork-curation";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import { captureGenerator } from "./generator-artwork-subjects";
import {
  GeneratorArtworkReporter,
  reportingAllowed,
} from "./generator-artwork-report";

const MIGRATIONS = [
  "0002_artwork_cue_demand.sql",
  "0003_artwork_demand_versions.sql",
  "0004_artwork_demand_outcomes.sql",
  "0005_artwork_demand_origin.sql",
  "0006_artwork_candidate_words.sql",
  "0007_artwork_demand_vocabulary.sql",
  "0008_artwork_vocabulary_admin.sql",
  "0009_artwork_catalogue_assets.sql",
  "0010_artwork_catalogue_source.sql",
  "0011_artwork_candidate_source.sql",
  "0012_artwork_identity_demand.sql",
];

const migration = (name: string) =>
  readFileSync(
    new NodeURL(
      `../../../../../workers/oracle-proxy/migrations/${name}`,
      import.meta.url,
    ),
    "utf8",
  );

const databases: DatabaseSync[] = [];
afterEach(() => databases.splice(0).forEach((db) => db.close()));

function createMigratedD1(): D1DatabaseLike & {
  sqlite: DatabaseSync;
  batch: (statements: { exec: () => unknown }[]) => Promise<unknown[]>;
} {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  for (const file of MIGRATIONS) {
    sqlite.exec(migration(file));
  }
  return {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          const exec = () => {
            const result = stmt.run(...(values as SQLInputValue[]));
            return { success: true, meta: { changes: Number(result.changes) } };
          };
          return {
            exec,
            async run() {
              return exec();
            },
            async all<T>() {
              return {
                results: stmt.all(...(values as SQLInputValue[])) as T[],
              };
            },
          };
        },
      };
    },
    async batch(statements: { exec: () => unknown }[]) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement.exec());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

const ORIGIN = "https://codexcryptica.com";
const ADMIN_TOKEN = "admin-identity-contract-token";

function createHarness(options: {
  allowed?: () => boolean;
  identityEnabled?: () => boolean;
  clock?: () => string;
}) {
  const db = createMigratedD1();
  const bucket = new Bucket();
  const env = {
    GEMINI_API_KEY: "test",
    BUCKET: bucket,
    CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
    ANSWER_AGGREGATES: db,
    PUBLISH_WRITE_RATE_LIMITER: {
      limit: vi.fn(async () => ({ success: true })),
    },
  } as unknown as Env & AdminArtworkEnv;

  const postedV4Bodies: unknown[] = [];
  const clock = options.clock ?? (() => "2026-12-10T10:00:00.000Z");

  const reporter = new GeneratorArtworkReporter({
    enabled: async () =>
      reportingAllowed(
        {
          onLine: true,
          webdriver: !(options.allowed?.() ?? true),
          globalPrivacyControl: !(options.allowed?.() ?? true),
        },
        ORIGIN,
      ),
    identityEnabled: async () => options.identityEnabled?.() ?? false,
    catalogue: async () => parseCatalogue(seedArtwork),
    readiness: () => validateDemandCatalogue(seedArtwork),
    url: () => "https://worker.test",
    wait: async () => {},
    post: async (url, init) => {
      const pathname = new URL(url).pathname;
      if (
        pathname === "/api/artwork-demand/v4" &&
        typeof init.body === "string"
      ) {
        postedV4Bodies.push(JSON.parse(init.body));
      }
      const response = await handleArtworkDemandRoute(
        new Request(url, {
          method: init.method,
          headers: {
            ...(init.headers as Record<string, string>),
            Origin: ORIGIN,
          },
          body: init.body,
        }),
        env,
        pathname,
        { now: clock },
      );
      return response ?? new Response("Not found", { status: 404 });
    },
  });

  const adminFetch: typeof fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);
    const res = await handleAdminRoutes(req, env, url.pathname, {
      now: () => new Date("2026-12-14T00:00:00.000Z"),
    });
    return res ?? new Response("Not found", { status: 404 });
  };
  const curationService = new ArtworkCurationService(
    adminFetch,
    "https://worker.test",
  );

  return { db, env, reporter, curationService, postedV4Bodies };
}

function makeForms(
  overrides: Partial<Parameters<typeof captureGenerator>[1]> = {},
): Parameters<typeof captureGenerator>[1] {
  return {
    npc: {},
    dndNpc: {},
    settlement: {},
    creature: {},
    socialHub: {},
    ship: {},
    dungeon: {},
    villain: {},
    oneShot: {},
    business: {},
    ...overrides,
  };
}

function buildParsedNpc(options: {
  theme: string;
  role: string;
  ancestry?: string;
  nationality?: string;
  npcIdentity?: Record<string, unknown>;
  extraNpcForm?: Record<string, unknown>;
}) {
  const prompt = buildNpcPrompt({
    theme: options.theme,
    role: options.role,
    race: options.ancestry,
  });
  const parsed = parseNpcResponse(
    JSON.stringify({
      title: "Tala Reyes",
      summary: "Watches the gate.",
      content: "### Appearance\nStands at attention.",
      lore: "### Secret\nKeeps a ledger.",
      labels: ["rpg-character"],
      visualCues: [options.role.toLowerCase()],
    }),
    { theme: options.theme, role: options.role, race: options.ancestry },
    prompt.resolved,
  ) as GeneratorOutput & { npcIdentity?: Record<string, unknown> };
  if (options.npcIdentity) {
    parsed.npcIdentity = options.npcIdentity;
  }
  const forms = makeForms({
    npc: {
      theme: options.theme,
      role: options.role,
      ancestry: options.ancestry,
      nationality: options.nationality,
      ...options.extraNpcForm,
    } as never,
    curatedSelections: {
      npc: {
        role: true,
        ancestry: Boolean(options.ancestry),
        nationality: Boolean(options.nationality),
      },
    } as never,
  });
  return {
    output: parsed,
    batch: captureGenerator("npc", forms, options.theme)!(parsed)!,
  };
}

describe("public generator identity demand cross-layer D1 contract", () => {
  it("strips npcIdentity when identityEnabled is false, preserves v4 signature continuity when enabled, and keeps public GET identity-free", async () => {
    let identityEnabled = false;
    let now = "2026-12-10T10:00:00.000Z";
    const { db, env, reporter, curationService, postedV4Bodies } =
      createHarness({
        identityEnabled: () => identityEnabled,
        clock: () => now,
      });

    // 1. Default rollout state (`identityDemandTelemetry = false`): capture attaches identity locally, reporter strips it.
    const preFlag = buildParsedNpc({
      theme: "Classic Fantasy",
      role: "Guard",
      ancestry: "Human",
      nationality: "Filipino",
    });
    expect(preFlag.batch.subjects[0]!.npcIdentity?.nationality).toEqual({
      status: "explicit",
      values: ["filipino"],
    });
    await reporter.report(
      preFlag.output,
      preFlag.batch,
      new AbortController().signal,
    );

    expect(postedV4Bodies).toHaveLength(1);
    expect(JSON.stringify(postedV4Bodies[0])).not.toContain("filipino");
    expect(
      db.sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_identity_demand")
        .get(),
    ).toEqual({ n: 0 });
    expect(
      db.sqlite
        .prepare("SELECT COUNT(*) AS n FROM artwork_identity_coverage")
        .get(),
    ).toEqual({ n: 0 });

    // 2. Flip `identityEnabled = true` and emit the identical NPC: v4 row merges on the same signature (`hit_count = 2`).
    identityEnabled = true;
    now = "2026-12-10T12:00:00.000Z";
    const postFlag = buildParsedNpc({
      theme: "Classic Fantasy",
      role: "Guard",
      ancestry: "Human",
      nationality: "Filipino",
    });
    await reporter.report(
      postFlag.output,
      postFlag.batch,
      new AbortController().signal,
    );

    const v4Rows = db.sqlite
      .prepare("SELECT signature, hit_count FROM artwork_cue_demand_v4")
      .all() as Array<{ signature: string; hit_count: number }>;
    expect(v4Rows).toHaveLength(1);
    expect(v4Rows[0]!.hit_count).toBe(2);

    // Public GET /api/artwork-demand/v4 must expose zero identity data and reject ?facet=.
    const publicGet = await handleArtworkDemandRoute(
      new Request("https://worker.test/api/artwork-demand/v4"),
      env,
      "/api/artwork-demand/v4",
    );
    expect(publicGet?.status).toBe(200);
    const publicText = await publicGet!.text();
    expect(publicText).not.toContain("filipino");
    expect(publicText).not.toContain("nationality");
    expect(publicText).not.toContain("identityDemand");
    expect(publicText).not.toContain("npcIdentity");
    expect(publicText).not.toContain("historicalUnknown");

    const publicBadFilter = await handleArtworkDemandRoute(
      new Request(
        "https://worker.test/api/artwork-demand/v4?facet=nationality",
      ),
      env,
      "/api/artwork-demand/v4",
    );
    expect(publicBadFilter?.status).toBe(400);

    // Unauthenticated admin access returns 404.
    const unauthAdmin = await handleAdminRoutes(
      new Request("https://worker.test/api/admin/artwork/demand/identity"),
      env,
      "/api/admin/artwork/demand/identity",
    );
    expect(unauthAdmin?.status).toBe(404);

    // Authenticated admin shows 1 explicit vs 1 historicalUnknown observation.
    const identityReport = await curationService.identityDemand(ADMIN_TOKEN);
    expect(identityReport.coverage).toEqual({
      explicit: 1,
      unspecified: 0,
      ambiguous: 0,
      contradictory: 0,
      historicalUnknown: 1,
    });
    expect(identityReport.suppressed).toEqual({ cells: 1, observations: 1 });
  });

  it("reconciles multi-generator identity demand, thresholds, residual coarseItems, coverage units, GPC opt-out, and replayArtworkDemand parity", async () => {
    let allowed = true;
    let now = "2026-12-10T09:00:00.000Z";
    const { db, reporter, curationService, postedV4Bodies } = createHarness({
      allowed: () => allowed,
      identityEnabled: () => true,
      clock: () => now,
    });

    const fantasyGuard = () =>
      buildParsedNpc({
        theme: "Classic Fantasy",
        role: "Guard",
        ancestry: "Human",
        nationality: "Filipino",
        npcIdentity: {
          visualAppearance: {
            hairColour: ["black", "white"],
          },
        },
      });

    const fantasyAmbiguousHair = () =>
      buildParsedNpc({
        theme: "Classic Fantasy",
        role: "Guard",
        ancestry: "Human",
        npcIdentity: {
          visualAppearance: {
            hairColour: "ambiguous",
          },
        },
      });

    const fantasyDndScholar = () => {
      const batch = captureGenerator(
        "dnd-npc",
        makeForms({
          dndNpc: {
            role: "Scholar",
            race: "Human",
            nationality: "Filipino",
            visualAppearance: {
              complexion: "olive",
            },
          } as never,
          curatedSelections: {
            dndNpc: { role: true, race: true, nationality: true },
          } as never,
        }),
        "Fantasy",
      )!({
        title: "Sora",
        summary: "Archivist.",
        lore: "",
        content: "Keeps ink jars.",
        labels: [],
        visualCues: ["scholar"],
      } as unknown as GeneratorOutput)!;
      return { output: {}, batch };
    };

    const oneShotRogue = () => {
      const batch = captureGenerator(
        "one-shot-adventure-generator",
        makeForms({ oneShot: { genre: "Cyberpunk" } }),
        "Cyberpunk",
      )!({
        title: "Neon Dead Drop",
        summary: "Infiltration.",
        lore: "",
        content: "Rain on chrome.",
        labels: [],
        oneShot: {
          npcs: [{ role: "Rogue", npcIdentity: { nationality: "Filipino" } }],
        },
      } as unknown as GeneratorOutput)!;
      return { output: {}, batch };
    };

    const businessGuard = () => {
      const batch = captureGenerator(
        "business",
        makeForms({ business: { genre: "Fantasy" } }),
        "Fantasy",
      )!({
        title: "Iron Guild",
        summary: "Watchhouse.",
        lore: "",
        content: "Gatehouse.",
        labels: [],
        business: {
          identity: { name: "Iron Guild", type: "Guildhall" },
          leadership: {
            name: "Vesper",
            role: "Guard",
            npcIdentity: {
              visualAppearance: {
                hairTexture: "not curly",
              },
            },
          },
        },
      } as unknown as GeneratorOutput)!;
      return { output: {}, batch };
    };

    // Day 1 (2026-12-10): 3 fantasy guards (explicit multi-value hairColour + nationality), 3 ambiguous hair, 3 dnd-npc scholars (Filipino + olive).
    for (let i = 0; i < 3; i += 1) {
      const fg = fantasyGuard();
      await reporter.report(fg.output, fg.batch, new AbortController().signal);
      const ah = fantasyAmbiguousHair();
      await reporter.report(ah.output, ah.batch, new AbortController().signal);
      const ds = fantasyDndScholar();
      await reporter.report(ds.output, ds.batch, new AbortController().signal);
    }

    // Day 2 (2026-12-11): 2 fantasy guards, 2 ambiguous hair, 2 one-shot cyberpunk rogues, 1 business leadership guard (contradictory hairTexture).
    now = "2026-12-11T15:00:00.000Z";
    for (let i = 0; i < 2; i += 1) {
      const fg = fantasyGuard();
      await reporter.report(fg.output, fg.batch, new AbortController().signal);
      const ah = fantasyAmbiguousHair();
      await reporter.report(ah.output, ah.batch, new AbortController().signal);
      const os = oneShotRogue();
      await reporter.report(os.output, os.batch, new AbortController().signal);
    }
    const bg = businessGuard();
    await reporter.report(bg.output, bg.batch, new AbortController().signal);

    // GPC opt-out blocks any further dispatch.
    const sentBeforeOptOut = postedV4Bodies.length;
    allowed = false;
    const optedOut = fantasyGuard();
    await reporter.report(
      optedOut.output,
      optedOut.batch,
      new AbortController().signal,
    );
    expect(postedV4Bodies).toHaveLength(sentBeforeOptOut);

    // Verify Admin combined endpoint and dedicated identity endpoint through ArtworkCurationService.
    const combined = await curationService.demand(ADMIN_TOKEN);
    const identity = await curationService.identityDemand(ADMIN_TOKEN);
    expect(combined.identityDemand).toEqual(identity);

    expect(identity.protocolVersion).toBe(1);
    expect(identity.countUnit).toBe("facet-observations");
    expect(identity.coverageCountUnit).toBe("observations");

    // Observations: 5 fantasyGuard (explicit) + 3 fantasyDndScholar (explicit) + 2 oneShotRogue (explicit) = 10 explicit;
    // 5 fantasyAmbiguousHair (ambiguous); 1 businessGuard (contradictory). Total = 16 public NPCs.
    expect(identity.coverage).toEqual({
      explicit: 10,
      unspecified: 0,
      ambiguous: 5,
      contradictory: 1,
      historicalUnknown: 0,
    });

    // Fine items meeting >=5 obs across >=2 days: fantasy/guard nationality=filipino, hairColour=black, hairColour=white (note multi-value counts 5 each in facet-observations).
    expect(identity.items).toEqual([
      {
        requestedGenre: "fantasy",
        roleCue: "guard",
        facet: "hairColour",
        value: "black",
        outcomeBucket: "fallback",
        observationCount: 5,
        distinctDays: 2,
      },
      {
        requestedGenre: "fantasy",
        roleCue: "guard",
        facet: "hairColour",
        value: "white",
        outcomeBucket: "fallback",
        observationCount: 5,
        distinctDays: 2,
      },
      {
        requestedGenre: "fantasy",
        roleCue: "guard",
        facet: "nationality",
        value: "filipino",
        outcomeBucket: "fallback",
        observationCount: 5,
        distinctDays: 2,
      },
    ]);

    // Differencing-safe coarseItems: excludes the 5 fantasy/guard observations and rolls up the residual 3 scholar + 2 rogue = 5 across 2 days!
    expect(identity.coarseItems).toEqual([
      {
        facet: "nationality",
        value: "filipino",
        observationCount: 5,
        distinctDays: 2,
      },
    ]);

    expect(identity.statusSummary).toEqual([
      {
        facet: "hairColour",
        resolution: "ambiguous",
        observationCount: 5,
        distinctDays: 2,
      },
    ]);

    // Suppressed residual cells: complexion=olive (3 obs) and contradictory hairTexture (1 obs) -> 2 cells, 4 observations.
    expect(identity.suppressed).toEqual({
      cells: 2,
      observations: 4,
    });

    // Replay parity on the Worker demand export (`combined` uses public v4 item shape + dimensions).
    const ready = await validateDemandCatalogue(seedArtwork);
    const replay = replayArtworkDemand(combined.items, seedArtwork, ready);
    expect(replay.rejected).toBe(0);
    const dbTotalHits = db.sqlite
      .prepare(
        "SELECT COALESCE(SUM(hit_count), 0) AS total FROM artwork_cue_demand_v4",
      )
      .get() as { total: number };
    // 16 public NPC observations persisted across all four generators.
    expect(dbTotalHits.total).toBe(16);
  });

  it("wires v12 identity-aware matching through D1 admin coverage, accepts v11 production pairs, and preserves private Vault portrait precedence", async () => {
    const baseGuard = seedArtwork.find((a) => a.id === "npc-fantasy-guard-01")!;
    const filipinoGuard: ArtworkAsset = {
      ...structuredClone(baseGuard),
      id: "npc-fantasy-guard-filipino-01",
      primaryCues: ["human", "guard"],
      demographicCues: ["female", "adult"],
      provenance: {
        ...baseGuard.provenance,
        intendedIdentity: {
          version: 1,
          variantMode: "requested-identity",
          signalOrigin: "public-generator",
          representativeVariantSuggested: false,
          nonDeterministicContext: true,
          facets: {
            nationality: {
              requirement: "requested",
              status: "explicit",
              values: ["filipino"],
            },
          },
        },
      },
      review: {
        ...baseGuard.review,
        identityReview: {
          schemaVersion: 1,
          reviewState: "approved",
          visibleFeatures: {
            complexion: "medium-brown",
            hairColour: "black",
            hairTexture: "wavy",
          },
        },
      },
    };
    const extendedCatalogue = parseCatalogue([...seedArtwork, filipinoGuard]);
    const { document: fullDoc } = await buildArtworkRelease({
      bundled: BUNDLED_ARTWORK_VOCABULARY,
      words: [],
      tags: [],
      seed: seedArtwork,
      catalogue: extendedCatalogue,
      release: 1,
    });
    const extendedReady = {
      status: "ready" as const,
      catalogueVersion: fullDoc.fingerprint,
      vocabularyVersion: fullDoc.fingerprint,
      publicAssetIds: publicArtworkIds(extendedCatalogue),
      publicAssets: new Map(
        extendedCatalogue
          .filter((a) => !a.withdrawn && a.review.status === "approved")
          .map((a) => [a.id, a]),
      ),
    };

    let currentTime = "2026-12-10T10:00:00.000Z";
    const db = createMigratedD1();
    const bucket = new Bucket();
    await bucket.put(
      "artwork-vocabulary/active-prod.json",
      JSON.stringify({ fingerprint: fullDoc.fingerprint, recent: [] }),
    );
    await bucket.put(
      `artwork-vocabulary/snapshots/${fullDoc.fingerprint}.json`,
      JSON.stringify(fullDoc),
    );
    const env = {
      GEMINI_API_KEY: "test",
      BUCKET: bucket,
      CLOUD_BACKUP_ADMIN_TOKEN: ADMIN_TOKEN,
      ANSWER_AGGREGATES: db,
      PUBLISH_WRITE_RATE_LIMITER: {
        limit: vi.fn(async () => ({ success: true })),
      },
    } as unknown as Env & AdminArtworkEnv;

    const reporter = new GeneratorArtworkReporter({
      enabled: async () => true,
      identityEnabled: async () => true,
      catalogue: async () => extendedCatalogue,
      readiness: async () => extendedReady,
      url: () => "https://worker.test",
      wait: async () => {},
      post: async (url, init) => {
        const pathname = new URL(url).pathname;
        const response = await handleArtworkDemandRoute(
          new Request(url, {
            method: init.method,
            headers: {
              ...(init.headers as Record<string, string>),
              Origin: ORIGIN,
            },
            body: init.body,
          }),
          env,
          pathname,
          { now: () => currentTime },
        );
        return response ?? new Response("Not found", { status: 404 });
      },
    });

    const emitFilGuard = () =>
      buildParsedNpc({
        theme: "Classic Fantasy",
        role: "Guard",
        ancestry: "Human",
        nationality: "Filipino",
        npcIdentity: {
          visualAppearance: {
            complexion: "medium-brown",
            hairColour: "black",
            hairTexture: "wavy",
          },
        },
      });

    for (let i = 0; i < 3; i += 1) {
      const fg = emitFilGuard();
      await reporter.report(fg.output, fg.batch, new AbortController().signal);
    }
    currentTime = "2026-12-11T10:00:00.000Z";
    for (let i = 0; i < 2; i += 1) {
      const fg = emitFilGuard();
      await reporter.report(fg.output, fg.batch, new AbortController().signal);
    }

    // Worker accepts production's recorded v11 pair alongside current v12.
    const seedReady = await validateDemandCatalogue(seedArtwork);
    if (seedReady.status !== "ready") throw new Error("expected seed ready");
    expect(RELEASED_DEMAND_VERSIONS.some((p) => p.matcherVersion === 11)).toBe(
      true,
    );
    const v11Res = await handleArtworkDemandRoute(
      new Request("https://worker.test/api/artwork-demand/v4", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ORIGIN,
        },
        body: JSON.stringify({
          type: "npc",
          genre: "fantasy",
          knownCues: ["guard"],
          demographicCues: [],
          unmappedCues: [],
          matchedAssetId: "npc-fantasy-guard-01",
          catalogueVersion: seedReady.catalogueVersion,
          matcherVersion: 11,
          resolutionStatus: "catalogue-match",
          outcome: "exact",
          gap: "none",
          candidateQuality: "exact",
          selectionSource: "catalogue",
          selectedAssetType: "npc",
          displayStatus: "not-observed",
          origin: "public-generator",
          signalKind: "generated",
          requestedGenre: "fantasy",
          matchedGenre: "fantasy",
        }),
      }),
      env,
      "/api/artwork-demand/v4",
      { now: () => currentTime },
    );
    expect(v11Res?.status).toBe(200);

    const adminFetch: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      const res = await handleAdminRoutes(req, env, url.pathname, {
        now: () => new Date("2026-12-14T00:00:00.000Z"),
      });
      return res ?? new Response("Not found", { status: 404 });
    };
    const curationService = new ArtworkCurationService(
      adminFetch,
      "https://worker.test",
    );
    const identityExport = await curationService.identityDemand(ADMIN_TOKEN);

    const v12Rows = db.sqlite
      .prepare(
        "SELECT matched_asset_id, matcher_version, outcome FROM artwork_cue_demand_v4 WHERE matcher_version = ?",
      )
      .all(ARTWORK_MATCHER_VERSION) as Array<{
      matched_asset_id: string | null;
      matcher_version: number;
      outcome: string;
    }>;
    expect(v12Rows).toHaveLength(1);
    expect(v12Rows[0]!.matched_asset_id).toBe(filipinoGuard.id);

    // Against extended catalogue -> matchedIdentity; against frozen seed -> genericFallback.
    const covered = evaluateIdentityDemandCoverage(
      identityExport,
      extendedCatalogue,
      extendedReady,
    )!;
    expect(covered.byFacet.nationality.matchedIdentity).toBe(5);
    expect(covered.byFacet.complexion.matchedIdentity).toBe(5);

    const legacy = evaluateIdentityDemandCoverage(
      identityExport,
      seedArtwork,
      seedReady,
    )!;
    expect(legacy.byFacet.nationality.matchedIdentity).toBe(0);
    expect(legacy.byFacet.nationality.genericFallback).toBe(5);

    // Private Vault entity.image strictly outranks identity-reviewed catalogue portraits.
    const privatePortrait = selectPresentNpcPortrait(
      {
        vaultId: "v1",
        people: [
          {
            id: "p1",
            name: "Apolonia Dizon",
            aliases: [],
            linkedFactIds: ["f1"],
            sourceRecordId: "e1",
          },
        ],
        visibleState: {
          activeCharacters: [
            {
              id: "f1",
              source: "canonical",
              text: "Apolonia Dizon, a human guard",
              cues: ["human", "guard"],
              sourceRecordId: "e1",
            },
          ],
        },
      },
      "v1",
      {
        e1: {
          id: "e1",
          title: "Apolonia Dizon",
          type: "npc",
          image: "images/apolonia-vault.webp",
        },
      },
      true,
      "fantasy",
      extendedCatalogue,
    );
    expect(privatePortrait).toMatchObject({
      kind: "vault",
      image: "images/apolonia-vault.webp",
    });
  });
});
