// @vitest-environment node
/**
 * Real cross-layer contract test (#5931):
 * Public non-NPC generators (parseCreatureResponse, parseSettlementResponse,
 * parseDungeonResponseDetailed) -> captureGenerator -> GeneratorArtworkReporter
 * -> Worker handleArtworkDemandRoute (/api/artwork-demand/v4 & /candidates)
 * backed by an in-memory SQLite D1 database with production migrations applied,
 * plus replayArtworkDemand parity on the Worker export.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import {
  buildCreaturePrompt,
  parseCreatureResponse,
} from "generator-engine/public-creature";
import {
  buildSettlementPrompt,
  parseSettlementResponse,
} from "generator-engine/public-settlement";
import {
  buildDungeonPrompt,
  parseDungeonResponseDetailed,
} from "generator-engine/public-dungeon";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import { validateDemandCatalogue } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { replayArtworkDemand } from "../../../../../../packages/adventure-artwork-engine/src/demand-replay";
import { handleAdminRoutes } from "../../../../../workers/oracle-proxy/src/admin-routes";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork";
import { handleArtworkDemandRoute } from "../../../../../workers/oracle-proxy/src/artwork-demand";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import type { D1DatabaseLike } from "../../../../../workers/oracle-proxy/src/answer-aggregates";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import {
  ArtworkCurationService,
  type CandidateWord,
} from "#lib/services/admin/artwork-curation";
import { ArtworkVocabularyService } from "#lib/services/admin/artwork-vocabulary";
import { quickPromoteCandidateRequest } from "#lib/services/admin/artwork-candidates";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import { captureGenerator } from "./generator-artwork-subjects";
import {
  GeneratorArtworkReporter,
  reportingAllowed,
} from "./generator-artwork-report";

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

function createMigratedD1(
  files = [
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
  ],
): D1DatabaseLike & {
  sqlite: DatabaseSync;
  batch: (statements: { exec: () => unknown }[]) => Promise<unknown[]>;
} {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  for (const file of files) {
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

function seededRng(seed = 7): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const ORIGIN = "https://staging.codexcryptica.com";
const NOW = "2026-12-14T02:00:00.000Z";

function createHarness(allowed = true, clock: () => string = () => NOW) {
  const db = createMigratedD1();
  const env: Env = {
    GEMINI_API_KEY: "test",
    ANSWER_AGGREGATES: db,
    PUBLISH_WRITE_RATE_LIMITER: {
      limit: vi.fn(async () => ({ success: true })),
    },
  };
  const postedUrls: string[] = [];
  const reporter = new GeneratorArtworkReporter({
    enabled: async () =>
      reportingAllowed(
        { onLine: true, webdriver: !allowed, globalPrivacyControl: !allowed },
        ORIGIN,
      ),
    catalogue: async () => parseCatalogue(seedArtwork),
    readiness: () => validateDemandCatalogue(seedArtwork),
    url: () => "https://worker.test",
    wait: async () => {},
    post: async (url, init) => {
      postedUrls.push(url);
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
        { now: clock },
      );
      return response ?? new Response("Not found", { status: 404 });
    },
  });
  return { db, env, reporter, postedUrls };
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

describe("public generator artwork demand cross-layer D1 contract", () => {
  it("persists creature, settlement, and dungeon v4 demand and multi-word candidate words into SQLite D1 with replay parity", async () => {
    const { db, env, reporter, postedUrls } = createHarness(true);

    // 1. Public Creature generator
    const creatureForms = makeForms({
      creature: {
        genre: "Classic Fantasy",
        category: "Natural Beast",
        size: "Small",
        campaignContext: "Avoid fogbound ashford wolves",
      },
    });
    const creaturePrompt = buildCreaturePrompt(
      {
        genre: "Classic Fantasy",
        category: "Natural Beast",
        size: "Small",
        campaignContext: "Avoid fogbound ashford wolves",
      },
      seededRng(1),
    );
    const creatureOutput = parseCreatureResponse(
      JSON.stringify({
        title: "Mire-Wolf",
        summary: "A bog predator.",
        content: "### Appearance\nHe met Thornhold scouts.",
        lore: "### Behaviour\nHunts at dusk.",
        labels: ["creature"],
        visualCues: ["wolf", "swamp", "chitin plated", "fogbound", "thornhold"],
      }),
      creaturePrompt.resolved,
    ) as unknown as GeneratorOutput;
    const creatureBatch = captureGenerator(
      "creature",
      creatureForms,
      "Fantasy",
    )!(creatureOutput)!;
    await reporter.report(
      creatureOutput,
      creatureBatch,
      new AbortController().signal,
    );

    // 2. Public Settlement generator (preserving moodCues & timeCues + multi-word candidate)
    const settlementForms = makeForms({
      settlement: {
        genre: "Fantasy",
        size: "Town",
        environment: "Harbour",
        campaignContext: "Secret custom crimson-cloak tavern",
      },
    });
    const settlementPrompt = buildSettlementPrompt(
      { genre: "Fantasy", size: "Town", environment: "Harbour" },
      "",
      seededRng(2),
    );
    const settlementOutput = parseSettlementResponse(
      JSON.stringify({
        title: "Saltmere",
        content: "### First Impression\nThey met Valen by the docks.",
        lore: "### Current Tension\nSmugglers.",
        labels: ["rpg-location"],
        visualCues: [
          "harbour",
          "town",
          "ominous",
          "night",
          "lantern alley",
          "crimson-cloak",
          "valen",
        ],
      }),
      settlementPrompt.resolved,
    ) as unknown as GeneratorOutput;
    const settlementBatch = captureGenerator(
      "settlement",
      settlementForms,
      "Fantasy",
    )!(settlementOutput)!;
    await reporter.report(
      settlementOutput,
      settlementBatch,
      new AbortController().signal,
    );

    // 3. Public Dungeon generator
    const dungeonForms = makeForms({
      dungeon: {
        genre: "Horror",
        purpose: "Temple & Shrine",
      },
    });
    const dungeonPrompt = buildDungeonPrompt(
      { genre: "Horror", purpose: "Temple & Shrine" },
      seededRng(3),
    );
    const dungeonParsed = parseDungeonResponseDetailed(
      JSON.stringify({
        title: "Drowned Sanctum",
        summary: "Flooded shrine.",
        throughline: "Built by monks, drowned by the tide.",
        history: "Ancient vows.",
        currentState: "Abandoned.",
        signatureFeature: "Sunken nave.",
        secret: "An altar beneath.",
        hazards: "Undertow.",
        treasures: "Obsidian censer.",
        hooks: "Recover the bell.",
        factionSituation: "Two cults watch the stair.",
        sectors: dungeonPrompt.resolved.sectors.map((s, i) => ({
          id: s.id,
          name: `Vault ${i + 1}`,
          description: "Flooded stone.",
          stockType: s.stockType,
          stockDetail: `Detail ${i + 1}`,
        })),
        factions: [
          {
            name: "Tide Keepers",
            virtue: "Patient",
            vice: "Secretive",
            goal: "Seal the nave",
            obstacle: "Rising water",
            relationship: "Wary",
            strength: "Moderate",
            origin: "Monastic",
            belief: "The sea remembers",
            drive: dungeonPrompt.resolved.factions[0].drive,
            territorySectorIds: [dungeonPrompt.resolved.sectors[0].id],
          },
          {
            name: "Bell Seekers",
            virtue: "Bold",
            vice: "Greedy",
            goal: "Raise the bell",
            obstacle: "Tide Keepers",
            relationship: "Rival",
            strength: "Small",
            origin: "Salvagers",
            belief: "Gold floats",
            drive: dungeonPrompt.resolved.factions[1].drive,
            territorySectorIds: [dungeonPrompt.resolved.sectors[1].id],
          },
        ],
        visualCues: ["temple", "ruins", "ominous", "night", "submerged arch"],
      }),
      { genre: "Horror", purpose: "Temple & Shrine" },
      seededRng(3),
      dungeonPrompt.resolved,
    );
    const dungeonOutput = dungeonParsed.output as unknown as GeneratorOutput;
    const dungeonBatch = captureGenerator(
      "dungeon-generator",
      dungeonForms,
      "Horror",
    )!(dungeonOutput)!;
    await reporter.report(
      dungeonOutput,
      dungeonBatch,
      new AbortController().signal,
    );

    expect(postedUrls).toHaveLength(6);

    const demandRows = db.sqlite
      .prepare(
        "SELECT type, genre, known_cues, outcome, origin, signal_kind FROM artwork_cue_demand_v4 ORDER BY type, genre",
      )
      .all() as Array<Record<string, unknown>>;
    expect(demandRows).toEqual([
      {
        type: "location",
        genre: "fantasy",
        known_cues: JSON.stringify(["harbour", "night", "ominous", "town"]),
        outcome: "partial",
        origin: "public-generator",
        signal_kind: "generated",
      },
      {
        type: "location",
        genre: "horror",
        known_cues: JSON.stringify(["night", "ominous", "ruins", "temple"]),
        outcome: "partial",
        origin: "public-generator",
        signal_kind: "generated",
      },
      {
        type: "monster",
        genre: "fantasy",
        known_cues: JSON.stringify([
          "beast",
          "creature",
          "small",
          "swamp",
          "wolf",
        ]),
        outcome: "catalogue-gap",
        origin: "public-generator",
        signal_kind: "generated",
      },
    ]);

    const candidateRows = db.sqlite
      .prepare(
        "SELECT word, type, genre, environment, run_count FROM artwork_candidate_words ORDER BY word",
      )
      .all() as Array<Record<string, unknown>>;
    expect(candidateRows).toEqual([
      {
        word: "chitin-plated",
        type: "monster",
        genre: "fantasy",
        environment: "staging",
        run_count: 1,
      },
      {
        word: "lantern-alley",
        type: "location",
        genre: "fantasy",
        environment: "staging",
        run_count: 1,
      },
      {
        word: "submerged-arch",
        type: "location",
        genre: "horror",
        environment: "staging",
        run_count: 1,
      },
    ]);

    const exportRes = await handleArtworkDemandRoute(
      new Request(
        "https://worker.test/api/artwork-demand/v4?environment=staging&origin=public-generator&signalKind=generated",
      ),
      env,
      "/api/artwork-demand/v4",
    );
    const exported = (await exportRes!.json()) as { items: unknown[] };
    const ready = await validateDemandCatalogue(seedArtwork);
    const replay = replayArtworkDemand(exported.items, seedArtwork, ready);
    expect(replay.rejected).toBe(0);
    expect(replay.rows).toHaveLength(3);
    const locationReplays = replay.rows.filter(
      (r) => r.historical.type === "location",
    );
    expect(locationReplays.map((r) => r.current.candidateQuality)).toEqual([
      "partial",
      "partial",
    ]);
  });

  it("transmits zero requests and writes nothing to D1 when GPC or webdriver opts out", async () => {
    const { db, reporter, postedUrls } = createHarness(false);
    const settlementPrompt = buildSettlementPrompt(
      { genre: "Fantasy", size: "Town" },
      "",
      seededRng(5),
    );
    const output = parseSettlementResponse(
      JSON.stringify({
        title: "Saltmere",
        content: "### First Impression\nCobblestone lanes.",
        lore: "### Current Tension\nTrade.",
        labels: ["rpg-location"],
        visualCues: ["cobblestone"],
      }),
      settlementPrompt.resolved,
    ) as unknown as GeneratorOutput;
    const batch = captureGenerator(
      "settlement",
      makeForms({ settlement: { genre: "Fantasy", size: "Town" } }),
      "Fantasy",
    )!(output)!;
    await reporter.report(output, batch, new AbortController().signal);
    expect(postedUrls).toEqual([]);
    expect(
      db.sqlite.prepare("SELECT * FROM artwork_cue_demand_v4").all(),
    ).toEqual([]);
    expect(
      db.sqlite.prepare("SELECT * FROM artwork_candidate_words").all(),
    ).toEqual([]);
  });

  it("propagates tagged role/ancestry candidates from generators through 0011 migration, Admin query, and one-click vocabulary promote", async () => {
    const adminToken = "admin-contract-token";
    const db = createMigratedD1([
      "0002_artwork_cue_demand.sql",
      "0003_artwork_demand_versions.sql",
      "0004_artwork_demand_outcomes.sql",
      "0005_artwork_demand_origin.sql",
      "0006_artwork_candidate_words.sql",
      "0007_artwork_demand_vocabulary.sql",
      "0008_artwork_vocabulary_admin.sql",
      "0009_artwork_catalogue_assets.sql",
      "0010_artwork_catalogue_source.sql",
    ]);
    db.sqlite
      .prepare(
        "INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count) VALUES (?,?,?,?,?,?)",
      )
      .run("scarred", "npc", "fantasy", "staging", "2026-12-12", 10);
    db.sqlite
      .prepare(
        "INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count) VALUES (?,?,?,?,?,?)",
      )
      .run("weathered", "npc", "fantasy", "staging", "2026-12-12", 4);
    db.sqlite
      .prepare(
        "INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count) VALUES (?,?,?,?,?,?)",
      )
      .run("weathered", "npc", "fantasy", "staging", "2026-12-13", 4);
    db.sqlite.exec(migration("0011_artwork_candidate_source.sql"));

    const bucket = new Bucket();
    let currentTime = "2026-12-13T10:00:00.000Z";
    const env = {
      GEMINI_API_KEY: "test",
      BUCKET: bucket,
      CLOUD_BACKUP_ADMIN_TOKEN: adminToken,
      ANSWER_AGGREGATES: db,
      PUBLISH_WRITE_RATE_LIMITER: {
        limit: vi.fn(async () => ({ success: true })),
      },
    } as unknown as Env & AdminArtworkEnv;

    const reporter = new GeneratorArtworkReporter({
      enabled: async () => true,
      catalogue: async () => parseCatalogue(seedArtwork),
      readiness: () => validateDemandCatalogue(seedArtwork),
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

    const emitOneShot = (auditorVisual: string[]) =>
      captureGenerator(
        "one-shot-adventure-generator",
        makeForms({ oneShot: { genre: "Fantasy" } }),
        "Fantasy",
      )!({
        title: "Ledger of Ashes",
        summary: "An audit.",
        lore: "",
        content: "### Thorne — auditor\nInspects the vault.",
        labels: [],
        oneShot: {
          npcs: [
            { name: "Mira", role: "Mira" },
            { name: "Thorne", role: "auditor" },
          ],
        },
        visualCues: auditorVisual,
      } as unknown as GeneratorOutput)!;

    const emitBusiness = () =>
      captureGenerator(
        "business",
        makeForms({ business: { genre: "Fantasy" } }),
        "Fantasy",
      )!({
        title: "Iron Guild",
        summary: "A guild.",
        lore: "",
        content: "**Vesper** (executive)",
        labels: [],
        business: {
          identity: { name: "Iron Guild", type: "Guildhall" },
          leadership: { name: "Vesper", role: "executive" },
        },
      } as unknown as GeneratorOutput)!;

    const emitCuratedNpc = () =>
      captureGenerator(
        "npc",
        makeForms({
          npc: {
            theme: "Cyberpunk / Corporate",
            role: "Netrunner",
            ancestry: "Human",
          },
          curatedSelections: { npc: { role: true, ancestry: true } },
        } as never),
        "Cyberpunk / Corporate",
      )!({
        title: "Zero",
        summary: "Runner.",
        lore: "",
        content: "Zero jacks into the grid.",
        labels: [],
      } as unknown as GeneratorOutput)!;

    const customOwnOptionBatch = captureGenerator(
      "npc",
      makeForms({
        npc: {
          theme: "Cyberpunk / Corporate",
          role: "Vaultbreaker",
          ancestry: "Human",
          campaignContext: "netrunner",
        },
        curatedSelections: { npc: { role: false, ancestry: true } },
      } as never),
      "Cyberpunk / Corporate",
    )!({
      title: "Custom",
      summary: "Custom.",
      lore: "",
      content: "Custom text.",
      labels: [],
      visualCues: ["vaultbreaker", "netrunner", "hooded"],
    } as unknown as GeneratorOutput)!;
    expect(customOwnOptionBatch.candidates).toEqual(["hooded"]);

    const customMatchingBuiltInBatch = captureGenerator(
      "npc",
      makeForms({
        npc: {
          theme: "Cyberpunk / Corporate",
          role: "Netrunner",
          ancestry: "Human",
        },
        curatedSelections: { npc: { role: false, ancestry: true } },
      } as never),
      "Cyberpunk / Corporate",
    )!({
      title: "Custom Builtin",
      summary: "Custom.",
      lore: "",
      content: "Custom text.",
      labels: [],
      visualCues: ["netrunner", "hooded"],
    } as unknown as GeneratorOutput)!;
    expect(customMatchingBuiltInBatch.candidates).toEqual(["hooded"]);

    const emitDndNpc = () =>
      captureGenerator(
        "dnd-npc",
        makeForms({
          dndNpc: { role: "Guard", race: "Aasimar" },
          curatedSelections: { dndNpc: { role: true, race: true } },
        } as never),
        "Fantasy",
      )!({
        title: "Seraph",
        summary: "An aasimar guard.",
        lore: "",
        content: "Seraph stands watch.",
        labels: [],
      } as unknown as GeneratorOutput)!;

    // Day 1 & Day 2 runs to cross MIN_CANDIDATE_RUNS (5) and MIN_CANDIDATE_DAYS (2).
    for (let i = 0; i < 3; i += 1) {
      await reporter.report(
        {},
        emitOneShot(["scarred"]),
        new AbortController().signal,
      );
      await reporter.report({}, emitBusiness(), new AbortController().signal);
      await reporter.report({}, emitCuratedNpc(), new AbortController().signal);
      await reporter.report({}, emitDndNpc(), new AbortController().signal);
    }
    currentTime = "2026-12-14T10:00:00.000Z";
    for (let i = 0; i < 2; i += 1) {
      await reporter.report(
        {},
        emitOneShot(["scarred"]),
        new AbortController().signal,
      );
      await reporter.report({}, emitBusiness(), new AbortController().signal);
      await reporter.report({}, emitCuratedNpc(), new AbortController().signal);
      await reporter.report({}, emitDndNpc(), new AbortController().signal);
    }

    // Legacy client omitting `sources` reports "auditor" without downgrading its 'role' origin.
    await reporter.report(
      {},
      {
        genre: "Fantasy",
        subjects: [],
        candidates: ["auditor"],
        candidateType: "npc",
      },
      new AbortController().signal,
    );

    const adminFetch: typeof fetch = async (input, init) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const url = new URL(req.url);
      const res = await handleAdminRoutes(req, env, url.pathname);
      return res ?? new Response("Not found", { status: 404 });
    };
    const curationService = new ArtworkCurationService(
      adminFetch,
      "https://worker.test",
    );
    const vocabularyService = new ArtworkVocabularyService(
      adminFetch,
      "https://worker.test",
    );

    const allCandidates = await curationService.candidates(adminToken, {
      view: "open",
      environment: "all",
    });
    expect(allCandidates.items.map((item) => [item.word, item.source])).toEqual(
      [
        ["auditor", "role"],
        ["executive", "role"],
        ["netrunner", "role"],
        ["aasimar", "ancestry"],
        ["scarred", "visual-cue"],
        ["weathered", "unknown"],
      ],
    );

    const structuredOnly = await curationService.candidates(adminToken, {
      view: "open",
      environment: "all",
      source: "structured",
    });
    expect(structuredOnly.items.map((item) => item.word)).toEqual([
      "auditor",
      "executive",
      "netrunner",
      "aasimar",
    ]);

    const draft = await vocabularyService.draft(adminToken);
    const auditorItem = allCandidates.items.find(
      (item): item is CandidateWord => item.word === "auditor",
    )!;
    const plan = quickPromoteCandidateRequest(auditorItem, draft);
    expect(plan.ok).toBe(true);
    if (!plan.ok) throw new Error("Expected valid quick-promote plan");
    expect(plan.facet).toBe("specific-role");

    await vocabularyService.saveWord(adminToken, plan.request.word, {
      ...plan.request.input,
      reviewer: "Mira Voss",
    });

    const openAfter = await curationService.candidates(adminToken, {
      view: "open",
      environment: "all",
    });
    expect(openAfter.items.map((item) => item.word)).not.toContain("auditor");

    const addedAfter = await curationService.candidates(adminToken, {
      view: "added",
      environment: "all",
    });
    expect(addedAfter.items.map((item) => item.word)).toContain("auditor");
    const draftAfter = await vocabularyService.draft(adminToken);
    expect(
      draftAfter.entries.find((e) => e.word === "auditor")?.facets,
    ).toEqual(["specific-role"]);
  });

  it("surfaces a single-day structured role candidate in GET /api/admin/artwork/candidates while keeping a single-day visual-cue hidden", async () => {
    const adminToken = "admin-single-day-token";
    const db = createMigratedD1();
    const bucket = new Bucket();
    const env = {
      GEMINI_API_KEY: "test",
      BUCKET: bucket,
      CLOUD_BACKUP_ADMIN_TOKEN: adminToken,
      ANSWER_AGGREGATES: db,
      PUBLISH_WRITE_RATE_LIMITER: {
        limit: vi.fn(async () => ({ success: true })),
      },
    } as unknown as Env & AdminArtworkEnv;

    const reporter = new GeneratorArtworkReporter({
      enabled: async () => true,
      catalogue: async () => parseCatalogue(seedArtwork),
      readiness: () => validateDemandCatalogue(seedArtwork),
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
          { now: () => NOW },
        );
        return response ?? new Response("Not found", { status: 404 });
      },
    });

    const singleDayBatch = captureGenerator(
      "one-shot-adventure-generator",
      makeForms({ oneShot: { genre: "Fantasy" } }),
      "Fantasy",
    )!({
      title: "Debt of Ashes",
      summary: "A reading dispute.",
      lore: "",
      content: "### Thorne — cartomancer\nDraws every card.",
      labels: [],
      oneShot: {
        npcs: [{ name: "Thorne", role: "cartomancer" }],
      },
      visualCues: ["frostbitten"],
    } as unknown as GeneratorOutput)!;

    await reporter.report({}, singleDayBatch, new AbortController().signal);

    // Both candidates are persisted on the single UTC day.
    const stored = db.sqlite
      .prepare(
        "SELECT word, source, run_count FROM artwork_candidate_words ORDER BY word",
      )
      .all() as Array<Record<string, unknown>>;
    expect(stored).toEqual([
      { word: "cartomancer", source: "role", run_count: 1 },
      { word: "frostbitten", source: "visual-cue", run_count: 1 },
    ]);

    const res = await handleAdminRoutes(
      new Request("https://worker.test/api/admin/artwork/candidates", {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env,
      "/api/admin/artwork/candidates",
    );
    expect(res!.status).toBe(200);
    const body = (await res!.json()) as {
      threshold: { minRuns: number; minDays: number };
      structuredThreshold: { minRuns: number; minDays: number };
      items: CandidateWord[];
    };
    expect(body.structuredThreshold).toEqual({ minRuns: 1, minDays: 1 });
    expect(body.threshold).toEqual({ minRuns: 5, minDays: 2 });
    expect(
      body.items.map((item) => ({
        word: item.word,
        source: item.source,
        runs: item.runs,
        days: item.days,
      })),
    ).toEqual([{ word: "cartomancer", source: "role", runs: 1, days: 1 }]);

    const visualRes = await handleAdminRoutes(
      new Request(
        "https://worker.test/api/admin/artwork/candidates?source=visual-cue",
        {
          headers: { Authorization: `Bearer ${adminToken}` },
        },
      ),
      env,
      "/api/admin/artwork/candidates",
    );
    expect(visualRes!.status).toBe(200);
    const visualBody = (await visualRes!.json()) as { items: CandidateWord[] };
    expect(visualBody.items).toEqual([]);
  });
});
