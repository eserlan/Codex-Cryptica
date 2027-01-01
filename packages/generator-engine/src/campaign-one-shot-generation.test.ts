import { describe, expect, it, vi } from "vitest";
import {
  CampaignGeneratorService,
  composeDraftVaultFields,
  type GeneratorVaultGateway,
} from "./campaign-generator-service";
import type {
  AIGeneratorCompleteOptions,
  AIGeneratorGateway,
  GenerationEvent,
  GeneratorRunRequest,
  GeneratorVaultContext,
} from "./campaign-generator-types";
import { ONE_SHOT_STAGE_GENERATION_CONFIG } from "./campaign-one-shot-generation";
import { buildOneShotStageVaultBlocks } from "./one-shot-stage-context";
import {
  corePrompt,
  finalePrompt,
  npcsPrompt,
  scenePrompt,
  structurePrompt,
} from "./one-shot-stage-prompts";
import { generateOneShotLocal, resolveOneShot } from "./public-one-shot";
import type { OneShotAdventure } from "./one-shot-types";

function seeded(seed = 11) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function sampleAdventure(): OneShotAdventure {
  return generateOneShotLocal(
    {
      durationHours: 4,
      genre: "Gothic Horror",
      emphasis: "Investigation / mystery",
      premise: "A signalman vanishes during a winter storm.",
    },
    seeded(),
  ).oneShot!;
}

function coreReply(a: OneShotAdventure) {
  const [patron, antagonist] = a.npcs;
  return JSON.stringify({
    title: "The Frost Relay",
    briefing: {
      ...a.briefing,
      secret: "GM_SECRET_DO_NOT_LEAK: The signalman Sabin caused the thaw.",
    },
    antagonist: {
      ...antagonist,
      backstory: "GM_ONLY_BACKSTORY",
      stopIf: "GM_ONLY_STOP_IF",
    },
    patron,
  });
}

function structureReply(a: OneShotAdventure) {
  const supporting = a.npcs.slice(2);
  return JSON.stringify({
    scenes: a.scenes.map((s) => ({
      id: s.id,
      title: s.title,
      kind: s.kind,
      essential: s.essential,
      minutes: s.minutes,
      purpose: s.purpose,
      location: s.location,
      npcIds: s.npcIds,
      next: s.next,
      whereabouts: s.whereabouts,
      routes: s.routes,
    })),
    npcs: supporting.map((n) => ({ id: n.id, name: n.name, role: n.role })),
    clues: a.clues,
    clock: a.clock,
    theories: a.theories,
    turn: a.turn,
    threads: a.threads,
    runningLate: a.timeBudget.runningLate,
    coverLocation: a.scenes[0].location,
    coverVisualCues: {
      primary: ["stone-tower"],
      setting: ["snowdrift"],
      mood: ["tense"],
      time: ["night"],
    },
  });
}

function sceneReply(a: OneShotAdventure, promptText: string) {
  const match = a.scenes.find((x) =>
    promptText.includes(`"title":"${x.title}"`),
  )!;
  return JSON.stringify({
    situation: `AI: ${match.situation}`,
    approaches: match.approaches,
    challenge: match.challenge,
    outcomes: match.outcomes,
    shorten: match.shorten,
    ...(match.kind === "opening"
      ? {
          opening: {
            readAloud: "Frost coats the iron shutters.",
            firstDecision: a.opening.firstDecision,
            involvement: a.opening.involvement,
          },
        }
      : {}),
  });
}

function seedReply() {
  return JSON.stringify({
    candidates: [
      {
        premise: "The relay tower went dark mid-watch.",
        stake: "the valley freezes",
        setting: "Relay Tower Nine",
        distinctiveElement: "cracked barometer",
        titleIdea: "Winter on Tower Nine",
      },
    ],
  });
}

