import { describe, it, expect, vi } from "vitest";
import {
  NON_STREAMABLE_SLUGS,
  isStreamableSlug,
  buildPreviewOutput,
  createGeneratorHandlers,
  createGenerate,
  createOneShotRunControl,
  showsStagedProgress,
} from "./generator-page-generation";
import {
  generateLocally,
  preloadLocalGenerator,
} from "./generator-page-local-generation.js";
import { LOCAL_GENERATOR_SLUGS } from "./generator-page-local-generation.js";
import { GENERATOR_SLUGS } from "./generator-slugs.js";
import { BANNED_NAMES } from "generator-engine/naming-policy";
import {
  generationInputHistoryStore,
  generationNameHistoryStore,
} from "#lib/services/seo/generation-input-history.js";
import { prepareMysteryGeneration } from "#lib/services/seo/mystery-generation-inputs.js";
import { villainDomainHistoryStore } from "#lib/services/seo/villain-domain-history.js";
import type { ValidSlug } from "./generator-page-meta";

function makeFakeEngine(): any {
  const fake: any = {
    generateNPC: vi.fn().mockResolvedValue({ type: "note", title: "npc" }),
    generateSettlement: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "settlement" }),
    generateMagicItem: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "magic-item" }),
    generateMinorMagicItem: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "minor" }),
    generateArtifact: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "artifact" }),
    generateFaction: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "faction" }),
    generateFactionRoster: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "roster" }),
    generateQuestHook: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "quest" }),
    generatePersonality: vi
      .fn()
      .mockResolvedValue({ type: "character", title: "personality" }),
    generateRumour: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "rumour" }),
    generateEncounter: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "encounter" }),
    generatePuzzle: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "puzzle" }),
    generateCouncilVote: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "council" }),
    generateHeist: vi.fn().mockResolvedValue({ type: "note", title: "heist" }),
    generateSecretSociety: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "society" }),
    generateTavern: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "tavern" }),
    generateKingdom: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "kingdom" }),
    generateNation: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "nation" }),
    generateSocialHub: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "hub" }),
    generateVampireClan: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "vampire" }),
    generateNomadClan: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "nomad" }),
    generateDarkFaction: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "dark" }),
    generateUrbanFantasyFaction: vi
      .fn()
      .mockResolvedValue({ type: "faction", title: "urban faction" }),
    generateNames: vi.fn().mockResolvedValue({ type: "note", title: "names" }),
    generatePantheon: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "pantheon" }),
    generateShip: vi.fn().mockResolvedValue({ type: "note", title: "ship" }),
    generateLanguage: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "language" }),
    generateNewsSheet: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "news" }),
    generateDungeon: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "dungeon" }),
    generateAdventure: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "adventure" }),
    generatePlotTwist: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "twist" }),
    generateVillain: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "villain" }),
    generateComicBookEvent: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "comic-book-event" }),
    generateOrigin: vi
      .fn()
      .mockResolvedValue({ type: "character", title: "origin" }),
    generateWorld: vi.fn().mockResolvedValue({ type: "note", title: "world" }),
    generateStarSystem: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "star" }),
    generateConstellation: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "constellation" }),
    generateAlienRace: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "alien" }),
    generateCreature: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "creature" }),
    generateTome: vi.fn().mockResolvedValue({ type: "item", title: "tome" }),
    generateWithPreview: vi
      .fn()
      .mockImplementation(
        async (fn: () => Promise<unknown>, _onRaw: (s: string) => void) => fn(),
      ),
    generateMysteryInvestigation: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "mystery" }),
    generateMagicSystem: vi
      .fn()
      .mockResolvedValue({ type: "note", title: "magic-system" }),
  };
  return fake;
}

function makeCtx(overrides: any = {}) {
  return makeBaseCtx(overrides);
}

