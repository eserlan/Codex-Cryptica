// @vitest-environment node
/**
 * Real cross-layer contract test (#5931):
 * CampaignGeneratorService -> captureCampaignGeneration -> GeneratorArtworkReporter
 * -> Worker handleArtworkDemandRoute (/api/artwork-demand/v4 & /candidates)
 * backed by an in-memory SQLite D1 database with all production migrations applied.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { CampaignGeneratorService } from "generator-engine/campaign-generator-service";
import type { GeneratorRunRequest } from "generator-engine/campaign-generator-types";
import { parseCatalogue } from "@codex/adventure-artwork-engine";
import { replayArtworkDemand } from "../../../../../../packages/adventure-artwork-engine/src/demand-replay";
import { validateDemandCatalogue } from "@codex/adventure-artwork-engine/demand";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { handleArtworkDemandRoute } from "../../../../../workers/oracle-proxy/src/artwork-demand";
import type { D1DatabaseLike } from "../../../../../workers/oracle-proxy/src/answer-aggregates";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import {
  GeneratorArtworkReporter,
  reportingAllowed,
} from "../seo/generator-artwork-report";
import { captureCampaignGeneration } from "./campaign-artwork-report";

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

function createMigratedD1(): D1DatabaseLike & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  databases.push(sqlite);
  for (const file of [
    "0002_artwork_cue_demand.sql",
    "0003_artwork_demand_versions.sql",
    "0004_artwork_demand_outcomes.sql",
    "0005_artwork_demand_origin.sql",
    "0006_artwork_candidate_words.sql",
    "0007_artwork_demand_vocabulary.sql",
  ]) {
    sqlite.exec(migration(file));
  }
  return {
    sqlite,
    prepare(query) {
      const stmt = sqlite.prepare(query);
      return {
        bind(...values) {
          return {
            async run() {
              stmt.run(...(values as SQLInputValue[]));
              return { success: true };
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
  };
}

const ORIGIN = "https://staging.codexcryptica.com";
const NOW = "2026-12-13T12:00:00.000Z";

function createHarness(allowed = true) {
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
        { now: () => NOW },
      );
      return response ?? new Response("Not found", { status: 404 });
    },
  });
  return { db, reporter, postedUrls };
}

describe("campaign artwork demand cross-layer D1 contract", () => {
  it("persists v4 demand and multi-word candidate words into SQLite D1 without leaking vault names or user text", async () => {
    const { db, reporter, postedUrls } = createHarness(true);
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: {
        complete: async () =>
          JSON.stringify({
            title: "Brother Malakor",
            summary: "A masked apothecary.",
            lore: "### Who\nMalakor serves the wardens of Thornhold.",
            labels: ["npc", "Shadow Vault Label"],
            visualCues: [
              "male",
              "plague doctor",
              "scarred",
              "night",
              "lantern",
              "thornhold",
              "shadowvault",
              "ashford",
            ],
          }),
      },
    });

    const request: GeneratorRunRequest = {
      generatorId: "npc",
      themeId: "fantasy",
      useAI: true,
      instructions: "Make a night apothecary wearing a lantern cloak",
      options: {
        race: "Human",
        role: "Scholar",
        customNote: "ashford secret",
      },
      vaultContext: {
        themeId: "fantasy",
        themeName: "Classic Fantasy",
        categoryLabels: [],
        applyTemplate: false,
        neighbors: [],
        worldSample: [],
        existingTitles: ["Shadowvault"],
      },
    };

    const project = captureCampaignGeneration(request)!;
    const draft = await svc.generateDraft(request);
    expect(draft.visualCues).toEqual([
      "male",
      "plague doctor",
      "scarred",
      "night",
      "lantern",
      "thornhold",
      "shadowvault",
      "ashford",
    ]);

    const batch = project(draft)!;
    await reporter.report(draft, batch, new AbortController().signal);

    expect(postedUrls.slice().sort()).toEqual([
      "https://worker.test/api/artwork-demand/candidates",
      "https://worker.test/api/artwork-demand/v4",
    ]);

    const demandRows = db.sqlite
      .prepare("SELECT * FROM artwork_cue_demand_v4")
      .all() as Array<Record<string, unknown>>;
    expect(demandRows).toHaveLength(1);
    expect(demandRows[0]).toMatchObject({
      type: "npc",
      genre: "fantasy",
      requested_genre: "fantasy",
      origin: "public-generator",
      signal_kind: "generated",
      environment: "staging",
      hit_count: 1,
    });
    expect(JSON.stringify(demandRows)).not.toMatch(
      /Malakor|Thornhold|Shadowvault|ashford|Shadow Vault Label|\bnight\b/i,
    );

    const candidateRows = db.sqlite
      .prepare(
        "SELECT word, type, genre, environment, run_count FROM artwork_candidate_words ORDER BY word",
      )
      .all() as Array<Record<string, unknown>>;
    expect(candidateRows).toEqual([
      {
        word: "plague-doctor",
        type: "npc",
        genre: "fantasy",
        environment: "staging",
        run_count: 1,
      },
      {
        word: "scarred",
        type: "npc",
        genre: "fantasy",
        environment: "staging",
        run_count: 1,
      },
    ]);

    // Replay parity on the Worker's v4 GET export.
    const exportRes = await handleArtworkDemandRoute(
      new Request(
        "https://worker.test/api/artwork-demand/v4?environment=staging&origin=public-generator&signalKind=generated",
      ),
      {
        GEMINI_API_KEY: "test",
        ANSWER_AGGREGATES: db,
      } as Env,
      "/api/artwork-demand/v4",
    );
    const exported = (await exportRes!.json()) as { items: unknown[] };
    const ready = await validateDemandCatalogue(seedArtwork);
    const replay = replayArtworkDemand(exported.items, seedArtwork, ready);
    expect(replay.rejected).toBe(0);
    expect(replay.rows).toHaveLength(1);
  });

  it("persists creature and dungeon demand signals via the same D1 contract", async () => {
    const { db, reporter } = createHarness(true);
    const svc = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: {
        complete: async () =>
          JSON.stringify({
            title: "Mire-Wolf",
            summary: "A bog predator.",
            lore: "### Origin\nSwamp.",
            labels: ["creature"],
            visualCues: ["wolf", "swamp", "chitin-plated"],
          }),
      },
    });
    const req: GeneratorRunRequest = {
      generatorId: "creature",
      themeId: "fantasy",
      useAI: true,
      options: {
        genre: "Classic Fantasy",
        category: "Natural Beast",
        size: "Small",
      },
    };
    const project = captureCampaignGeneration(req)!;
    const draft = await svc.generateDraft(req);
    await reporter.report(draft, project(draft)!, new AbortController().signal);

    const dungeonReq: GeneratorRunRequest = {
      generatorId: "dungeon",
      themeId: "horror",
      useAI: true,
      options: {
        purpose: "Temple & Shrine",
        currentState: "Abandoned Ruins",
      },
    };
    const dungeonDraft = {
      title: "Drowned Sanctum",
      entityType: "location" as const,
      summary: "A flooded obsidian shrine.",
      content: "### Entrance\nCold water laps the broken steps.",
      lore: "### Secret\nAn altar beneath the nave.",
      labels: ["dungeon"],
      sourceGeneratorId: "dungeon" as const,
      templateApplied: false,
      visualCues: ["ruins", "submerged-arch", "ominous", "night"],
    };
    const dungeonBatch = captureCampaignGeneration(dungeonReq)!(dungeonDraft)!;
    await reporter.report(
      dungeonDraft,
      dungeonBatch,
      new AbortController().signal,
    );

    const demandRows = db.sqlite
      .prepare(
        "SELECT type, genre, known_cues, origin, signal_kind FROM artwork_cue_demand_v4 ORDER BY type",
      )
      .all() as Array<Record<string, unknown>>;
    expect(demandRows).toEqual([
      {
        type: "location",
        genre: "horror",
        known_cues: JSON.stringify(["night", "ominous", "ruins", "temple"]),
        origin: "public-generator",
        signal_kind: "generated",
      },
      {
        type: "monster",
        genre: "fantasy",
        known_cues: JSON.stringify(["beast", "small", "swamp", "wolf"]),
        origin: "public-generator",
        signal_kind: "generated",
      },
    ]);

    const candidateRows = db.sqlite
      .prepare("SELECT word, type FROM artwork_candidate_words ORDER BY word")
      .all() as Array<Record<string, unknown>>;
    expect(candidateRows).toEqual([
      { word: "chitin-plated", type: "monster" },
      { word: "submerged-arch", type: "location" },
    ]);
  });

  it("transmits zero requests and writes nothing to D1 when GPC or webdriver opts out", async () => {
    const { db, reporter, postedUrls } = createHarness(false);
    const req: GeneratorRunRequest = {
      generatorId: "settlement",
      themeId: "fantasy",
      useAI: false,
      options: { type: "Town" },
    };
    const batch = captureCampaignGeneration(req)!({
      title: "Saltmere",
      entityType: "location",
      summary: "A port town.",
      lore: "Saltmere sits by the bay.",
      labels: ["Town"],
      sourceGeneratorId: "settlement",
      templateApplied: false,
      visualCues: ["cobblestone"],
    })!;
    await reporter.report({}, batch, new AbortController().signal);
    expect(postedUrls).toEqual([]);
    expect(
      db.sqlite.prepare("SELECT * FROM artwork_cue_demand_v4").all(),
    ).toEqual([]);
    expect(
      db.sqlite.prepare("SELECT * FROM artwork_candidate_words").all(),
    ).toEqual([]);
  });
});