function stageReply(
  a: OneShotAdventure,
  promptText: string,
  overrides: { failStage?: "core" | "structure" | "finale" | "review" } = {},
): string {
  if (
    promptText.includes("case seeds for") ||
    promptText.includes("adventure seeds")
  ) {
    return seedReply();
  }
  const first = promptText.split("\n")[0];
  if (first.startsWith("Plan the core")) {
    if (overrides.failStage === "core") throw new Error("core outage");
    return coreReply(a);
  }
  if (first.startsWith("Plan the scenes")) {
    if (overrides.failStage === "structure")
      throw new Error("structure outage");
    return structureReply(a);
  }
  if (first.startsWith("Work out how")) {
    if (overrides.failStage === "finale") throw new Error("finale outage");
    return JSON.stringify({
      solution: a.solution,
      endings: a.endings,
      decisions: a.decisions,
      epilogueHook: a.epilogueHook,
    });
  }
  if (first.startsWith("Write one scene")) return sceneReply(a, promptText);
  if (first.startsWith("Give the supporting")) {
    return JSON.stringify({
      npcs: a.npcs.slice(2).map((n) => ({
        id: n.id,
        motivation: `AI: ${n.motivation}`,
        knows: n.knows,
        reaction: n.reaction,
        cues: n.cues,
      })),
    });
  }
  if (overrides.failStage === "review") throw new Error("review outage");
  return "{}";
}

function vaultCtx(
  overrides: Partial<GeneratorVaultContext> = {},
): GeneratorVaultContext {
  return {
    themeId: "horror",
    themeName: "Bleak Winter",
    themeDescription: "Isolated mountain outposts under snow.",
    currentDate: "1894-11-12",
    targetEntityType: "note",
    categoryLabels: [{ id: "note", label: "Note" }],
    applyTemplate: false,
    sourceEntity: {
      id: "loc-1",
      title: "Ash Market",
      type: "location",
      contentExcerpt: "A windswept square of shuttered stalls.",
      loreExcerpt: "Smugglers meet beneath the granary.",
      visibility: "visible",
    },
    neighbors: [
      {
        id: "char-1",
        title: "Marshal Orlov",
        type: "character",
        contentExcerpt: "Keeps the mountain pass open.",
        visibility: "visible",
      },
      {
        id: "char-2",
        title: "Vespera Crowe",
        type: "character",
        contentExcerpt: "Secretly leads the frost cult.",
        visibility: "hidden",
      },
    ],
    worldSample: [
      {
        id: "fac-1",
        title: "Iron Guild",
        type: "faction",
        contentExcerpt: "Controls mountain rail freight.",
      },
    ],
    existingTitles: ["The Frozen Ledger", "Ash Market"],
    bannedNames: ["Vane"],
    cultureNaming: {
      culture: "Highland",
      guidance: ["Use Slavic-tinged surnames."],
    },
    nameExamples: ["Karel Novak", "Mina Soroka"],
    labelSuggestions: ["mystery", "winter"],
    includedContext: ["theme", "source", "neighbors", "world", "titles"],
    ...overrides,
  };
}

function oneShotRequest(
  overrides: Partial<GeneratorRunRequest> = {},
): GeneratorRunRequest {
  return {
    generatorId: "one-shot",
    themeId: "horror",
    useAI: true,
    instructions: "Focus on Marshal Orlov and Ash Market.",
    options: {
      genre: "",
      durationHours: "4",
      partySize: "4",
      emphasis: "Investigation / mystery",
      structure: "Three-act",
      system: "System-neutral",
      premise: "A signalman vanishes during a winter storm.",
    },
    vaultContext: vaultCtx(),
    ...overrides,
  };
}