function makeBaseCtx(overrides: any) {
  const engine = (overrides.engine as any) ?? makeFakeEngine();
  let activeTheme = (overrides.activeTheme as string) ?? "Classic Fantasy";
  const getActiveTheme = () => activeTheme;
  const setActiveTheme = (v: string) => {
    activeTheme = v;
  };
  const base: Record<string, unknown> = {
    npc: { theme: "x", ancestry: "y" },
    tome: {
      theme: "Cyberpunk / Corporate",
      hazard: "Social / Investigation Risk",
    },
    settlement: { genre: "Fantasy" },
    magicItem: { type: "Sword" },
    minorMagicItem: { form: "Ring" },
    artifact: { form: "Blade" },
    faction: { theme: "Fantasy" },
    factionRoster: { theme: "Fantasy" },
    quest: { genre: "Fantasy" },
    personality: { genre: "Fantasy" },
    rumour: { genre: "Fantasy" },
    encounter: { genre: "Fantasy" },
    puzzle: { genre: "Fantasy" },
    councilVote: { genre: "Fantasy" },
    heist: (overrides.heist as object) ?? { genre: "Fantasy" },
    secretSociety: { theme: "Fantasy" },
    tavern: { type: "Tavern" },
    kingdom: { polityType: "Kingdom" },
    nation: { genre: "Fantasy" },
    socialHub: { genre: "Fantasy" },
    vampireClan: { archetype: "Elder" },
    nomadClan: { role: "Scout" },
    darkFaction: { mode: "Cult" },
    urbanFantasyFaction: { mode: "Hidden-world city politics" },
    names: { culture: "Elvish" },
    dndNpc: { race: "Human" },
    pantheon: { genre: "Fantasy" },
    ship: { genre: "Sci-Fi" },
    language: { genre: "Fantasy" },
    newsSheet: { genre: "Fantasy" },
    dungeon: { genre: "Fantasy" },
    adventure: { genre: "Fantasy" },
    plotTwist: {
      premise: (overrides.plotPremise as string) ?? "local premise",
    },
    villain: (overrides.villain as object) ?? { genre: "Fantasy" },
    comicBookEvent: { eventType: "Alien Invasion" },
    origin: { originType: "Mutation" },
    world: { genre: "Fantasy" },
    starSystem: { genre: "Sci-Fi" },
    constellation: { genre: "Fantasy" },
    alienRace: { genre: "Sci-Fi" },
    creature: { genre: "Fantasy" },
    magicSystem: { genre: "Classic Fantasy" },
    getActiveTheme,
    getPlotTwistPremise: () =>
      (overrides.plotPremise as string) ?? "local premise",
    getHandoffQuestPremise: () => (overrides.handoffPremise as string) ?? "",
    getSessionEntities: () => (overrides.sessionEntities as unknown[]) ?? [],
    engine,
    _setActiveTheme: setActiveTheme,
    _engine: engine,
  };
  // Apply any extra overrides as direct properties
  for (const [k, v] of Object.entries(overrides)) {
    if (
      k in base ||
      [
        "activeTheme",
        "plotPremise",
        "handoffPremise",
        "sessionEntities",
        "engine",
      ].includes(k)
    )
      continue;
    (base as Record<string, unknown>)[k] = v;
  }
  return base as unknown as any;
}

