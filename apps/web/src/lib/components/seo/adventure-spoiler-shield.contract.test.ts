/** @vitest-environment jsdom */
/**
 * Cross-Route Spoiler Shield & Responsive Collapsible Module Contract Test (#6422):
 * renderAdventureOutput() -> getGeneratorDocumentLayout() ->
 * GeneratorOutputCard + GeneratorRail -> buildGeneratorMarkdown() ->
 * parseGeneratorShareMarkdown() -> /share/[shareId]/+page.svelte
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratorShare } from "schema";
import { renderAdventureOutput } from "generator-engine/adventure/adventure-local-renderer";
import {
  buildGeneratorMarkdown,
  parseGeneratorShareMarkdown,
} from "./generator-copy";
import { getGeneratorDocumentLayout } from "./generator-document-layout";
import { splitMarkdownForCopy } from "./markdown-sections";
import { ADVENTURE_SPOILER_COPY } from "./adventure-module-sections";
import { slugDrafts } from "./generator-page-drafts";
import GeneratorOutputCard from "./GeneratorOutputCard.svelte";
import GeneratorRail from "./layout/GeneratorRail.svelte";

const sharesById = vi.hoisted(() => new Map<string, GeneratorShare>());
const fetchMock = vi.hoisted(() => {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const match = /\/api\/generator-shares\/([^/?]+)$/.exec(url);
    if (match) {
      const shareId = decodeURIComponent(match[1]!);
      const found = sharesById.get(shareId);
      if (!found) {
        return new Response("Not found", { status: 404 });
      }
      return new Response(JSON.stringify(found), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ items: [], cursor: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
});

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("$app/environment", () => ({
  browser: true,
}));

vi.mock("#lib/services/sharing/generator-share-tracking.js", () => ({
  trackGeneratorShareClicked: vi.fn(),
  trackGeneratorShareGenerateClicked: vi.fn(),
  trackGeneratorShareLinkCopied: vi.fn(),
  trackGeneratorShareOpened: vi.fn(),
  trackGeneratorShareRemixClicked: vi.fn(),
  trackGeneratorShareCompleted: vi.fn(),
}));

import SharePage from "../../../routes/(marketing)/share/[shareId]/+page.svelte";

if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () =>
    ({
      cancel: () => {},
      finish: () => {},
      pause: () => {},
      play: () => {},
      reverse: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as Animation;
}

const CANARIES = {
  coldOpen: "PLAYER_CANARY_COLD_OPEN",
  objective: "PLAYER_CANARY_OBJECTIVE",
  hook: "PLAYER_CANARY_HOOK",
  gmNote: "GM_CANARY_NOTE_6422",
  hiddenTruth: "GM_CANARY_HIDDEN_TRUTH_6422",
  villainMotive: "GM_CANARY_VILLAIN_MOTIVE_6422",
  midpointTurn: "GM_CANARY_MIDPOINT_TURN_6422",
  location: "GM_CANARY_LOCATION_VAULT",
  npcSecret: "GM_CANARY_NPC_SECRET_6422",
  npcLeverage: "PLAYER_CANARY_NPC_LEVERAGE",
  threat: "GM_CANARY_THREAT_LEVIATHAN",
  clue: "GM_CANARY_CLUE_CIPHER",
  escalation: "GM_CANARY_ESCALATION_SLUICE",
  climax: "GM_CANARY_CLIMAX_STANDOFF",
  playUpdate: "GM_CANARY_PLAY_UPDATE_BRIBE",
  complication: "GM_CANARY_COMPLICATION_BULKHEAD",
  reward: "GM_CANARY_REWARD_CHARTER",
  outcome: "GM_CANARY_OUTCOME_DOCKS_SAVED",
} as const;

function buildContractAdventureOutput() {
  return renderAdventureOutput({
    title: "The Sunken Floodgate",
    summary: "A coastal lock fails as rival salvage crews converge.",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    coldOpen: `${CANARIES.coldOpen} Salt spray lashes Ash Pier as the warning bell tolls twice.`,
    initialSituation: `${CANARIES.gmNote} Harbourmaster Pell cut the signal chains before dawn.`,
    primaryObjective: `${CANARIES.objective} Reach Tide Vault and seal the floodgate before midnight.`,
    clockSpec: {
      mode: "time",
      unit: "hours",
      length: 8,
      fastestRouteCost: 4,
      spareBudget: 4,
      hasTravelTimes: true,
    },
    routeSummary: {
      hasTravelTimes: true,
      fastestRouteCost: 4,
      spareBudget: 4,
      entries: [
        {
          from: "Ash Pier",
          to: "Lantern Gate",
          twoWay: true,
          cost: 2,
          unit: "hours",
          status: "open",
        },
        {
          from: "Lantern Gate",
          to: "Tide Vault",
          twoWay: false,
          cost: 2,
          unit: "hours",
          status: "locked",
          gatedBy: "Brass Tide-Key",
        },
      ],
    },
    hiddenTruth: `${CANARIES.hiddenTruth} Pell forged the salvage charter.`,
    villainMotive: `${CANARIES.villainMotive} Hide his harbour guild debt.`,
    midpointTurn: `${CANARIES.midpointTurn} The outer sluice collapses at hour four.`,
    keyLocations: [
      {
        name: "Ash Pier",
        description: "Flooded timber wharf.",
        connectsTo: ["Lantern Gate"],
      },
      {
        name: CANARIES.location,
        description: "Drowned vault chamber.",
        connectsTo: ["Lantern Gate"],
        gatedBy: "Brass Tide-Key",
      },
    ],
    npcs: [
      {
        name: "Harbourmaster Pell",
        role: "Port commander",
        agenda: "Seal the lower docks",
        tactic: "Orders wardens to weld bulkheads",
        operatesAt: "Ash Pier",
        opposes: "Captain Marrow",
        secret: CANARIES.npcSecret,
        leverage: CANARIES.npcLeverage,
        dilemma: "Burn the pier or face audit.",
      },
    ],
    threats: [`**Tidal Surge**: ${CANARIES.threat}`],
    discoveries: [`**Brass Tide-Key**: ${CANARIES.clue}`],
    discoveryRows: [
      {
        title: "Brass Tide-Key",
        foundAt: ["Ash Pier"],
        opens: CANARIES.location,
      },
    ],
    escalationBeats: [
      {
        phase: "Act II Turn",
        trigger: "Hour four strikes",
        consequence: CANARIES.escalation,
      },
    ],
    climaxSetPieces: [
      {
        title: "Vault Standoff",
        location: CANARIES.location,
        situation: CANARIES.climax,
        dynamicElements: "Rising surge water",
        stakes: "Control of the harbour lock",
      },
    ],
    playUpdates: [
      {
        id: "pu-1",
        targetKind: "location",
        targetId: "loc-1",
        targetLabel: "Lantern Gate",
        summary: CANARIES.playUpdate,
        createdAt: "2026-12-26T12:00:00Z",
      },
    ],
    complications: [`**Welded Bulkheads**: ${CANARIES.complication}`],
    rewards: [`**Admiralty Charter**: ${CANARIES.reward}`],
    outcomes: [`**Harbour Saved**: ${CANARIES.outcome}`],
    hooks: [`**Sinking Berth**: ${CANARIES.hook}`],
  });
}

function stubViewport(mobile: boolean) {
  let isMobile = mobile;
  const listeners = new Set<() => void>();
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation(() => ({
      get matches() {
        return isMobile;
      },
      addEventListener: (_event: string, fn: () => void) => {
        listeners.add(fn);
      },
      removeEventListener: (_event: string, fn: () => void) => {
        listeners.delete(fn);
      },
    })),
  );
  return {
    setMobile(next: boolean) {
      isMobile = next;
      for (const fn of listeners) fn();
    },
  };
}

describe("Adventure Spoiler Shield & Collapsible Layout Cross-Route Contract (#6422)", () => {
  beforeEach(() => {
    sharesById.clear();
    fetchMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.head.innerHTML = "";
  });

  it("flows from renderAdventureOutput() -> generator card + rail -> share markdown -> /share/[shareId] pre-reveal & post-reveal", async () => {
    stubViewport(true);
    const output = buildContractAdventureOutput();
    const layout = getGeneratorDocumentLayout(output);
    const onCopyMarkdown = vi.fn();
    const onCopySection = vi.fn();

    // 1. Generator Card + Right Rail on mobile (< 1024px)
    const cardView = render(GeneratorOutputCard, {
      props: {
        generatedData: output,
        aiFallbackDismissed: false,
        isBusy: false,
        isExampleDraft: false,
        generatorType: "adventure-generator",
        generatedSingular: "Adventure",
        variant: "default",
        worldTheme: "Classic Fantasy",
        documentContent: layout.content,
        documentSections: splitMarkdownForCopy(layout.content),
        copied: false,
        copiedSectionId: null,
        contextTrimmed: false,
        onDismissAiFallback: vi.fn(),
        onSaveToCodex: vi.fn(),
        onCopyMarkdown,
        onCopySection,
        onContainerClick: vi.fn(),
        onContainerKeydown: vi.fn(),
        onSelectHubEntity: vi.fn(),
        onSaveHubToCodex: vi.fn(),
      },
    });

    const railView = render(GeneratorRail, {
      props: {
        generatedData: output,
        lore: layout.lore,
        variant: "default",
        generatorType: "adventure-generator",
        provenance: undefined,
        onSelectEntity: vi.fn(),
      },
    });

    await waitFor(() => {
      expect(screen.getByTestId("adventure-structured-document")).toBeTruthy();
      expect(screen.getByTestId("adventure-rail-sections")).toBeTruthy();
    });

    // GM Briefing starts open & NPC Secret is visible
    expect(cardView.container.textContent).toContain(CANARIES.hiddenTruth);
    expect(cardView.container.textContent).toContain(CANARIES.npcSecret);

    // Collapsible sections start collapsed on mobile (< 1024px)
    const threatsCard = screen.getByTestId("adventure-collapsible-threats");
    expect(
      within(threatsCard)
        .getByRole("button", { name: /^Threats & Antagonists/i })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    const railComp = screen.getByTestId(
      "adventure-collapsible-rail-complications",
    );
    expect(
      within(railComp)
        .getByRole("button", { name: /Complications & Escalating Pressures/i })
        .getAttribute("aria-expanded"),
    ).toBe("false");

    // Toggle GM Spoilers -> hides GM Briefing + NPC Secret while keeping Leverage + Clues + Climax
    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.toggleHide }),
    );
    expect(cardView.container.textContent).not.toContain(CANARIES.hiddenTruth);
    expect(cardView.container.textContent).not.toContain(CANARIES.npcSecret);
    expect(cardView.container.textContent).toContain(CANARIES.npcLeverage);

    // Copy All & Copy MD stay unredacted
    await fireEvent.click(screen.getByRole("button", { name: /^Copy$/ }));
    expect(onCopyMarkdown).toHaveBeenCalledTimes(1);
    await fireEvent.click(
      screen.getByRole("button", {
        name: /Copy Important NPCs & Factions as Markdown/i,
      }),
    );
    expect(onCopySection).toHaveBeenCalledWith(
      "important-npcs",
      expect.stringContaining(CANARIES.npcSecret),
    );

    cardView.unmount();
    railView.unmount();

    // 2. Build Share Markdown -> parse -> /share/[shareId]/+page.svelte
    const shareMarkdown = buildGeneratorMarkdown({
      title: output.title,
      summary: output.summary,
      labels: output.labels,
      content: layout.content,
      lore: layout.lore,
    });
    const parsedShare = parseGeneratorShareMarkdown(shareMarkdown);
    expect(parsedShare.content).toContain("## GM Briefing");
    expect(parsedShare.content).toContain("### Possible Outcomes");

    const shareId = "adventure-sunken-floodgate-6422";
    sharesById.set(shareId, {
      shareId,
      generatorId: "adventure-generator",
      title: output.title,
      createdAt: "2026-12-26T12:00:00Z",
      content: shareMarkdown,
      metadata: {
        description: output.summary ?? "",
        theme: "fantasy",
        labels: output.labels,
        generatorPath: "/generators/adventure-generator",
      },
    });

    const shareView = render(SharePage, { props: { data: { shareId } } });

    const gate = await screen.findByTestId("share-spoiler-gate");
    expect(gate.textContent).toContain(ADVENTURE_SPOILER_COPY.shareNote);

    // Pre-reveal shows only title, summary, Cold Open, Objective + Clock, Adventure Hooks
    expect(shareView.container.textContent).toContain(CANARIES.coldOpen);
    expect(shareView.container.textContent).toContain(CANARIES.objective);
    expect(shareView.container.textContent).toContain(CANARIES.hook);
    expect(shareView.container.textContent).toContain("8 hours");

    // Pre-reveal DOM contains ZERO GM material or Routes
    for (const forbidden of [
      "Lantern Gate",
      CANARIES.gmNote,
      CANARIES.hiddenTruth,
      CANARIES.villainMotive,
      CANARIES.midpointTurn,
      CANARIES.location,
      CANARIES.npcSecret,
      CANARIES.npcLeverage,
      CANARIES.threat,
      CANARIES.clue,
      CANARIES.escalation,
      CANARIES.climax,
      CANARIES.playUpdate,
      CANARIES.complication,
      CANARIES.reward,
      CANARIES.outcome,
    ]) {
      expect(shareView.container.textContent).not.toContain(forbidden);
    }

    // Reveal GM material -> full structured module mounts with responsive accordions
    await fireEvent.click(
      screen.getByRole("button", { name: ADVENTURE_SPOILER_COPY.shareReveal }),
    );

    const revealed = await screen.findByTestId("share-adventure-revealed");
    expect(revealed.textContent).toContain(CANARIES.hiddenTruth);
    expect(revealed.textContent).toContain(CANARIES.npcSecret);
    expect(revealed.textContent).toContain("Lantern Gate");

    // Collapsible sections in revealed share start collapsed on mobile (< 1024px)
    const outcomes = within(revealed).getByTestId(
      "adventure-collapsible-outcomes",
    );
    const outcomesBtn = within(outcomes).getByRole("button", {
      name: /Possible Outcomes/i,
    });
    expect(outcomesBtn.getAttribute("aria-expanded")).toBe("false");
    expect(outcomes.textContent).not.toContain(CANARIES.outcome);

    await fireEvent.click(outcomesBtn);
    expect(outcomesBtn.getAttribute("aria-expanded")).toBe("true");
    expect(outcomes.textContent).toContain(CANARIES.outcome);
  });

  it("keeps legacy ADVENTURE_DRAFT and one-shot-adventure-generator shares ungated", async () => {
    const legacyDraft = slugDrafts["adventure-generator"]!;
    const legacyLayout = getGeneratorDocumentLayout(legacyDraft);
    const legacyShareId = "adventure-legacy-draft-6422";
    sharesById.set(legacyShareId, {
      shareId: legacyShareId,
      generatorId: "adventure-generator",
      title: legacyDraft.title,
      createdAt: "2026-12-20T12:00:00Z",
      content: buildGeneratorMarkdown({
        title: legacyDraft.title,
        summary: legacyDraft.summary,
        labels: legacyDraft.labels,
        content: legacyLayout.content,
        lore: legacyLayout.lore,
      }),
      metadata: {
        description: legacyDraft.summary ?? "",
        theme: "fantasy",
        labels: legacyDraft.labels,
        generatorPath: "/generators/adventure-generator",
      },
    });

    const oneShotShareId = "one-shot-contract-6422";
    sharesById.set(oneShotShareId, {
      shareId: oneShotShareId,
      generatorId: "one-shot-adventure-generator",
      title: "One-Shot Contract",
      createdAt: "2026-12-20T12:00:00Z",
      content: [
        "# One-Shot Contract",
        "*Three-hour session.*",
        "Labels: one-shot, adventure, one-shot-generator",
        "",
        "## The Premise",
        "Recover the ledger.",
        "",
        "## GM Briefing",
        "ONE_SHOT_GM_VISIBLE",
      ].join("\n"),
      metadata: {
        description: "Three-hour session.",
        theme: "fantasy",
        labels: ["one-shot", "adventure", "one-shot-generator"],
        generatorPath: "/generators/one-shot-adventure-generator",
      },
    });

    const view = render(SharePage, {
      props: { data: { shareId: legacyShareId } },
    });
    await screen.findByRole("heading", { name: legacyDraft.title });
    expect(screen.queryByTestId("share-spoiler-gate")).toBeNull();
    expect(view.container.textContent).toContain(
      "Harbourmaster Vael hired Captain Marrow",
    );

    await view.rerender({ data: { shareId: oneShotShareId } });
    await screen.findByRole("heading", { name: "One-Shot Contract" });
    expect(screen.queryByTestId("share-spoiler-gate")).toBeNull();
    expect(view.container.textContent).toContain("ONE_SHOT_GM_VISIBLE");
  });
});