describe("buildOneShotStageVaultBlocks", () => {
  it("formats bounded core and compact blocks, marks hidden entities GM-only, and keeps context names out of the ban list", () => {
    const req = oneShotRequest({
      vaultContext: vaultCtx({
        neighbors: Array.from({ length: 8 }, (_, i) => ({
          id: `n-${i}`,
          title: i === 0 ? "Vespera Crowe" : `Neighbor ${i}`,
          type: "character",
          contentExcerpt: "Connected NPC.",
          visibility: i === 0 ? "hidden" : "visible",
        })),
        worldSample: Array.from({ length: 10 }, (_, i) => ({
          id: `w-${i}`,
          title: `World Anchor ${i}`,
          type: "faction",
          contentExcerpt: "World faction.",
        })),
      }),
    });

    const blocks = buildOneShotStageVaultBlocks(req);
    expect(blocks.core).toContain("HIGHEST PRIORITY");
    expect(blocks.core).toContain("Focus on Marshal Orlov and Ash Market.");
    expect(blocks.core).toContain("Bleak Winter");
    expect(blocks.core).toContain("1894-11-12");
    expect(blocks.core).toContain("Ash Market (location)");
    expect(blocks.core).toContain("Vespera Crowe (character) (GM-only)");
    expect(blocks.core).toContain("briefing.premise");
    expect(blocks.core).toContain("opening.readAloud");
    expect(blocks.core).toContain("Use Slavic-tinged surnames.");
    expect(blocks.core).toContain("Karel Novak");
    // Bounded: max 5 neighbors, max 6 worldSample
    expect(blocks.core).not.toContain("Neighbor 5");
    expect(blocks.core).not.toContain("World Anchor 6");
    // Existing note title "The Frozen Ledger" is banned, while context entity "Ash Market" is NOT banned.
    expect(blocks.core).toContain("The Frozen Ledger");
    expect(blocks.core).not.toMatch(/Do NOT reuse.*Ash Market/s);

    expect(blocks.compact).toContain("Ash Market");
    expect(blocks.compact).toContain("Vespera Crowe (character) (GM-only)");
    expect(blocks.compact).toContain("The Frozen Ledger");
    expect(blocks.compact).toContain("(GM-only)");
    expect(blocks.compact).not.toContain(
      "A windswept square of shuttered stalls.",
    );
  });
});