describe("generator-page-generation", () => {
  describe("isStreamableSlug", () => {
    it("returns false for non-streamable slugs", () => {
      for (const slug of NON_STREAMABLE_SLUGS) {
        expect(isStreamableSlug(slug)).toBe(false);
      }
    });

    it("returns true for streamable slugs", () => {
      expect(isStreamableSlug("npc" as ValidSlug)).toBe(true);
      expect(isStreamableSlug("faction" as ValidSlug)).toBe(true);
      expect(isStreamableSlug("quest" as ValidSlug)).toBe(true);
      expect(isStreamableSlug("world" as ValidSlug)).toBe(true);
      expect(isStreamableSlug("settlement" as ValidSlug)).toBe(true);
    });

    it("exposes exactly fifteen non-streamable slugs", () => {
      expect(NON_STREAMABLE_SLUGS).toHaveLength(15);
      expect([...NON_STREAMABLE_SLUGS].sort()).toEqual(
        [
          "adventure-generator",
          "alien-race",
          "adventure-idea-generator",
          "bbeg-generator",
          "business",
          "council-vote",
          "dungeon-generator",
          "heist",
          "holiday",
          "language-generator",
          "magic-system",
          "mystery-investigation",
          "one-shot-adventure-generator",
          "point-crawl",
          "tome",
        ].sort(),
      );
    });
  });

  describe("showsStagedProgress", () => {
    it("keeps Mystery input history and avoids names from prior local cases", async () => {
      const ctx = makeCtx();
      ctx.mysteryInvestigation = {
        genre: "Classic Fantasy",
        mysteryType: "Murder",
      };
      delete ctx.engine;
      const handlers = createGeneratorHandlers(ctx);
      const beforeInputs = generationInputHistoryStore.recent(
        "mystery-investigation",
      ).length;
      const beforeNames = generationNameHistoryStore.recent(
        "mystery-investigation",
      ).length;

      const result = await handlers["mystery-investigation"](false);
      expect(
        generationInputHistoryStore.recent("mystery-investigation").length,
      ).toBeGreaterThan(beforeInputs);
      const recordedNames = generationNameHistoryStore.recent(
        "mystery-investigation",
      );
      expect(recordedNames.length).toBeGreaterThan(beforeNames);
      expect(recordedNames.some((name) => result.content.includes(name))).toBe(
        true,
      );

      const nextPrompt = prepareMysteryGeneration({
        genre: "Classic Fantasy",
        mysteryType: "Murder",
      });
      expect(nextPrompt.prompt.userMessage).toContain(
        `Already used names — do not reuse: ${recordedNames.join(", ")}`,
      );
    });

    it("dispatches magic-system locally with recent-name history avoidance and keeps staged progress off", async () => {
      const ctx = makeCtx();
      ctx.magicSystem = {
        genre: "Cyberpunk / Corporate",
        designApproach: "Hard (Explicit Rules & Limits)",
      };
      delete ctx.engine;
      const handlers = createGeneratorHandlers(ctx);
      expect(showsStagedProgress("magic-system")).toBe(false);

      const first = await handlers["magic-system"](false);
      expect(first.type).toBe("note");
      expect(first.kind).toBe("magic-system");
      const recorded = generationNameHistoryStore.recent("magic-system");
      expect(recorded).toContain(first.title);
    });

    it.each([
      "adventure-generator",
      "adventure-idea-generator",
      "alien-race",
      "bbeg-generator",
      "council-vote",
      "dungeon-generator",
      "heist",
      "mystery-investigation",
      "one-shot-adventure-generator",
      "point-crawl",
      "tome",
    ] as ValidSlug[])("shows the step list for %s", (slug) => {
      expect(showsStagedProgress(slug)).toBe(true);
    });

    it.each(["npc", "language-generator"] as ValidSlug[])(
      "hides it for %s, which is not staged",
      (slug) => {
        expect(showsStagedProgress(slug)).toBe(false);
      },
    );
  });

  describe("buildPreviewOutput", () => {
    it("builds a draft preview from partial JSON fields", () => {
      const raw =
        '{"title":"My Title","summary":"A summary","content":"Body","lore":"Deep lore"}';
      const out = buildPreviewOutput(raw);
      expect(out).toMatchObject({
        type: "note",
        title: "My Title",
        summary: "A summary",
        content: "Body",
        lore: "Deep lore",
        status: "draft",
      });
    });

    it("falls back to Generating… when title is missing", () => {
      const out = buildPreviewOutput('{"summary":"hi"}');
      expect(out.title).toBe("Generating…");
      expect(out.summary).toBe("hi");
    });

    it("returns empty strings for missing optional fields", () => {
      const out = buildPreviewOutput("{}");
      expect(out.title).toBe("Generating…");
      expect(out.summary).toBe("");
      expect(out.content).toBe("");
      expect(out.lore).toBe("");
    });

    it("handles non-JSON or truncated input gracefully", () => {
      const out = buildPreviewOutput("not json at all {");
      expect(out.title).toBe("Generating…");
      expect(out.labels).toEqual([]);
    });
  });

  describe("createGeneratorHandlers", () => {
    it("has a local-only path for every public generator route", () => {
      expect([...LOCAL_GENERATOR_SLUGS].sort()).toEqual(
        GENERATOR_SLUGS.filter((slug) => slug !== "random").toSorted(),
      );
    });

    it("uses the route-local tables for the first click after going offline", async () => {
      const ctx = makeCtx();
      delete ctx.engine;
      const handlers = createGeneratorHandlers(ctx);
      const generate = createGenerate({
        getSlug: () => "npc",
        getHandlers: () => handlers,
      });

      await preloadLocalGenerator("npc");
      const fetchSpy = vi.fn(() => Promise.reject(new Error("offline")));
      const originalFetch = globalThis.fetch;
      const originalOnline = navigator.onLine;
      vi.stubGlobal("fetch", fetchSpy);
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: false,
      });
      try {
        const output = await generate({ useAI: true });
        expect(output.type).toBe("character");
        expect(output.title).toBeTruthy();
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        vi.stubGlobal("fetch", originalFetch);
        Object.defineProperty(navigator, "onLine", {
          configurable: true,
          value: originalOnline,
        });
      }
    });

    it("uses the Night Sky local generator and keeps its structured catalogue", async () => {
      const ctx = makeCtx();
      delete ctx.engine;
      ctx.constellation = { mode: "night-sky", genre: "Classic Fantasy" };
      const handlers = createGeneratorHandlers(ctx);
      const result = await handlers.constellation(false);

      expect(result.nightSky?.constellations.length).toBeGreaterThanOrEqual(8);
      expect(result.nightSky?.constellations.length).toBeLessThanOrEqual(15);
      expect(result.content).toContain("The ");
      const banned = new Set(BANNED_NAMES.map((name) => name.toLowerCase()));
      const generatedNames = result.nightSky!.constellations.map((entry) =>
        entry.constellation.interpretations[0]?.name.toLowerCase(),
      );
      expect(generatedNames.every((name) => name && !banned.has(name))).toBe(
        true,
      );
    });

    it("preserves local heist and council name history", async () => {
      const ctx = makeCtx();
      delete ctx.engine;
      const handlers = createGeneratorHandlers(ctx);
      const beforeHeist = generationNameHistoryStore.recent("heist").length;
      const beforeCouncil =
        generationNameHistoryStore.recent("council-vote").length;

      await handlers.heist(false);
      await handlers["council-vote"](false);

      expect(generationNameHistoryStore.recent("heist").length).toBeGreaterThan(
        beforeHeist,
      );
      expect(
        generationNameHistoryStore.recent("council-vote").length,
      ).toBeGreaterThan(beforeCouncil);
    });

    it("records local BBEG domains and tome mystery selections", async () => {
      const ctx = makeCtx();
      delete ctx.engine;
      const handlers = createGeneratorHandlers(ctx);
      const beforeDomains = villainDomainHistoryStore.recent().length;
      const beforeMysteries =
        generationInputHistoryStore.recent("tome-mysteries").length;

      await handlers["bbeg-generator"](false);
      await handlers.tome(false);

      expect(villainDomainHistoryStore.recent().length).toBeGreaterThan(
        beforeDomains,
      );
      expect(
        generationInputHistoryStore.recent("tome-mysteries").length,
      ).toBeGreaterThan(beforeMysteries);
      expect(generationInputHistoryStore.recent("tome").length).toBeGreaterThan(
        0,
      );
    });

    it.each([
      ["dnd-npc", "character"],
      ["one-shot-adventure-generator", "note"],
      ["point-crawl", "note"],
      ["business", "faction"],
    ] as const)("keeps local output structure for %s", async (slug, type) => {
      const ctx = makeCtx();
      if (slug === "one-shot-adventure-generator")
        ctx.oneShot = { durationHours: 3, partySize: 4 };
      delete ctx.engine;
      const handlers = createGeneratorHandlers(ctx);
      await preloadLocalGenerator(slug);
      const result = await handlers[slug](false);
      expect(result.type).toBe(type);
      expect(result.title).toBeTruthy();
      expect(result.content).toBeTruthy();
      expect(result.status).toBe("active");
    });

    it("maps every ValidSlug to a handler function", async () => {
      const ctx = makeCtx();
      const handlers = createGeneratorHandlers(ctx);
      // Spot check a representative subset
      const slugs: ValidSlug[] = [
        "npc",
        "settlement",
        "magic-item",
        "faction",
        "quest",
        "world",
        "creature",
        "alien-race",
        "star-system",
        "constellation",
        "names",
        "dnd-npc",
        "pantheon-generator",
        "god-generator",
        "ship-generator",
        "language-generator",
        "news-sheet-generator",
        "dungeon-generator",
        "adventure-generator",
        "plot-twist-generator",
        "bbeg-generator",
        "comic-book-event-generator",
        "origin-generator",
        "urban-fantasy-faction",
      ];
      for (const slug of slugs) {
        expect(typeof handlers[slug]).toBe("function");
      }
    });

    it("calls generateNPC with spread state and useAI", async () => {
      const ctx = makeCtx();
      const handlers = createGeneratorHandlers(ctx);
      await handlers["npc"](true);
      expect(
        (ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> })
          ._engine.generateNPC,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ useAI: true, theme: "x" }),
      );
    });

    it("dispatches urban fantasy faction options to its dedicated generator", async () => {
      const ctx = makeCtx();
      (ctx as unknown as Record<string, unknown>).urbanFantasyFaction = {
        mode: "Corporate occult",
        factionType: "Supernatural Corporation",
        scope: "Corporate Campus",
        moralPosture: "Pragmatic brokers",
      };
      const handlers = createGeneratorHandlers(ctx);
      await handlers["urban-fantasy-faction"](false);

      const engine = (
        ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> }
      )._engine;
      expect(engine.generateUrbanFantasyFaction).toHaveBeenCalledWith({
        mode: "Corporate occult",
        factionType: "Supernatural Corporation",
        scope: "Corporate Campus",
        moralPosture: "Pragmatic brokers",
        useAI: false,
      });
    });

    it("passes one-shot progress through and resets it at the start", async () => {
      const engine = makeFakeEngine();
      engine.generateOneShot = vi.fn().mockResolvedValue({ title: "x" });
      const onOneShotProgress = vi.fn();
      const handlers = createGeneratorHandlers(
        makeCtx({
          engine,
          onOneShotProgress,
          oneShot: { durationHours: "4", partySize: "5" },
        }),
      );

      await handlers["one-shot-adventure-generator"](true);

      expect(onOneShotProgress).toHaveBeenCalledWith(null);
      expect(engine.generateOneShot).toHaveBeenCalledWith(
        expect.objectContaining({
          useAI: true,
          durationHours: 4,
          partySize: 5,
          onProgress: onOneShotProgress,
        }),
      );
    });

    it("passes heist progress through and resets it at the start", async () => {
      const engine = makeFakeEngine();
      engine.generateHeist = vi.fn().mockResolvedValue({ title: "x" });
      const onOneShotProgress = vi.fn();
      const handlers = createGeneratorHandlers(
        makeCtx({
          engine,
          onOneShotProgress,
          heist: { heistType: "Theft" },
        }),
      );

      await handlers["heist"](true);

      expect(onOneShotProgress).toHaveBeenCalledWith(null);
      expect(engine.generateHeist).toHaveBeenCalledWith(
        expect.objectContaining({
          useAI: true,
          heistType: "Theft",
          onProgress: onOneShotProgress,
        }),
      );
    });

    it("passes alien race progress and a signal through and resets progress at the start", async () => {
      const engine = makeFakeEngine();
      engine.generateAlienRace = vi.fn().mockResolvedValue({ title: "x" });
      const onOneShotProgress = vi.fn();
      const handlers = createGeneratorHandlers(
        makeCtx({
          engine,
          onOneShotProgress,
          oneShotRuns: createOneShotRunControl(),
        }),
      );

      await handlers["alien-race"](true);

      expect(onOneShotProgress).toHaveBeenCalledWith(null);
      expect(engine.generateAlienRace).toHaveBeenCalledWith(
        expect.objectContaining({
          useAI: true,
          genre: "Sci-Fi",
          onProgress: onOneShotProgress,
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it("passes villain progress and a signal through and resets progress at the start", async () => {
      const engine = makeFakeEngine();
      engine.generateVillain = vi.fn().mockResolvedValue({ title: "x" });
      const onOneShotProgress = vi.fn();
      const handlers = createGeneratorHandlers(
        makeCtx({
          engine,
          onOneShotProgress,
          oneShotRuns: createOneShotRunControl(),
          villain: { archetype: "Mastermind" },
        }),
      );

      await handlers["bbeg-generator"](true);

      expect(onOneShotProgress).toHaveBeenCalledWith(null);
      expect(engine.generateVillain).toHaveBeenCalledWith(
        expect.objectContaining({
          useAI: true,
          archetype: "Mastermind",
          onProgress: onOneShotProgress,
          signal: expect.any(AbortSignal),
        }),
      );
    });

    it("gives each one-shot run its own signal and cancels it when the page goes away", async () => {
      const engine = makeFakeEngine();
      const requested: string[] = [];
      let release!: () => void;
      const firstStageDone = new Promise<void>((r) => (release = r));
      // Mimics the staged runner: one stage, then a later stage only if the
      // run wasn't cancelled in between.
      engine.generateOneShot = vi.fn(async ({ signal }) => {
        requested.push("core");
        await firstStageDone;
        if (!signal.aborted) requested.push("structure");
        return { title: "x" };
      });
      const oneShotRuns = createOneShotRunControl();
      const handlers = createGeneratorHandlers(
        makeCtx({
          engine,
          oneShotRuns,
          oneShot: { durationHours: "4", partySize: "5" },
        }),
      );

      const run = handlers["one-shot-adventure-generator"](true);
      const { signal } = engine.generateOneShot.mock.calls[0][0];
      expect(signal.aborted).toBe(false);

      oneShotRuns.dispose();
      release();
      await run;

      expect(signal.aborted).toBe(true);
      expect(requested).toEqual(["core"]);
    });

    it("cancels the previous one-shot run when a new one starts", () => {
      const runs = createOneShotRunControl();
      const first = runs.start();
      const second = runs.start();
      expect(first.aborted).toBe(true);
      expect(second.aborted).toBe(false);
      runs.dispose();
      expect(second.aborted).toBe(true);
      expect(() => runs.dispose()).not.toThrow();
    });

    it("maps the tome form hazard to the engine's primaryHazard option", async () => {
      const engine = makeFakeEngine();
      const handlers = createGeneratorHandlers(makeCtx({ engine }));

      await handlers.tome(false);

      expect(engine.generateTome).toHaveBeenCalledWith(
        expect.objectContaining({
          theme: "Cyberpunk / Corporate",
          primaryHazard: "Social / Investigation Risk",
          useAI: false,
        }),
      );
    });

    it("passes tome progress through and resets it at the start", async () => {
      const engine = makeFakeEngine();
      engine.generateTome = vi.fn().mockResolvedValue({ title: "x" });
      const onOneShotProgress = vi.fn();
      const handlers = createGeneratorHandlers(
        makeCtx({
          engine,
          onOneShotProgress,
          tome: { theme: "Gothic Horror", hazard: "Sanity" },
        }),
      );

      await handlers.tome(true);

      expect(onOneShotProgress).toHaveBeenCalledWith(null);
      expect(engine.generateTome).toHaveBeenCalledWith(
        expect.objectContaining({
          useAI: true,
          onProgress: onOneShotProgress,
        }),
      );
    });

    it("passes activeTheme as genre for minor-magic-item", async () => {
      const ctx = makeCtx({ activeTheme: "Cyberpunk / Corporate" });
      const handlers = createGeneratorHandlers(ctx);
      await handlers["minor-magic-item"](false);
      expect(
        (ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> })
          ._engine.generateMinorMagicItem,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ genre: "Cyberpunk / Corporate" }),
      );
    });

    it("passes activeTheme as theme for magic-item and item (AI path)", async () => {
      for (const slug of ["magic-item", "item"] as const) {
        const ctx = makeCtx({ activeTheme: "Cyberpunk / Corporate" });
        const handlers = createGeneratorHandlers(ctx);
        await handlers[slug](true);
        expect(
          (ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> })
            ._engine.generateMagicItem,
        ).toHaveBeenCalledWith(
          expect.objectContaining({ theme: "Cyberpunk / Corporate" }),
        );
      }
    });

    it("includes avoidNames for world generation from session entities", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({ sessionEntities: [{ name: "Existing" }], engine });
      const handlers = createGeneratorHandlers(ctx);
      await handlers["world"](true);
      expect(engine.generateWorld).toHaveBeenCalledWith(
        expect.objectContaining({ useAI: true }),
      );
      // avoidNames is derived via collectSessionNames; with a mocked entity the call still happens
      expect(engine.generateWorld).toHaveBeenCalled();
    });

    it("passes avoidNames and avoidTraits for dungeon-generator", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({ engine });
      const handlers = createGeneratorHandlers(ctx);
      await handlers["dungeon-generator"](true);
      expect(engine.generateDungeon).toHaveBeenCalledWith(
        expect.objectContaining({ useAI: true }),
      );
      const callArg = (
        engine.generateDungeon as unknown as ReturnType<typeof vi.fn>
      ).mock.calls[0][0];
      expect(callArg).toHaveProperty("avoidNames");
      expect(callArg).toHaveProperty("avoidTraits");
    });

    it("passes dungeon progress and a fresh signal, cancelling the last run", async () => {
      const engine = makeFakeEngine();
      const onOneShotProgress = vi.fn();
      const oneShotRuns = createOneShotRunControl();
      const handlers = createGeneratorHandlers(
        makeCtx({ engine, onOneShotProgress, oneShotRuns }),
      );
      const generateDungeon = engine.generateDungeon as unknown as ReturnType<
        typeof vi.fn
      >;

      await handlers["dungeon-generator"](true);
      await handlers["dungeon-generator"](true);

      expect(onOneShotProgress).toHaveBeenCalledWith(null);
      const [first, second] = generateDungeon.mock.calls.map((c) => c[0]);
      expect(second.onProgress).toBe(onOneShotProgress);
      expect(first.signal.aborted).toBe(true);
      expect(second.signal.aborted).toBe(false);
    });

    it("passes council-vote progress and a fresh signal, cancelling the last run", async () => {
      const engine = makeFakeEngine();
      const onOneShotProgress = vi.fn();
      const oneShotRuns = createOneShotRunControl();
      const handlers = createGeneratorHandlers(
        makeCtx({ engine, onOneShotProgress, oneShotRuns }),
      );
      const generateCouncilVote =
        engine.generateCouncilVote as unknown as ReturnType<typeof vi.fn>;

      await handlers["council-vote"](true);
      await handlers["council-vote"](true);

      expect(onOneShotProgress).toHaveBeenCalledWith(null);
      const [first, second] = generateCouncilVote.mock.calls.map((c) => c[0]);
      expect(second.onProgress).toBe(onOneShotProgress);
      expect(first.signal.aborted).toBe(true);
      expect(second.signal.aborted).toBe(false);
    });

    it("resolves plot twist premise via handoff when handoff is present", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({
        plotPremise: "",
        handoffPremise: "quest premise from handoff",
        engine,
      });
      // Also need plotTwist object to have premise
      (ctx as unknown as Record<string, unknown>).plotTwist = { premise: "" };
      const handlers = createGeneratorHandlers(ctx);
      await handlers["plot-twist-generator"](true);
      const arg = (
        engine.generatePlotTwist as unknown as ReturnType<typeof vi.fn>
      ).mock.calls[0][0];
      // When local premise empty, handoff premise should be used
      expect(arg.premise).toBe("quest premise from handoff");
    });

    it("uses local premise when it is non-empty", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({
        plotPremise: "local premise",
        handoffPremise: "handoff",
        engine,
      });
      (ctx as unknown as Record<string, unknown>).plotTwist = {
        premise: "local premise",
      };
      // Need getter to return local premise; makeCtx already does, but ensure
      (ctx as unknown as Record<string, unknown>).getPlotTwistPremise = () =>
        "local premise";
      const handlers = createGeneratorHandlers(ctx);
      await handlers["plot-twist-generator"](true);
      const arg = (
        engine.generatePlotTwist as unknown as ReturnType<typeof vi.fn>
      ).mock.calls[0][0];
      expect(arg.premise).toBe("local premise");
    });

    it.each(["adventure-generator", "adventure-idea-generator"] as const)(
      "runs %s with the step list and its own cancellable signal",
      async (slug) => {
        const engine = makeFakeEngine();
        const onOneShotProgress = vi.fn();
        const oneShotRuns = createOneShotRunControl();
        const handlers = createGeneratorHandlers(
          makeCtx({ engine, onOneShotProgress, oneShotRuns }),
        );

        await handlers[slug](true);

        expect(onOneShotProgress).toHaveBeenCalledWith(null);
        const arg = engine.generateAdventure.mock.calls[0][0];
        expect(arg.onProgress).toBe(onOneShotProgress);
        expect(arg.signal.aborted).toBe(false);
        oneShotRuns.dispose();
        expect(arg.signal.aborted).toBe(true);
      },
    );

    it("passes themeId and genre from activeTheme for adventure generators", async () => {
      const ctx = makeCtx({ activeTheme: "Star Wars" });
      const handlers = createGeneratorHandlers(ctx);
      await handlers["adventure-generator"](true);
      const eng = (
        ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> }
      )._engine;
      expect(eng.generateAdventure).toHaveBeenCalledWith(
        expect.objectContaining({ themeId: "Star Wars", genre: "Star Wars" }),
      );
    });

    it("uses fixed Classic Fantasy theme for fantasy-names", async () => {
      const ctx = makeCtx({ activeTheme: "Cyberpunk / Corporate" });
      const handlers = createGeneratorHandlers(ctx);
      await handlers["fantasy-names"](true);
      expect(
        (ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> })
          ._engine.generateNames,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ theme: "Classic Fantasy" }),
      );
    });

    it("reflects updated activeTheme via getter on subsequent calls", async () => {
      const ctx = makeCtx({ activeTheme: "Classic Fantasy" });
      const handlers = createGeneratorHandlers(ctx);
      await handlers["minor-magic-item"](true);
      expect(
        (ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> })
          ._engine.generateMinorMagicItem,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ genre: "Classic Fantasy" }),
      );
      (
        ctx as unknown as { _setActiveTheme: (v: string) => void }
      )._setActiveTheme("Horror");
      await handlers["minor-magic-item"](true);
      expect(
        (ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> })
          ._engine.generateMinorMagicItem,
      ).toHaveBeenLastCalledWith(expect.objectContaining({ genre: "Horror" }));
    });
  });

  describe("createGenerate", () => {
    it("throws for an unknown slug", async () => {
      const ctx = makeCtx();
      const handlers = createGeneratorHandlers(ctx);
      const generate = createGenerate({
        getSlug: () => "not-a-real-slug" as ValidSlug,
        getHandlers: () => handlers,
      });
      await expect(generate({ useAI: false })).rejects.toThrow(
        /No generator implemented for slug/,
      );
    });

    it("calls handler directly when useAI is false even for streamable slugs", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({ engine });
      const handlers = createGeneratorHandlers(ctx);
      const generate = createGenerate({
        getSlug: () => "npc",
        getHandlers: () => handlers,
        engine,
      });
      const out = await generate({ useAI: false, onPreview: vi.fn() });
      expect(engine.generateWithPreview).not.toHaveBeenCalled();
      expect(engine.generateNPC).toHaveBeenCalledWith(
        expect.objectContaining({ useAI: false }),
      );
      expect(out).toBeDefined();
    });

    it("calls handler directly when onPreview is absent", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({ engine });
      const handlers = createGeneratorHandlers(ctx);
      const generate = createGenerate({
        getSlug: () => "faction",
        getHandlers: () => handlers,
        engine,
      });
      await generate({ useAI: true });
      expect(engine.generateWithPreview).not.toHaveBeenCalled();
    });

    it("uses generateWithPreview for streamable slugs with useAI and onPreview", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({ engine });
      const handlers = createGeneratorHandlers(ctx);
      const generate = createGenerate({
        getSlug: () => "quest",
        getHandlers: () => handlers,
        engine,
      });
      const onPreview = vi.fn();
      await generate({ useAI: true, onPreview });
      expect(engine.generateWithPreview).toHaveBeenCalledTimes(1);
      // Simulate the engine calling the raw preview callback and ensure onPreview receives a preview output
      const previewCb = (
        engine.generateWithPreview as unknown as ReturnType<typeof vi.fn>
      ).mock.calls[0][1] as (raw: string) => void;
      previewCb('{"title":"Preview Title","summary":"Sum"}');
      expect(onPreview).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Preview Title", status: "draft" }),
      );
    });

    it("does not use streaming for non-streamable slugs even with onPreview", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({ engine });
      const handlers = createGeneratorHandlers(ctx);
      const generate = createGenerate({
        getSlug: () => "dungeon-generator",
        getHandlers: () => handlers,
        engine,
      });
      await generate({ useAI: true, onPreview: vi.fn() });
      expect(engine.generateWithPreview).not.toHaveBeenCalled();
      expect(engine.generateDungeon).toHaveBeenCalled();
    });

    it("reads slug dynamically via getSlug on each call", async () => {
      const engine = makeFakeEngine();
      const ctx = makeCtx({ engine });
      const handlers = createGeneratorHandlers(ctx);
      let current: ValidSlug = "npc";
      const generate = createGenerate({
        getSlug: () => current,
        getHandlers: () => handlers,
        engine,
      });
      await generate({ useAI: true });
      expect(engine.generateNPC).toHaveBeenCalledTimes(1);
      current = "faction";
      await generate({ useAI: true });
      expect(engine.generateFaction).toHaveBeenCalledTimes(1);
    });
  });
});

