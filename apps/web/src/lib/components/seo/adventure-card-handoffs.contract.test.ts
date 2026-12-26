/** @vitest-environment jsdom */
/**
 * Cross-Generator & Cross-Route Adventure Card Handoff Contract Test (#6423):
 * renderAdventureOutput() -> getGeneratorDocumentLayout() -> GeneratorOutputCard
 * -> buildAdventureHandoffPath() -> initializeHandoffState() + defaults +
 * syncGeneratorTheme() + consumeAdventureCardHandoffParams() +
 * createGeneratorHandlers() -> /share/[shareId] ShareAdventureModule <a href>.
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAdventureOutput } from "generator-engine/adventure/adventure-local-renderer";

const gotoMock = vi.hoisted(() => vi.fn());

vi.mock("$app/env", () => ({ browser: true }));
vi.mock("$app/environment", () => ({ browser: true }));
vi.mock("$app/navigation", () => ({
  goto: gotoMock,
  afterNavigate: vi.fn(),
}));
vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => `/${p.replace(/^\/+/, "")}`,
}));
vi.mock("$app/state", () => ({
  page: { url: new URL("https://example.com/generators/adventure-generator") },
}));

import {
  buildGeneratorMarkdown,
  parseGeneratorShareMarkdown,
} from "./generator-copy";
import { getGeneratorDocumentLayout } from "./generator-document-layout";
import { splitMarkdownForCopy } from "./markdown-sections";
import { ADVENTURE_SPOILER_COPY } from "./adventure-module-sections";
import {
  buildAdventureHandoffPath,
  parseAdventureHandoffParams,
  type AdventureCardHandoffPayload,
} from "./adventure-card-handoffs";
import {
  consumeAdventureCardHandoffParams,
  initializeHandoffState,
} from "./generator-page-handoffs";
import { createCharacterDefaults } from "./generator-page-character-defaults";
import { createAdventureDefaults } from "./generator-page-adventure-defaults";
import { createSettingDefaults } from "./generator-page-setting-defaults";
import { createGeneratorHandlers } from "./generator-page-generation";
import { syncGeneratorTheme } from "./generator-theme-sync";
import { themeToQuestGenre } from "#lib/services/seo/generator-config.js";
import GeneratorOutputCard from "./GeneratorOutputCard.svelte";
import ShareAdventureModule from "../../../routes/(marketing)/share/[shareId]/ShareAdventureModule.svelte";

const CANARIES = {
  coldOpen: "PLAYER_COLD_OPEN_6423",
  objective: "PLAYER_OBJECTIVE_6423",
  gmNote: "FORBIDDEN_GM_NOTE_6423",
  hiddenTruth: "FORBIDDEN_HIDDEN_TRUTH_6423",
  villainMotive: "FORBIDDEN_VILLAIN_MOTIVE_6423",
  midpointTurn: "FORBIDDEN_MIDPOINT_TURN_6423",
  npcSecret: "GM_NPC_SECRET_6423",
  npcLeverage: "PLAYER_NPC_LEVERAGE_6423",
  locationHazard: "PLAYER_HAZARD_LASER_GRID_6423",
} as const;

const FORBIDDEN_PLOT_CANARIES = [
  CANARIES.gmNote,
  CANARIES.hiddenTruth,
  CANARIES.villainMotive,
  CANARIES.midpointTurn,
] as const;

function buildContractAdventure() {
  const npcs = [
    {
      id: "npc-1",
      name: "Harbourmaster Pell",
      act: 1 as const,
      tier: "major" as const,
      detailState: "detailed" as const,
      role: "Orbital Dock Commander",
      agenda: "Keep the quarantine lock sealed",
      tactic: "Deploys automated customs drones",
      operatesAt: "Ash Pier",
      opposes: "Captain Marrow",
      secret: CANARIES.npcSecret,
      leverage: CANARIES.npcLeverage,
      dilemma: "Vent the bay or expose the ledger.",
    },
  ];
  const locations = [
    {
      id: "loc-1",
      name: "Ash Pier",
      act: 1 as const,
      tier: "major" as const,
      detailState: "detailed" as const,
      description: "Depressurised orbital docking wharf.",
      hazard: CANARIES.locationHazard,
      gatedBy: "Dockmaster Cipher",
      connectsTo: ["Lantern Gate", "Tide Vault"],
      leverage: "Tug crew demands hazard pay.",
      dilemma: "Cut mooring clamps or lose the cutter.",
    },
  ];

  return renderAdventureOutput({
    title: "Station Floodgate",
    summary: "An orbital lock fails while salvage crews race the countdown.",
    genre: "Sci-Fi / Space Opera",
    archetype: "Investigation & Mystery",
    coldOpen: CANARIES.coldOpen,
    initialSituation: CANARIES.gmNote,
    primaryObjective: CANARIES.objective,
    hiddenTruth: CANARIES.hiddenTruth,
    villainMotive: CANARIES.villainMotive,
    midpointTurn: CANARIES.midpointTurn,
    keyLocations: locations,
    npcs,
    threats: ["**Hull Breach**: Vacuum creeps inward."],
    discoveries: ["**Dockmaster Cipher**: Found at Ash Pier."],
    complications: ["**Locked Bulkhead**: Cuts off Bay 4."],
    rewards: ["**Salvage Charter**: Full orbital berth rights."],
    outcomes: ["**Lock Restored**: Station survives."],
    hooks: ["**Sinking Berth**: Your shuttle is clamped inside Bay 2."],
    adventureScenario: {
      version: 1,
      prepMode: "full",
      themeId: "scifi",
      genre: "Sci-Fi / Space Opera",
      archetype: "Investigation & Mystery",
      scale: "Short Arc (2-3 Sessions)",
      tone: "Paranoid & Isolated",
      title: "Station Floodgate",
      summary: "An orbital lock fails while salvage crews race the countdown.",
      lockedTruth: {
        coldOpen: CANARIES.coldOpen,
        initialSituation: CANARIES.gmNote,
        primaryObjective: CANARIES.objective,
        hiddenTruth: CANARIES.hiddenTruth,
        villainMotive: CANARIES.villainMotive,
        midpointTurn: CANARIES.midpointTurn,
        assets: [],
      },
      locations,
      npcs,
      threats: [],
      discoveries: [],
      escalationBeats: [],
      climaxSetPieces: [],
      complications: [],
      rewards: [],
      outcomes: [],
      hooks: [],
      graph: {
        version: 1,
        nodes: [],
        edges: [],
      },
    } as NonNullable<
      Parameters<typeof renderAdventureOutput>[0]["adventureScenario"]
    >,
  });
}

function seedTargetFormsAndInvoke(
  slug: "npc" | "encounter" | "dungeon-generator",
  path: string,
) {
  window.history.replaceState({}, "", `/${path}`);
  const handoff = initializeHandoffState(slug);
  const fullHandoff = { ...handoff, autoGeneratedForFactionContext: undefined };
  const forms = {
    ...createCharacterDefaults(slug, fullHandoff),
    ...createSettingDefaults(null),
    ...createAdventureDefaults(fullHandoff),
  };
  let activeTheme = handoff.handoffTheme || "Classic Fantasy";
  syncGeneratorTheme({
    slug,
    activeTheme,
    setActiveTheme: (t) => (activeTheme = t),
    ...forms,
    themeToQuestGenre,
    mapSocialHubGenre: () => "Classic Fantasy",
    mapWorldGenre: () => "Hard Sci-Fi",
    mapStarSystemGenre: () => "Space Opera",
    mapAlienRaceGenre: () => "Sci-Fi",
  });

  const generateNPC = vi.fn(async (opts: Record<string, unknown>) => ({
    type: "note" as const,
    title: "Generated NPC",
    content: JSON.stringify(opts),
    labels: [],
    status: "active" as const,
  }));
  const generateEncounter = vi.fn(async (opts: Record<string, unknown>) => ({
    type: "note" as const,
    title: "Generated Encounter",
    content: JSON.stringify(opts),
    labels: [],
    status: "active" as const,
  }));
  const generateDungeon = vi.fn(async (opts: Record<string, unknown>) => ({
    type: "note" as const,
    title: "Generated Dungeon",
    content: JSON.stringify(opts),
    labels: [],
    status: "active" as const,
  }));

  const handlers = createGeneratorHandlers({
    ...forms,
    getActiveTheme: () => activeTheme,
    getPlotTwistPremise: () => "",
    getHandoffQuestPremise: () => "",
    getSessionEntities: () => [],
    engine: {
      generateNPC,
      generateEncounter,
      generateDungeon,
    } as never,
  });

  const cleaned = consumeAdventureCardHandoffParams(
    slug,
    new URL(window.location.href),
  );

  return {
    handoff,
    forms,
    activeTheme,
    cleaned,
    handlers,
    spies: { generateNPC, generateEncounter, generateDungeon },
  };
}

describe("Adventure Card Handoffs Cross-Generator & Cross-Route Contract (#6423)", () => {
  beforeEach(() => {
    gotoMock.mockReset();
    window.history.replaceState({}, "", "/generators/adventure-generator");
  });

  afterEach(() => {
    cleanup();
  });

  it("flows from live GeneratorOutputCard -> NPC/Encounter/Dungeon seeding + cleanup -> revealed ShareAdventureModule with strict canary isolation", async () => {
    const output = buildContractAdventure();
    const layout = getGeneratorDocumentLayout(output);
    const emittedPayloads: AdventureCardHandoffPayload[] = [];

    const cardView = render(GeneratorOutputCard, {
      props: {
        generatedData: output,
        aiFallbackDismissed: false,
        isBusy: false,
        isExampleDraft: false,
        generatorType: "adventure-generator",
        generatedSingular: "Adventure",
        variant: "default",
        worldTheme: "Sci-Fi / Space Opera",
        documentContent: layout.content,
        documentSections: splitMarkdownForCopy(layout.content),
        copied: false,
        copiedSectionId: null,
        contextTrimmed: false,
        onDismissAiFallback: vi.fn(),
        onSaveToCodex: vi.fn(),
        onCopyMarkdown: vi.fn(),
        onCopySection: vi.fn(),
        onContainerClick: vi.fn(),
        onContainerKeydown: vi.fn(),
        onSelectHubEntity: vi.fn(),
        onSaveHubToCodex: vi.fn(),
        onAdventureCardHandoff: (payload: AdventureCardHandoffPayload) => {
          emittedPayloads.push(payload);
        },
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId("adventure-structured-document")).toBeTruthy();
      expect(
        screen.getByRole("button", {
          name: "Flesh out Harbourmaster Pell in NPC Generator",
        }),
      ).toBeTruthy();
    });

    // 1. Live NPC handoff with spoilers visible -> NPC secret passes, plot twists never pass
    await fireEvent.click(
      screen.getByRole("button", {
        name: "Flesh out Harbourmaster Pell in NPC Generator",
      }),
    );
    const visibleNpcPath = buildAdventureHandoffPath(emittedPayloads.at(-1)!);
    for (const forbidden of FORBIDDEN_PLOT_CANARIES) {
      expect(visibleNpcPath).not.toContain(forbidden);
    }

    const visibleNpcSeed = seedTargetFormsAndInvoke("npc", visibleNpcPath);
    await visibleNpcSeed.handlers.npc(false);
    expect(visibleNpcSeed.cleaned).toBe(true);
    expect(visibleNpcSeed.forms.npc.theme).toBe("Sci-Fi / Space Opera");
    expect(visibleNpcSeed.spies.generateNPC).toHaveBeenCalledWith(
      expect.objectContaining({
        theme: "Sci-Fi / Space Opera",
        campaignContext: expect.stringContaining(CANARIES.npcSecret),
      }),
    );
    for (const forbidden of FORBIDDEN_PLOT_CANARIES) {
      expect(visibleNpcSeed.forms.npc.campaignContext).not.toContain(forbidden);
    }

    // 2. Toggle Hide GM Spoilers -> NPC secret is stripped from handoff payload & target form
    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.toggleHide }),
    );
    await fireEvent.click(
      screen.getByRole("button", {
        name: "Flesh out Harbourmaster Pell in NPC Generator",
      }),
    );
    const shieldedNpcPath = buildAdventureHandoffPath(emittedPayloads.at(-1)!);
    expect(shieldedNpcPath).not.toContain(CANARIES.npcSecret);

    const shieldedNpcSeed = seedTargetFormsAndInvoke("npc", shieldedNpcPath);
    await shieldedNpcSeed.handlers.npc(false);
    expect(shieldedNpcSeed.forms.npc.campaignContext).toContain(
      CANARIES.npcLeverage,
    );
    expect(shieldedNpcSeed.forms.npc.campaignContext).not.toContain(
      CANARIES.npcSecret,
    );

    // 3. Location -> Encounter & Dungeon handoffs seed theme, mapped tone, and location context
    await fireEvent.click(
      screen.getByRole("button", {
        name: "Build Encounter at Ash Pier in Encounter Generator",
      }),
    );
    const encounterPath = buildAdventureHandoffPath(emittedPayloads.at(-1)!);
    const encounterSeed = seedTargetFormsAndInvoke("encounter", encounterPath);
    await encounterSeed.handlers.encounter(false);
    expect(encounterSeed.cleaned).toBe(true);
    expect(encounterSeed.forms.encounter.genre).toBe("Sci-Fi / Space Opera");
    expect(encounterSeed.forms.encounter.tone).toBe("Mysterious");
    expect(encounterSeed.forms.encounter.context).toContain(
      CANARIES.locationHazard,
    );
    for (const forbidden of [...FORBIDDEN_PLOT_CANARIES, CANARIES.npcSecret]) {
      expect(encounterSeed.forms.encounter.context).not.toContain(forbidden);
    }
    expect(encounterSeed.spies.generateEncounter).toHaveBeenCalledWith(
      expect.objectContaining({
        genre: "Sci-Fi / Space Opera",
        tone: "Mysterious",
        context: expect.stringContaining("Ash Pier"),
      }),
    );

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Build Dungeon for Ash Pier in Dungeon Generator",
      }),
    );
    const dungeonPath = buildAdventureHandoffPath(emittedPayloads.at(-1)!);
    const dungeonSeed = seedTargetFormsAndInvoke(
      "dungeon-generator",
      dungeonPath,
    );
    await dungeonSeed.handlers["dungeon-generator"](false);
    expect(dungeonSeed.cleaned).toBe(true);
    expect(dungeonSeed.forms.dungeon.genre).toBe("Sci-Fi / Space Opera");
    expect(dungeonSeed.forms.dungeon.campaignContext).toContain(
      CANARIES.locationHazard,
    );
    for (const forbidden of [...FORBIDDEN_PLOT_CANARIES, CANARIES.npcSecret]) {
      expect(dungeonSeed.forms.dungeon.campaignContext).not.toContain(
        forbidden,
      );
    }
    expect(dungeonSeed.spies.generateDungeon).toHaveBeenCalledWith(
      expect.objectContaining({
        genre: "Sci-Fi / Space Opera",
        campaignContext: expect.stringContaining("Ash Pier"),
      }),
    );

    cardView.unmount();

    // 4. Shared /share/[shareId] path: pre-reveal zero links -> post-reveal live spoiler-safe <a href>
    const shareMarkdown = buildGeneratorMarkdown({
      title: output.title,
      summary: output.summary,
      labels: output.labels,
      content: layout.content,
      lore: layout.lore,
    });
    const parsedShare = parseGeneratorShareMarkdown(shareMarkdown);

    render(ShareAdventureModule, {
      props: {
        shareId: "adventure-station-floodgate-6423",
        title: output.title,
        theme: "scifi",
        summary: parsedShare.summary,
        content: parsedShare.content,
      },
    });

    expect(
      screen.queryByRole("link", { name: /Flesh out .* in NPC Generator/i }),
    ).toBeNull();

    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.shareReveal }),
    );

    const shareNpcLink = screen.getByRole("link", {
      name: "Flesh out Harbourmaster Pell in NPC Generator",
    });
    const revealedHref = shareNpcLink.getAttribute("href")!;
    const revealedUrl = new URL(`https://example.com${revealedHref}`);
    const parsedRevealed = parseAdventureHandoffParams(
      "npc",
      revealedUrl.searchParams,
    );
    expect(parsedRevealed.handoffTheme).toBe("Sci-Fi / Space Opera");
    expect(parsedRevealed.npcContext).toContain(CANARIES.npcSecret);
    for (const forbidden of FORBIDDEN_PLOT_CANARIES) {
      expect(revealedHref).not.toContain(forbidden);
    }

    // The page's one control takes the secret, and the link carrying it, away again
    expect(
      screen.queryByRole("button", { name: ADVENTURE_SPOILER_COPY.toggleHide }),
    ).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.shareHide }),
    );
    expect(document.body.innerHTML).not.toContain(CANARIES.npcSecret);
    expect(
      screen.queryByRole("link", { name: /Flesh out .* in NPC Generator/i }),
    ).toBeNull();
  });
});