describe("campaign one-shot generation", () => {
  it("runs staged AI generation with maxOutputTokens 16384, disableVaultTools true, and interaction undefined", async () => {
    const adventure = sampleAdventure();
    const seenOptions: Array<AIGeneratorCompleteOptions | undefined> = [];
    const seenPrompts: string[] = [];
    const complete = vi.fn<AIGeneratorGateway["complete"]>(
      async (prompt, _sys, opts) => {
        seenOptions.push(opts);
        seenPrompts.push(prompt);
        return stageReply(adventure, prompt);
      },
    );
    const service = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const draft = await service.generateDraft(oneShotRequest());
    expect(draft.title).toBe("The Frost Relay");
    expect(draft.entityType).toBe("note");
    expect(draft.oneShot).toBeDefined();
    expect(draft.oneShotMeta?.aiFallback).toBe(false);
    expect(draft.oneShotMeta?.coverLocation).toBe(adventure.scenes[0].location);
    expect(draft.oneShotMeta?.visualCues).toContain("stone-tower");

    expect(seenOptions.length).toBeGreaterThanOrEqual(6);
    for (const opts of seenOptions) {
      expect(opts?.generationConfig).toEqual(ONE_SHOT_STAGE_GENERATION_CONFIG);
      expect(opts?.generationConfig?.maxOutputTokens).toBe(16384);
      expect(opts?.disableVaultTools).toBe(true);
      expect(opts?.interaction).toBeUndefined();
    }
    expect(seenPrompts[0]).toContain("Ash Market");
    expect(seenPrompts[0]).toContain("Vespera Crowe (character) (GM-only)");
  });

  it("streams 6-step progress phase events including scene counts and emits final draft", async () => {
    const adventure = sampleAdventure();
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (prompt) =>
      stageReply(adventure, prompt),
    );
    const service = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const events: Array<GenerationEvent | { type: "draft"; draft: unknown }> =
      [];
    for await (const event of service.generateDraftStream(
      oneShotRequest({
        options: {
          durationHours: "4",
          partySize: "4",
          emphasis: "Investigation / mystery",
          structure: "Three-act",
          system: "System-neutral",
        },
      }),
    )) {
      events.push(event);
    }

    expect(events[0]).toEqual({ type: "started" });
    const phaseEvents = events.filter(
      (e): e is Extract<GenerationEvent, { type: "phase" }> =>
        e.type === "phase",
    );
    expect(phaseEvents.length).toBeGreaterThan(5);
    expect(phaseEvents[0].steps?.map((s) => s.id)).toEqual([
      "core",
      "structure",
      "finale",
      "scenes",
      "npcs",
      "review",
    ]);
    expect(
      phaseEvents.some((e) =>
        e.steps?.some((s) => s.id === "scenes" && s.detail?.includes("2 of")),
      ),
    ).toBe(true);
    expect(events.at(-1)).toMatchObject({
      type: "draft",
      draft: {
        title: "The Frost Relay",
        oneShotMeta: { aiFallback: false },
      },
    });
  });

  it("propagates partial fallback and reviewSkipped flags truthfully", async () => {
    const adventure = sampleAdventure();
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (prompt) =>
      stageReply(adventure, prompt, {
        failStage: prompt.startsWith("Work out how") ? "finale" : "review",
      }),
    );
    const service = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const draft = await service.generateDraft(oneShotRequest());
    expect(draft.oneShotMeta?.aiFallback).toBe(false);
    expect(draft.oneShotMeta?.aiReviewSkipped).toBe(true);
    expect(draft.oneShotMeta?.aiPartialFallback).toContain(
      "Finale and endings",
    );
  });

  it("falls back locally with aiFallback: true when AI is disabled or core fails", async () => {
    const completeDisabled = vi.fn();
    const disabledService = new CampaignGeneratorService({
      aiPolicy: { isEnabled: false, isAvailable: true },
      aiGateway: { complete: completeDisabled },
    });
    const disabledDraft = await disabledService.generateDraft(oneShotRequest());
    expect(completeDisabled).not.toHaveBeenCalled();
    expect(disabledDraft.oneShot).toBeDefined();
    expect(disabledDraft.oneShotMeta?.aiFallback).toBe(true);

    const adventure = sampleAdventure();
    const failingService = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: {
        complete: vi.fn(async (prompt) =>
          stageReply(adventure, prompt, { failStage: "core" }),
        ),
      },
    });
    const failedDraft = await failingService.generateDraft(oneShotRequest());
    expect(failedDraft.oneShot).toBeDefined();
    expect(failedDraft.oneShotMeta?.aiFallback).toBe(true);
  });

  it("stops on AbortSignal without falling back locally on both generateDraft and generateDraftStream", async () => {
    const controller = new AbortController();
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async () => {
      controller.abort();
      throw new DOMException("The operation was aborted", "AbortError");
    });
    const service = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    await expect(
      service.generateDraft(oneShotRequest(), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });

    const streamController = new AbortController();
    const streamComplete = vi.fn<AIGeneratorGateway["complete"]>(async () => {
      streamController.abort();
      throw new DOMException("The operation was aborted", "AbortError");
    });
    const streamService = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: streamComplete },
    });
    const events: unknown[] = [];
    for await (const event of streamService.generateDraftStream(
      oneShotRequest(),
      streamController.signal,
    )) {
      events.push(event);
    }
    expect(events.some((e: any) => e?.type === "draft")).toBe(false);
  });

  it("separates player-safe content from GM-only lore in composeDraftVaultFields and saves hidden by default", async () => {
    const adventure = sampleAdventure();
    const complete = vi.fn<AIGeneratorGateway["complete"]>(async (prompt) =>
      stageReply(adventure, prompt),
    );
    const vault: GeneratorVaultGateway = {
      canWrite: () => true,
      createEntity: vi.fn(async () => "note-1"),
      addConnection: vi.fn(async () => undefined),
    };
    const service = new CampaignGeneratorService({
      vault,
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete },
    });

    const draft = await service.generateDraft(oneShotRequest());
    const fields = composeDraftVaultFields(draft);
    expect(fields.content).toBe(draft.oneShot!.briefing.premise);
    expect(fields.content).not.toContain("GM_SECRET_DO_NOT_LEAK");
    expect(fields.content).not.toContain("GM_ONLY_BACKSTORY");
    expect(fields.content).not.toContain("GM Cheat Sheet");
    expect(fields.lore).toContain("GM_SECRET_DO_NOT_LEAK");
    expect(fields.lore).toContain("GM Cheat Sheet");

    await service.saveDraft({ draft, createRelationship: false });
    expect(vault.createEntity).toHaveBeenCalledWith(
      "note",
      draft.title,
      expect.objectContaining({
        kind: "one-shot",
        visibility: "hidden",
        content: fields.content,
        lore: fields.lore,
        labels: expect.arrayContaining(["hidden"]),
      }),
    );
  });

  it("keeps public one-shot stage prompts byte-identical when vaultBlock is omitted", () => {
    const resolved = resolveOneShot(
      { durationHours: 3, genre: "Classic Fantasy", emphasis: "Action" },
      seeded(),
    );
    const core = { title: "Bridge Watch" };
    const structure = { scenes: [], npcs: [] };
    const finale = { solution: { summary: "Cut the rope." } };
    const brief = {
      scene: { id: "scene-1", title: "Gate", kind: "opening", next: [] },
      clues: [],
      threads: [],
      npcs: [],
      isOpening: true,
      isFinale: false,
    };

    expect(corePrompt(resolved, "Extra").userMessage).toBe(
      corePrompt(resolved, "Extra", "").userMessage,
    );
    expect(structurePrompt(resolved, core).userMessage).toBe(
      structurePrompt(resolved, core, "").userMessage,
    );
    expect(finalePrompt(core, structure).userMessage).toBe(
      finalePrompt(core, structure, "").userMessage,
    );
    expect(
      scenePrompt(resolved, { core, structure, finale }, brief, []).userMessage,
    ).toBe(
      scenePrompt(resolved, { core, structure, finale }, brief, [], "")
        .userMessage,
    );
    expect(npcsPrompt({ core, structure }, []).userMessage).toBe(
      npcsPrompt({ core, structure }, [], "").userMessage,
    );
  });

  it("rejects staged AI titles colliding with existing vault titles or banned names in generateDraft and generateDraftStream", async () => {
    const adventure = sampleAdventure();
    const replyWithTitle = (title: string) =>
      vi.fn<AIGeneratorGateway["complete"]>(async (prompt) => {
        const raw = stageReply(adventure, prompt);
        if (prompt.split("\n")[0].startsWith("Plan the core")) {
          return JSON.stringify({ ...JSON.parse(raw), title });
        }
        return raw;
      });

    for (const collidingTitle of [
      "The Frozen Ledger",
      "  the frozen ledger  ",
      "Ash Market",
      "Vane",
    ]) {
      const service = new CampaignGeneratorService({
        aiPolicy: { isEnabled: true, isAvailable: true },
        aiGateway: { complete: replyWithTitle(collidingTitle) },
      });

      const draft = await service.generateDraft(oneShotRequest());
      expect(draft.title.trim().toLowerCase()).not.toBe(
        collidingTitle.trim().toLowerCase(),
      );
      expect(draft.oneShot?.title.trim().toLowerCase()).not.toBe(
        collidingTitle.trim().toLowerCase(),
      );
      expect(draft.oneShotMeta?.aiFallback).toBe(true);

      const streamEvents: Array<{ type: string; draft?: { title: string } }> =
        [];
      for await (const event of service.generateDraftStream(oneShotRequest())) {
        streamEvents.push(event as { type: string; draft?: { title: string } });
      }
      const streamedDraft = streamEvents.at(-1)?.draft;
      expect(streamedDraft).toBeDefined();
      expect(streamedDraft?.title.trim().toLowerCase()).not.toBe(
        collidingTitle.trim().toLowerCase(),
      );
    }

    // Allows non-colliding titles that merely reference the established anchor.
    const allowedService = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: { complete: replyWithTitle("Winter in Ash Market") },
    });
    const allowedDraft = await allowedService.generateDraft(oneShotRequest());
    expect(allowedDraft.title).toBe("Winter in Ash Market");
    expect(allowedDraft.oneShotMeta?.aiFallback).toBe(false);
  });

  it("tags hidden titles outside bounded context as (GM-only), emits secrecy directives, and separates them from visible ban prose", async () => {
    const { isOneShotTitleBanned } = await import("./one-shot-stage-context");
    const req = oneShotRequest({
      vaultContext: vaultCtx({
        sourceEntity: undefined,
        neighbors: [],
        worldSample: [
          {
            id: "loc-2",
            title: "Bright Harbour",
            type: "location",
            contentExcerpt: "Public dock.",
            visibility: "visible",
          },
        ],
        existingTitles: ["Public Note", "Secret Cult Ledger"],
        hiddenTitles: ["Secret Cult Ledger"],
      }),
    });

    const blocks = buildOneShotStageVaultBlocks(req);
    expect(blocks.core).toContain("Secret Cult Ledger (GM-only)");
    expect(blocks.core).toContain(
      "do NOT mention or reveal them in briefing.premise, briefing.hook, opening.readAloud, summary, or any player-facing content",
    );
    expect(blocks.core).toContain(
      "must NOT be revealed in briefing.premise, briefing.hook, or opening.readAloud",
    );
    expect(blocks.core).not.toMatch(
      /This ban applies only to the "title".*Secret Cult Ledger.*may still be referenced/s,
    );
    expect(blocks.compact).toContain("Secret Cult Ledger (GM-only)");
    expect(blocks.compact).toContain("Keep (GM-only) vault entries out of");
    expect(isOneShotTitleBanned("Secret Cult Ledger", req)).toBe(true);
  });

  it("emits secrecy directive and (GM-only) tag when selectedLanguage is hidden", () => {
    const req = oneShotRequest({
      vaultContext: vaultCtx({
        sourceEntity: undefined,
        neighbors: [],
        worldSample: [],
        existingTitles: [],
        selectedLanguage: {
          id: "lang-1",
          title: "Cipher Tongue",
          type: "note",
          contentExcerpt: "Hidden cult cant.",
          visibility: "hidden",
          legacy: true,
        },
      }),
    });

    const blocks = buildOneShotStageVaultBlocks(req);
    expect(blocks.core).toContain("Primary Language — Cipher Tongue (GM-only)");
    expect(blocks.core).toContain("must NOT be revealed in briefing.premise");
    expect(blocks.compact).toContain(
      "Primary Language — Cipher Tongue (GM-only)",
    );
  });

  it("guarantees a non-colliding fallback title when all 6 local seed titles are banned", async () => {
    const { ONE_SHOT_SEEDS } = await import("./one-shot-seeds");
    const { isOneShotTitleBanned } = await import("./one-shot-stage-context");
    const allSeedTitles = ONE_SHOT_SEEDS.fantasy.items.map(
      (item) =>
        `${item
          .replace(/^(a|an|the)\s+/i, "")
          .replace(
            /(^|[\s-])(\w)/g,
            (_, gap, c) => gap + c.toUpperCase(),
          )}: A Classic Fantasy One-Shot`,
    );
    expect(allSeedTitles).toHaveLength(6);

    const req = oneShotRequest({
      useAI: false,
      themeId: "fantasy",
      options: {
        genre: "Classic Fantasy",
        durationHours: "3",
        partySize: "4",
        emphasis: "Action",
        structure: "Three-act",
        system: "System-neutral",
      },
      vaultContext: vaultCtx({
        sourceEntity: undefined,
        neighbors: [],
        worldSample: [],
        existingTitles: allSeedTitles,
        bannedNames: [],
      }),
    });
    const service = new CampaignGeneratorService({
      aiPolicy: { isEnabled: false, isAvailable: false },
    });

    const draft = await service.generateDraft(req);
    expect(isOneShotTitleBanned(draft.title, req)).toBe(false);
    expect(draft.oneShot?.title).toBe(draft.title);
    expect(draft.content).toContain(draft.title);
    expect(draft.lore).toContain(draft.title);
  });

  it("tags hidden-derived cultureNaming and nameExamples as (GM-only) and emits secrecy directive even without hidden entities or hiddenTitles", () => {
    const hiddenReq = oneShotRequest({
      vaultContext: vaultCtx({
        sourceEntity: undefined,
        neighbors: [],
        worldSample: [],
        existingTitles: [],
        hiddenTitles: undefined,
        cultureNaming: {
          culture: "Stormber",
          guidance: ["Stormber names follow Magyar patterns."],
        },
        cultureNamingVisibility: "hidden",
        nameExamples: ["Béla", "Eszter"],
        nameExamplesVisibility: "hidden",
      }),
    });

    const hiddenBlocks = buildOneShotStageVaultBlocks(hiddenReq);
    expect(hiddenBlocks.core).toContain(
      "(GM-only) This vault records these naming conventions for the Stormber culture",
    );
    expect(hiddenBlocks.core).toContain(
      "(GM-only) Existing names from this world",
    );
    expect(hiddenBlocks.core).toContain(
      "must NOT be revealed in briefing.premise, briefing.hook, or opening.readAloud",
    );
    expect(hiddenBlocks.compact).toContain(
      "(GM-only) This vault records these naming conventions for the Stormber culture",
    );
    expect(hiddenBlocks.compact).toContain(
      "(GM-only) Existing names from this world",
    );
    expect(hiddenBlocks.compact).toContain(
      "Keep (GM-only) vault entries out of",
    );

    const visibleReq = oneShotRequest({
      vaultContext: vaultCtx({
        sourceEntity: undefined,
        neighbors: [],
        worldSample: [],
        existingTitles: [],
        hiddenTitles: undefined,
        cultureNaming: {
          culture: "Stormber",
          guidance: ["Stormber names follow Magyar patterns."],
        },
        cultureNamingVisibility: "visible",
        nameExamples: ["Béla", "Eszter"],
        nameExamplesVisibility: "visible",
      }),
    });

    const visibleBlocks = buildOneShotStageVaultBlocks(visibleReq);
    expect(visibleBlocks.core).not.toContain("(GM-only)");
    expect(visibleBlocks.core).not.toContain("must NOT be revealed");
    expect(visibleBlocks.compact).not.toContain("(GM-only)");
  });

  it("does not mark aiFallback when AI generation is disabled, and marks it when AI is unavailable or fails", async () => {
    const collectStreamDraft = async (
      service: CampaignGeneratorService,
      request: GeneratorRunRequest,
    ) => {
      let draft;
      for await (const event of service.generateDraftStream(request)) {
        if (event.type === "draft") draft = event.draft;
      }
      return draft;
    };

    const disabledService = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
    });
    const offReq = oneShotRequest({ useAI: false });
    const offDraft = await disabledService.generateDraft(offReq);
    expect(offDraft.oneShotMeta?.aiFallback).toBe(false);
    const offStreamDraft = await collectStreamDraft(disabledService, offReq);
    expect(offStreamDraft?.oneShotMeta?.aiFallback).toBe(false);

    const unavailableService = new CampaignGeneratorService({
      aiPolicy: { isEnabled: false, isAvailable: false },
    });
    const onReq = oneShotRequest({ useAI: true });
    const unavailableDraft = await unavailableService.generateDraft(onReq);
    expect(unavailableDraft.oneShotMeta?.aiFallback).toBe(true);
    const unavailableStreamDraft = await collectStreamDraft(
      unavailableService,
      onReq,
    );
    expect(unavailableStreamDraft?.oneShotMeta?.aiFallback).toBe(true);

    const failingGateway: AIGeneratorGateway = {
      complete: vi.fn().mockRejectedValue(new Error("AI timeout")),
    };
    const failingService = new CampaignGeneratorService({
      aiPolicy: { isEnabled: true, isAvailable: true },
      aiGateway: failingGateway,
    });
    const failedDraft = await failingService.generateDraft(onReq);
    expect(failedDraft.oneShotMeta?.aiFallback).toBe(true);
    const failedStreamDraft = await collectStreamDraft(failingService, onReq);
    expect(failedStreamDraft?.oneShotMeta?.aiFallback).toBe(true);
  });
});
