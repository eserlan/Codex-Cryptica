import { describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";
import {
  CampaignGeneratorRequestBuilder,
  collectSourceConnections,
} from "./campaign-generator-request";

const entity = (id: string, title: string, targets: string[] = []) =>
  ({
    id,
    title,
    type: "location",
    content: "",
    labels: [],
    aliases: [],
    status: "active",
    connections: targets.map((target) => ({
      target,
      type: "related",
      strength: 1,
    })),
  }) as Entity;

function setup() {
  const entities = {
    source: entity("source", "Anchor", ["outbound"]),
    inbound: entity("inbound", "Neighbour", ["source"]),
    outbound: entity("outbound", "Far shore"),
  };
  const deps = {
    worldService: {
      getMetadata: vi.fn(async (_id: string) => ({
        name: "Modern City",
        description: "",
      })),
      getFrontPageEntity: vi.fn(
        async (
          _id: string,
        ): Promise<{ id: string; chronicle: string; content: string } | null> =>
          null,
      ),
    },
    vault: {
      activeVaultId: "vault-1",
      entities,
      getActiveFolderHandle: vi.fn(async () => null),
      getActiveVaultHandle: vi.fn(async () => null),
      loadEntityContent: vi.fn(async (_id: string) => {}),
      isContentVerified: vi.fn((_id: string) => true),
    },
    categories: { list: [{ id: "location", label: "Location" }] },
    themeStore: {
      worldThemeId: "fantasy",
      activeTheme: { name: "Fantasy", description: "A world" },
    },
    calendarStore: { config: { presentYear: 42, epochLabel: "AE" } },
    entityTemplateService: {
      resolveTemplate: vi.fn(async () => "## Appearance"),
    },
    searchService: { search: vi.fn(async () => [{ id: "inbound" }]) },
    interactionSessions: { enabled: true },
    generatorSessionManager: {
      enabled: true,
      prepare: vi.fn(() => ({
        input: "turn",
        previousInteractionId: "previous",
      })),
    },
  };
  const builder = new CampaignGeneratorRequestBuilder(
    deps as unknown as ConstructorParameters<
      typeof CampaignGeneratorRequestBuilder
    >[0],
  );
  return { builder, deps };
}

const policy = { isEnabled: true, isAvailable: true };

describe("campaign generator request", () => {
  it("rejects a world switch during record hydration before preparing AI context", async () => {
    const { builder, deps } = setup();
    deps.vault.loadEntityContent.mockImplementation(async () => {
      deps.vault.activeVaultId = "other-world";
    });
    await expect(
      builder.build(
        { generatorId: "rumour", options: {}, useAI: true },
        null,
        () => policy,
      ),
    ).rejects.toMatchObject({
      name: "AbortError",
      message: expect.stringContaining("Vault changed"),
    });
    expect(deps.generatorSessionManager.prepare).not.toHaveBeenCalled();
    expect(deps.worldService.getFrontPageEntity).not.toHaveBeenCalled();
  });

  it("caps welcome-page prose and refuses a world switch during lookup", async () => {
    const { builder, deps } = setup();
    deps.worldService.getFrontPageEntity.mockResolvedValue({
      id: "welcome",
      chronicle: "City lore ".repeat(1000),
      content: "",
    });
    const request = await builder.build(
      { generatorId: "rumour", options: {}, useAI: true },
      null,
      () => policy,
    );
    expect(request.vaultContext?.worldSample[0]?.contentExcerpt).toHaveLength(
      4000,
    );
    deps.worldService.getMetadata.mockImplementation(async () => {
      deps.vault.activeVaultId = "other-world";
      return { name: "Wrong world", description: "Wrong lore" };
    });
    await expect(
      builder.build(
        { generatorId: "rumour", options: {}, useAI: true },
        null,
        () => policy,
      ),
    ).rejects.toMatchObject({
      name: "AbortError",
      message: expect.stringContaining("Vault changed"),
    });
  });

  it("falls back to the current world's welcome page when selected records have no prose", async () => {
    const { builder, deps } = setup();
    deps.worldService.getFrontPageEntity.mockResolvedValue({
      id: "welcome",
      chronicle: "A modern investigation setting with city detectives.",
      content: "",
    });
    const request = await builder.build(
      { generatorId: "rumour", options: {}, useAI: true },
      null,
      () => policy,
    );
    expect(deps.worldService.getFrontPageEntity).toHaveBeenCalledWith(
      "vault-1",
    );
    expect(request.vaultContext?.worldSample).toEqual([
      expect.objectContaining({
        id: "welcome",
        contentExcerpt: expect.stringContaining("modern investigation"),
      }),
    ]);
  });

  it("leaves context empty when the welcome page has no description", async () => {
    const { builder } = setup();
    const request = await builder.build(
      { generatorId: "rumour", options: {}, useAI: true },
      null,
      () => policy,
    );
    expect(
      request.vaultContext?.worldSample.every(
        (record) => !record.contentExcerpt && !record.loreExcerpt,
      ),
    ).toBe(true);
  });

  it("hydrates bounded modern world records before preparing AI rumour context", async () => {
    const { builder, deps } = setup();
    deps.themeStore.worldThemeId = "modern";
    deps.themeStore.activeTheme = {
      name: "Modern",
      description: "Contemporary investigation",
    };
    deps.vault.loadEntityContent.mockImplementation(async (id: string) => {
      const record =
        deps.vault.entities[id as keyof typeof deps.vault.entities];
      record.content =
        "Detective Mara investigates corruption at the city police station.";
    });
    const result = await builder.build(
      { generatorId: "rumour", options: {}, useAI: true },
      null,
      () => policy,
    );
    expect(deps.worldService.getFrontPageEntity).not.toHaveBeenCalled();
    expect(result.themeId).toBe("modern");
    expect(result.vaultContext?.worldSample).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          contentExcerpt: expect.stringContaining("Detective Mara"),
        }),
      ]),
    );
    expect(deps.vault.loadEntityContent).toHaveBeenCalledTimes(3);
    expect(deps.generatorSessionManager.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ vaultContext: result.vaultContext }),
    );
  });

  it("does not dispatch when a selected rumour record failed to load, even if another has prose", async () => {
    const { builder, deps } = setup();
    deps.vault.loadEntityContent.mockImplementation(async (id: string) => {
      if (id === "inbound") {
        deps.vault.entities.inbound.content = "Loaded neighbour lore.";
      }
    });
    // The production loader catches storage errors and resolves, leaving the
    // affected record unverified. Other selected records may still load.
    deps.vault.isContentVerified.mockImplementation(
      (id: string) => id !== "outbound",
    );
    await expect(
      builder.build(
        { generatorId: "rumour", options: {}, useAI: true },
        null,
        () => policy,
      ),
    ).rejects.toThrow("Could not load rumour context for outbound");
    expect(deps.generatorSessionManager.prepare).not.toHaveBeenCalled();
  });

  it("collects inbound and outbound connections without including unrelated entities", () => {
    const { deps } = setup();
    expect([
      ...collectSourceConnections(deps.vault.entities, "source"),
    ]).toEqual(["outbound", "inbound"]);
    expect([
      ...collectSourceConnections(deps.vault.entities, "missing"),
    ]).toEqual([]);
  });

  it("builds context and an interaction using the trimmed instruction and calendar", async () => {
    const { builder, deps } = setup();
    const result = await builder.build(
      {
        generatorId: "ship",
        options: {},
        useAI: true,
        instructions: "  A trading ship  ",
      },
      "source",
      () => policy,
    );
    expect(result.instructions).toBe("A trading ship");
    expect(result.vaultContext).toEqual(
      expect.objectContaining({
        currentDate: "42 AE",
        templateOutline: "## Appearance",
        applyTemplate: true,
      }),
    );
    expect(deps.entityTemplateService.resolveTemplate).toHaveBeenCalledWith(
      "ship",
      "fantasy",
      null,
    );
    expect(deps.searchService.search).toHaveBeenCalledWith("A trading ship", {
      limit: 8,
    });
    expect(result.interaction).toEqual({
      input: "turn",
      previousInteractionId: "previous",
      store: true,
    });
  });

  it("falls back to system templates and type sampling when vault handles and search fail", async () => {
    const { builder, deps } = setup();
    deps.vault.getActiveFolderHandle.mockRejectedValueOnce(
      new Error("unavailable"),
    );
    deps.searchService.search.mockRejectedValueOnce(new Error("no index"));
    const result = await builder.build(
      { generatorId: "npc", options: {}, useAI: false },
      "source",
      () => policy,
    );
    expect(deps.entityTemplateService.resolveTemplate).toHaveBeenCalledWith(
      "location",
      "fantasy",
    );
    expect(result.instructions).toBeTruthy();
    expect(result.interaction).toBeUndefined();
    expect(deps.generatorSessionManager.prepare).not.toHaveBeenCalled();
  });

  it("does not start interactions when AI is disabled and propagates a failed default template", async () => {
    const { builder, deps } = setup();
    await builder.build(
      { generatorId: "npc", options: {}, useAI: true },
      null,
      () => ({ ...policy, isEnabled: false }),
    );
    expect(deps.generatorSessionManager.prepare).not.toHaveBeenCalled();
    expect(deps.searchService.search).not.toHaveBeenCalled();
    deps.entityTemplateService.resolveTemplate.mockRejectedValue(
      new Error("template unavailable"),
    );
    await expect(
      builder.build(
        { generatorId: "npc", options: {}, useAI: false },
        null,
        () => policy,
      ),
    ).rejects.toThrow("template unavailable");
  });
  it("uses the latest event year when the calendar has no present year and ignores unavailable naming notes", async () => {
    const { builder, deps } = setup();
    deps.calendarStore.config.presentYear = 0;
    deps.vault.entities.source.start_date = { year: 77, month: 1, day: 1 };
    deps.vault.entities.source.labels = ["Stormber culture"];
    Object.assign(deps.vault.entities, {
      naming: {
        ...entity("naming", "Stormber naming conventions"),
        type: "note",
      },
    });
    deps.vault.loadEntityContent.mockRejectedValueOnce(
      new Error("unavailable"),
    );
    const result = await builder.build(
      { generatorId: "ship", options: {}, useAI: false },
      "source",
      () => policy,
    );
    expect(result.vaultContext?.currentDate).toBe("77 AE");
    expect(deps.vault.loadEntityContent).toHaveBeenCalledWith("naming");
  });

  it("reads the current AI policy after preparing vault context", async () => {
    const { builder, deps } = setup();
    let enabled = true;
    deps.searchService.search.mockImplementationOnce(async () => {
      enabled = false;
      return [];
    });
    const result = await builder.build(
      {
        generatorId: "npc",
        options: {},
        useAI: true,
        instructions: "A sailor",
      },
      null,
      () => ({ isEnabled: enabled, isAvailable: true }),
    );
    expect(result.interaction).toBeUndefined();
    expect(deps.generatorSessionManager.prepare).not.toHaveBeenCalled();
  });

  it("propagates hidden entity visibility through CampaignGeneratorRequestBuilder into buildOneShotStageVaultBlocks (GM-only tag and secrecy directive)", async () => {
    const { buildOneShotStageVaultBlocks } =
      await import("generator-engine/one-shot-stage-context");
    const { builder, deps } = setup();
    deps.vault.entities.source.content = "Open dockside market.";
    deps.vault.entities.source.lore = "Smugglers hide under pier 3.";
    deps.vault.entities.inbound.visibility = "hidden";
    deps.vault.entities.inbound.content = "Secretly leads the frost cult.";
    deps.vault.entities.outbound.visibility = "visible";
    deps.vault.entities.outbound.content = "Visible lighthouse.";

    const request = await builder.build(
      {
        generatorId: "one-shot",
        options: { emphasis: "Investigation / mystery" },
        useAI: true,
        instructions: "Build a mystery around Anchor.",
      },
      "source",
      () => policy,
    );

    expect(request.vaultContext?.sourceEntity?.visibility).toBe("visible");
    expect(
      request.vaultContext?.neighbors.find((n) => n.id === "inbound")
        ?.visibility,
    ).toBe("hidden");
    expect(
      request.vaultContext?.neighbors.find((n) => n.id === "outbound")
        ?.visibility,
    ).toBe("visible");

    const blocks = buildOneShotStageVaultBlocks(request);
    expect(blocks.core).toContain("Neighbour (location) (GM-only)");
    expect(blocks.core).toContain(
      "must NOT be revealed in briefing.premise, briefing.hook, or opening.readAloud",
    );
    expect(blocks.compact).toContain("Neighbour (location) (GM-only)");
    expect(blocks.compact).toContain(
      "Keep (GM-only) vault entries out of briefing.premise, briefing.hook, and opening.readAloud.",
    );
  });

  it("excludes hidden entities and strips loreExcerpt in guest/shared mode before buildOneShotStageVaultBlocks", async () => {
    const { buildOneShotStageVaultBlocks } =
      await import("generator-engine/one-shot-stage-context");
    const { builder, deps } = setup();
    deps.vault.entities.source.visibility = "visible";
    deps.vault.entities.source.content = "Open dockside market.";
    deps.vault.entities.source.lore = "OWNER_SECRET_LORE";
    deps.vault.entities.inbound.visibility = "hidden";
    deps.vault.entities.inbound.title = "Hidden Cultist";
    deps.vault.entities.inbound.content = "HIDDEN_CULTIST_PLOT";
    deps.vault.entities.outbound.visibility = "visible";
    deps.vault.entities.outbound.content = "Visible lighthouse.";
    deps.vault.entities.outbound.lore = "OUTBOUND_SECRET_LORE";
    (deps as Record<string, unknown>).sessionModeStore = {
      sharedMode: true,
      isGuestMode: false,
    };

    const request = await builder.build(
      {
        generatorId: "one-shot",
        options: {},
        useAI: false,
      },
      "source",
      () => policy,
    );

    expect(request.vaultContext?.sourceEntity?.loreExcerpt).toBe("");
    expect(
      request.vaultContext?.neighbors.some((n) => n.id === "inbound"),
    ).toBe(false);
    expect(
      request.vaultContext?.worldSample.some((w) => w.id === "inbound"),
    ).toBe(false);
    expect(request.vaultContext?.existingTitles).not.toContain(
      "Hidden Cultist",
    );

    const blocks = buildOneShotStageVaultBlocks(request);
    expect(blocks.core).not.toContain("Hidden Cultist");
    expect(blocks.core).not.toContain("OWNER_SECRET_LORE");
    expect(blocks.core).not.toContain("OUTBOUND_SECRET_LORE");
    expect(blocks.compact).not.toContain("Hidden Cultist");
  });

  it("aborts with AbortError if activeVaultId switches during resolveTemplate, findRelevantEntities, or resolveCultureNaming", async () => {
    const cases: Array<{
      label: string;
      mutate: (deps: ReturnType<typeof setup>["deps"]) => void;
    }> = [
      {
        label: "resolveTemplate",
        mutate: (deps) => {
          deps.entityTemplateService.resolveTemplate.mockImplementationOnce(
            async () => {
              deps.vault.activeVaultId = "vault-2";
              return "## Template";
            },
          );
        },
      },
      {
        label: "findRelevantEntities",
        mutate: (deps) => {
          deps.searchService.search.mockImplementationOnce(async () => {
            deps.vault.activeVaultId = "vault-2";
            return [{ id: "inbound" }];
          });
        },
      },
      {
        label: "resolveCultureNaming",
        mutate: (deps) => {
          deps.vault.entities.source.labels = ["Stormber culture"];
          Object.assign(deps.vault.entities, {
            naming: {
              ...entity("naming", "Stormber naming conventions"),
              type: "note",
            },
          });
          deps.vault.loadEntityContent.mockImplementationOnce(async () => {
            deps.vault.activeVaultId = "vault-2";
          });
        },
      },
    ];

    for (const testCase of cases) {
      const { builder, deps } = setup();
      testCase.mutate(deps);
      await expect(
        builder.build(
          {
            generatorId: "one-shot",
            options: {},
            useAI: true,
            instructions: "Anchor mystery",
          },
          "source",
          () => policy,
        ),
        testCase.label,
      ).rejects.toMatchObject({
        name: "AbortError",
        message: expect.stringContaining("Vault changed"),
      });
      expect(deps.generatorSessionManager.prepare).not.toHaveBeenCalled();
    }
  });

  it("treats P2P hosting (isHosting = true) as restricted even when sharedMode is false", async () => {
    const { builder, deps } = setup();
    deps.vault.entities.source.visibility = "visible";
    deps.vault.entities.source.lore = "HOST_OWNER_LORE";
    deps.vault.entities.inbound.visibility = "hidden";
    deps.vault.entities.inbound.title = "Hidden Host NPC";
    (deps as Record<string, unknown>).sessionModeStore = {
      sharedMode: false,
      isGuestMode: false,
    };
    (deps as Record<string, unknown>).p2pRuntimeState = {
      isHosting: true,
    };

    const request = await builder.build(
      { generatorId: "one-shot", options: {}, useAI: false },
      "source",
      () => policy,
    );

    expect(request.vaultContext?.sourceEntity?.loreExcerpt).toBe("");
    expect(
      request.vaultContext?.neighbors.some((n) => n.id === "inbound"),
    ).toBe(false);
    expect(request.vaultContext?.existingTitles).not.toContain(
      "Hidden Host NPC",
    );
    expect(request.vaultContext?.hiddenTitles).toBeUndefined();
  });

  it("checks the full vault entity visibility in withWelcomeFallback during restricted mode", async () => {
    for (const variant of [
      {
        label: "visibility hidden",
        welcome: { ...entity("welcome", "Welcome"), visibility: "hidden" },
        expectIncluded: false,
      },
      {
        label: "hidden label",
        welcome: { ...entity("welcome", "Welcome"), labels: ["hidden"] },
        expectIncluded: false,
      },
      {
        label: "missing from vault.entities",
        welcome: undefined,
        expectIncluded: false,
      },
      {
        label: "visible entity",
        welcome: { ...entity("welcome", "Welcome"), visibility: "visible" },
        expectIncluded: true,
      },
    ]) {
      const { builder, deps } = setup();
      (deps as Record<string, unknown>).sessionModeStore = {
        sharedMode: true,
        isGuestMode: false,
      };
      if (variant.welcome) {
        Object.assign(deps.vault.entities, { welcome: variant.welcome });
      }
      deps.worldService.getFrontPageEntity.mockResolvedValue({
        id: "welcome",
        chronicle: "Secret GM Welcome",
        content: "Secret GM Welcome",
      });

      const request = await builder.build(
        { generatorId: "rumour", options: {}, useAI: true },
        null,
        () => policy,
      );
      const excerpts = (request.vaultContext?.worldSample ?? [])
        .map((w) => w.contentExcerpt)
        .join("\n");
      if (variant.expectIncluded) {
        expect(excerpts, variant.label).toContain("Secret GM Welcome");
      } else {
        expect(excerpts, variant.label).not.toContain("Secret GM Welcome");
      }
    }

    // In owner GM mode (unrestricted), a hidden front-page entity is tagged hidden.
    const { builder, deps } = setup();
    Object.assign(deps.vault.entities, {
      welcome: { ...entity("welcome", "Welcome"), visibility: "hidden" },
    });
    deps.worldService.getFrontPageEntity.mockResolvedValue({
      id: "welcome",
      chronicle: "GM Front Page",
      content: "GM Front Page",
    });
    const gmRequest = await builder.build(
      { generatorId: "rumour", options: {}, useAI: true },
      null,
      () => policy,
    );
    expect(gmRequest.vaultContext?.worldSample[0]?.visibility).toBe("hidden");
  });

  it("tags hidden same-type notes outside the bounded sample as (GM-only) in buildOneShotStageVaultBlocks", async () => {
    const { buildOneShotStageVaultBlocks } =
      await import("generator-engine/one-shot-stage-context");
    const { builder, deps } = setup();
    deps.categories.list = [
      { id: "location", label: "Location" },
      { id: "note", label: "Note" },
    ];
    for (let i = 0; i < 7; i++) {
      Object.assign(deps.vault.entities, {
        [`pub-note-${i}`]: {
          ...entity(`pub-note-${i}`, `Public Note ${i}`),
          type: "note",
          content: `Public entry ${i}.`,
          visibility: "visible",
        },
      });
    }
    Object.assign(deps.vault.entities, {
      "secret-note": {
        ...entity("secret-note", "Hidden Conspiracy Ledger"),
        type: "note",
        content: "Hidden conspiracy details.",
        visibility: "hidden",
      },
    });

    const request = await builder.build(
      { generatorId: "one-shot", options: {}, useAI: true },
      null,
      () => policy,
    );
    expect(
      request.vaultContext?.worldSample.some((e) => e.id === "secret-note"),
    ).toBe(false);
    expect(request.vaultContext?.hiddenTitles).toContain(
      "Hidden Conspiracy Ledger",
    );

    const blocks = buildOneShotStageVaultBlocks(request);
    expect(blocks.core).toContain("Hidden Conspiracy Ledger (GM-only)");
    expect(blocks.core).toContain(
      "must NOT be revealed in briefing.premise, briefing.hook, or opening.readAloud",
    );
    expect(blocks.compact).toContain("Hidden Conspiracy Ledger (GM-only)");
  });

  it("preserves hidden visibility for cultureNaming and nameExamples from a hidden naming note outside bounded context and existingTitles", async () => {
    const { buildOneShotStageVaultBlocks } =
      await import("generator-engine/one-shot-stage-context");
    const { builder, deps } = setup();
    deps.categories.list = [
      { id: "location", label: "Location" },
      { id: "note", label: "Note" },
    ];
    for (let i = 0; i < 52; i++) {
      Object.assign(deps.vault.entities, {
        [`pub-note-${i}`]: {
          ...entity(`pub-note-${i}`, `Public Note ${i}`),
          type: "note",
          content: `Public lore ${i}.`,
          visibility: "visible",
        },
      });
    }
    Object.assign(deps.vault.entities, {
      "hidden-naming-note": {
        ...entity("hidden-naming-note", "Stormber naming conventions"),
        type: "note",
        visibility: "hidden",
        labels: ["Stormber culture"],
        content: "Stormber names follow Magyar patterns.",
      },
      "hidden-stormber-1": {
        ...entity("hidden-stormber-1", "Béla"),
        type: "note",
        visibility: "hidden",
        labels: ["Stormberi"],
      },
      "visible-stormber-2": {
        ...entity("visible-stormber-2", "Eszter"),
        type: "note",
        visibility: "visible",
        labels: ["Stormberi"],
      },
      "visible-stormber-3": {
        ...entity("visible-stormber-3", "Csilla"),
        type: "note",
        visibility: "visible",
        labels: ["Stormberi"],
      },
    });

    const request = await builder.build(
      {
        generatorId: "one-shot",
        options: {},
        useAI: true,
        instructions: "A Stormber winter investigation.",
      },
      null,
      () => policy,
    );

    const ctx = request.vaultContext!;
    expect(ctx.sourceEntity).toBeUndefined();
    expect(ctx.neighbors).toEqual([]);
    expect(ctx.worldSample.some((e) => e.id === "hidden-naming-note")).toBe(
      false,
    );
    expect(ctx.existingTitles).not.toContain("Stormber naming conventions");
    expect(ctx.existingTitles).not.toContain("Béla");
    expect(ctx.hiddenTitles).toBeUndefined();
    expect(ctx.cultureNaming?.guidance.join(" ")).toContain("Magyar");
    expect(ctx.cultureNamingVisibility).toBe("hidden");
    expect(ctx.nameExamplesVisibility).toBe("hidden");

    const blocks = buildOneShotStageVaultBlocks(request);
    expect(blocks.core).toContain("(GM-only) This vault records");
    expect(blocks.core).toContain("(GM-only) Existing names from this world");
    expect(blocks.core).toContain(
      "must NOT be revealed in briefing.premise, briefing.hook, or opening.readAloud",
    );
    expect(blocks.compact).toContain("(GM-only) This vault records");
    expect(blocks.compact).toContain(
      "(GM-only) Existing names from this world",
    );
    expect(blocks.compact).toContain(
      "Keep (GM-only) vault entries out of briefing.premise, briefing.hook, and opening.readAloud.",
    );
  });
});