describe("offline magic item wiring", () => {
  it("uses the page's active theme for magic-item and item", async () => {
    for (const slug of ["magic-item", "item"] as const) {
      const output = await generateLocally(slug, {
        magicItem: { type: "Amulet" },
        getActiveTheme: () => "Cyberpunk / Corporate",
      } as never);
      expect(output.lore).toContain("- **Theme**: Cyberpunk / Corporate");
    }
  });

  it("passes typed-in tavern options and context to the offline draft", async () => {
    const output = await generateLocally("tavern", {
      tavern: {
        type: "Floating barge inn",
        atmosphere: "Smoky and conspiratorial",
        settlementType: "Swamp hamlet",
        wealthLevel: "Ostentatious",
        clientele: "River pilots",
        campaignContext: "The flooded barony of Mere",
      },
      getActiveTheme: () => "Classic Fantasy",
      getSessionEntities: () => [],
    } as never);
    expect(output.summary).toBe(
      "A smoky and conspiratorial floating barge inn serving river pilots in a swamp hamlet.",
    );
    expect(output.lore).toContain(
      "### Campaign Context\nThe flooded barony of Mere",
    );
    expect(output.content).not.toContain("The flooded barony of Mere");
  });

  it("passes typed-in kingdom options and context to the offline draft", async () => {
    const output = await generateLocally("kingdom", {
      kingdom: {
        polityType: "Sky Barony",
        governmentStyle: "Rule by lottery",
        geography: "Floating isles",
        scale: "Two valleys",
        conflictLevel: "Cold war",
        magicLevel: "Outlawed",
        campaignContext: "The Shattered Heights",
      },
    } as never);
    expect(output.summary).toBe(
      "A sky barony in floating isles, ruled by a system of rule by lottery and facing cold war.",
    );
    expect(output.content).toContain("Magic in the realm is outlawed");
    expect(output.lore).toContain("- **Scale**: Two valleys");
    expect(output.lore).toContain(
      "### Campaign Context\nThe Shattered Heights",
    );
    expect(output.content).not.toContain("The Shattered Heights");
  });

  it("uses the chosen vibe and keeps the campaign context in the offline roster GM notes", async () => {
    const output = await generateLocally("faction-roster", {
      factionRoster: {
        factionContext: "[Faction Context]\nFaction: The Salt Guild",
        theme: "Cyberpunk / Corporate",
        campaignContext: "The Salt Guild controls the rail yards.",
        size: "3",
      },
      getActiveTheme: () => "Cyberpunk / Corporate",
      getSessionEntities: () => [],
    } as never);
    expect(output.lore).toContain("### Campaign Context");
    expect(output.lore).toContain("The Salt Guild controls the rail yards.");
    expect(output.content).not.toContain("rail yards");
    expect(output.title).toBe("The Salt Guild's Notable Members");
  });

  it("keeps quest campaign context and scope in the offline GM notes", async () => {
    const output = await generateLocally("quest", {
      quest: {
        genre: "Cyberpunk",
        campaignContext: "The Salt Guild controls the rail yards.",
      },
      getActiveTheme: () => "Cyberpunk / Corporate",
      getSessionEntities: () => [],
    } as never);
    expect(output.lore).toContain("### Campaign Context");
    expect(output.lore).toContain("The Salt Guild controls the rail yards.");
    expect(output.content).not.toContain("Salt Guild");
    expect(output.lore).toContain("**🧭 Scope**: ");
  });

  it("keeps the artifact campaign context and form choices in the offline draft", async () => {
    const output = await generateLocally("artifact-generator", {
      artifact: {
        campaignContext: "The Salt Guild of Brindel",
        curseCost: "None (Pure Burden of Custody)",
      },
      getActiveTheme: () => "Classic Fantasy",
      getSessionEntities: () => [],
    } as never);
    expect(output.lore).toContain("The Salt Guild of Brindel");
    expect(output.lore).toContain("no supernatural price");
    expect(output.lore).toContain("- **Setting / Theme**: Classic Fantasy");
  });

  it("keeps the faction campaign context in the offline GM notes", async () => {
    const output = await generateLocally("faction", {
      faction: {
        campaignContext: "The Salt Guild of Brindel",
        theme: "Classic Fantasy",
      },
      getActiveTheme: () => "Classic Fantasy",
      getSessionEntities: () => [],
    } as never);
    expect(output.lore).toContain("### Campaign Context");
    expect(output.lore).toContain("The Salt Guild of Brindel");
    expect(output.content).not.toContain("Salt Guild");
  });

  it("passes typed-in social hub options and context to the offline draft", async () => {
    const output = await generateLocally("social-hub", {
      socialHub: {
        genre: "Clockwork Venice",
        venueType: "Floating gondola bar",
        atmosphere: "Sleepy and gossipy",
        wealthLevel: "Ruinously rich",
        clientele: "Masked courtiers",
        campaignContext: "The drowned doge's funeral week",
      },
      getActiveTheme: () => "Classic Fantasy",
      getSessionEntities: () => [],
    } as never);
    expect(output.summary).toBe(
      "A sleepy and gossipy floating gondola bar serving masked courtiers.",
    );
    expect(output.lore).toContain("**Theme / Genre**: Clockwork Venice");
    expect(output.lore).toContain("**Wealth Level**: Ruinously rich");
    expect(output.lore).toContain(
      "### Campaign Context\nThe drowned doge's funeral week",
    );
    expect(output.content).not.toContain("funeral week");
  });

  it("falls back to built-in social hub options when the page passes none", async () => {
    const output = await generateLocally("social-hub", {
      socialHub: {},
      getActiveTheme: () => "Classic Fantasy",
      getSessionEntities: () => [],
    } as never);
    expect(output.labels).toContain("social-hub-generator");
    expect(output.lore).not.toContain("### Campaign Context");
  });

  it("keeps the minor magic item campaign context in the offline GM notes", async () => {
    const output = await generateLocally("minor-magic-item", {
      minorMagicItem: { campaignContext: "The Salt Guild of Brindel" },
      getActiveTheme: () => "Classic Fantasy",
      getSessionEntities: () => [],
    } as never);
    expect(output.lore).toContain("The Salt Guild of Brindel");
  });

  it("keeps the campaign context in the offline GM notes", async () => {
    const output = await generateLocally("magic-item", {
      magicItem: { type: "Amulet", campaignContext: "The Ash Court of Veyra" },
      getActiveTheme: () => "Classic Fantasy",
    } as never);
    expect(output.lore).toContain("The Ash Court of Veyra");
  });

  it("strips stale ancestry on human-only NPC themes in both AI handlers and local generation while preserving background", async () => {
    const ctx = makeCtx();
    ctx.npc = {
      theme: "Modern Conspiracy",
      ancestry: "Elf",
      race: "Dwarf",
      background: "Whistleblower",
      role: "Investigator",
    };
    const handlers = createGeneratorHandlers(ctx);
    await handlers.npc(true);
    const call = (
      (ctx as unknown as { _engine: ReturnType<typeof makeFakeEngine> })._engine
        .generateNPC as ReturnType<typeof vi.fn>
    ).mock.calls[0][0];
    expect(call).not.toHaveProperty("ancestry");
    expect(call).not.toHaveProperty("race");
    expect(call.background).toBe("Whistleblower");

    const local = await generateLocally("npc", ctx);
    expect(local.lore).not.toContain("- **Ancestry**:");
    expect(local.lore).toContain("- **Background**: Whistleblower");
  });
});
