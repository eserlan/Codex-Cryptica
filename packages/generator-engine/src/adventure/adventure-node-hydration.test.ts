import { describe, expect, it, vi } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import type { AdventureEdge, AdventureNode } from "./adventure-graph-types";
import {
  AdventureHorizonGuardError,
  buildAdventureNodeHydrationPrompt,
  collectNodeHydrationContext,
  hydrateAdventureNodeDraft,
  inferAdventureHydrationKind,
  isAdventureNodeHydratable,
  parseAdventureNodeHydrationResponse,
  planAdventureNodeHydrationLocal,
  splitTomeToPlayerHandout,
  stripForbiddenNpcTableCardSecrets,
} from "./index";

const CANARY_SECRET = "CANARY-SECRET-FORGED-CHARTER-991";
const CANARY_LEVERAGE = "CANARY-LEVERAGE-STOLEN-SIGNET-882";
const CANARY_TACTIC = "CANARY-TACTIC-FLOOD-THE-SLUICE-773";
const CANARY_DILEMMA = "CANARY-DILEMMA-SPARE-THE-WITNESS-664";
const CANARY_HAZARD = "CANARY-HAZARD-COLLAPSING-PIER-555";
const CANARY_GATED = "CANARY-GATED-TIDE-CIPHER-446";
const CANARY_TRUTH = "CANARY-HIDDEN-TRUTH-HARBOURMASTER-IS-TRAITOR-337";
const CANARY_MIDPOINT = "CANARY-MIDPOINT-SIREN-FLOODS-LOWER-WARD-228";

const POS = { x: 0, y: 0 };

function mkNode(
  id: string,
  type: AdventureNode["type"],
  data: Partial<AdventureNode["data"]> & { title: string },
): AdventureNode {
  return {
    id,
    type,
    position: POS,
    data: { ...data, type, detailState: "detailed", act: 1 },
  };
}

const GM_CANARIES = {
  secret: CANARY_SECRET,
  leverage: CANARY_LEVERAGE,
  dilemma: CANARY_DILEMMA,
};

function makeDetailedNodes(): AdventureNode[] {
  return [
    mkNode("node-loc-0", "location", {
      title: "Drowned Lantern Pier",
      description:
        "A timber wharf ringed by green storm-lanterns and slick pilings.",
      hazard: CANARY_HAZARD,
      leverage: CANARY_LEVERAGE,
      dilemma: CANARY_DILEMMA,
      gatedBy: CANARY_GATED,
      canLaunchDungeon: true,
    }),
    mkNode("node-npc-0", "npc", {
      title: "Warden Maren Vale",
      role: "Harbour Inspector",
      description: "Wears an oilskin coat and carries a brass barometer.",
      agenda: "Keep the northern lock sealed until dawn.",
      tactic: CANARY_TACTIC,
      ...GM_CANARIES,
    }),
    mkNode("node-npc-1", "npc", {
      title: "The Salt-Veil Syndicate",
      role: "Smuggling Guild",
      description: "A dockside syndicate operating masked barges through fog.",
      ...GM_CANARIES,
    }),
    mkNode("node-clue-0", "clue", {
      title: "Salt-Stained Customs Ledger",
      description:
        "A soaked ledger listing unrecorded midnight barge manifests.",
      secret: CANARY_SECRET,
    }),
    mkNode("node-clue-1", "clue", {
      title: "Corroded Brass Signet Key",
      description: "A heavy three-warded key stamped with a sea-urchin crest.",
    }),
    mkNode("node-threat-0", "threat", {
      title: "Lord Cassian Thorne",
      role: "Port Magistrate",
      description:
        "Commands the customs cutters from an ivory-trimmed gallery.",
      secret: CANARY_SECRET,
      tactic: CANARY_TACTIC,
    }),
    mkNode("node-threat-1", "threat", {
      title: "Silt-Bound Mire Drake",
      description: "An armoured amphibious beast lurking beneath the pilings.",
      secret: CANARY_SECRET,
    }),
  ];
}

function makeEdges(): AdventureEdge[] {
  return [
    {
      id: "e1",
      source: "node-loc-0",
      target: "node-clue-0",
      type: "holds_clue",
    },
    { id: "e2", source: "node-loc-0", target: "node-npc-0", type: "leads_to" },
    { id: "e3", source: "node-npc-0", target: "node-npc-1", type: "opposes" },
    {
      id: "e4",
      source: "node-threat-0",
      target: "node-loc-0",
      type: "threatens",
    },
    { id: "e5", source: "node-clue-0", target: "node-loc-0", type: "requires" },
  ];
}

function localDraftFor(
  node: AdventureNode,
  nodes: AdventureNode[],
  edges: AdventureEdge[] = [],
  opts?: {
    genre?: string;
    themeId?: string;
    hiddenTruth?: string;
    artworkAssets?: typeof seedArtwork;
  },
) {
  return planAdventureNodeHydrationLocal(
    collectNodeHydrationContext({
      node,
      nodes,
      edges,
      genre: opts?.genre ?? "Gothic Horror",
      themeId: opts?.themeId,
      hiddenTruth: opts?.hiddenTruth ?? CANARY_TRUTH,
    }),
    opts?.artworkAssets ? { artworkAssets: opts.artworkAssets } : undefined,
  );
}

describe("adventure-node-hydration", () => {
  it("classifies specialist kinds accurately and honours overrides", () => {
    const nodes = makeDetailedNodes();
    expect(inferAdventureHydrationKind(nodes[0]!)).toBe("location");
    expect(inferAdventureHydrationKind(nodes[1]!)).toBe("character");
    expect(inferAdventureHydrationKind(nodes[2]!)).toBe("faction");
    expect(inferAdventureHydrationKind(nodes[3]!)).toBe("note");
    expect(inferAdventureHydrationKind(nodes[4]!)).toBe("item");
    expect(inferAdventureHydrationKind(nodes[5]!)).toBe("villain");
    expect(inferAdventureHydrationKind(nodes[6]!)).toBe("creature");

    expect(inferAdventureHydrationKind(nodes[1]!, "faction")).toBe("faction");
    expect(inferAdventureHydrationKind(nodes[3]!, "item")).toBe("item");
  });

  it("splits player-safe content from GM lore across every specialist kind offline", () => {
    const nodes = makeDetailedNodes();
    const edges = makeEdges();
    const forbiddenInContent = [
      CANARY_SECRET,
      CANARY_LEVERAGE,
      CANARY_TACTIC,
      CANARY_DILEMMA,
      CANARY_HAZARD,
      CANARY_GATED,
      CANARY_TRUTH,
      CANARY_MIDPOINT,
      "Knowledge & Secrets",
      "Why they are dangerous",
      "Adventure Hooks",
      "author's central interpretation",
      "deliberate deception",
    ];

    for (const node of nodes) {
      const ctx = collectNodeHydrationContext({
        node,
        nodes,
        edges,
        genre: "Gothic Horror",
        themeId: "horror",
        hiddenTruth: CANARY_TRUTH,
        midpointTurn: CANARY_MIDPOINT,
      });
      const draft = planAdventureNodeHydrationLocal(ctx, {
        artworkAssets: seedArtwork,
      });

      expect(draft.aiFallback).toBe(true);
      expect(draft.content.length).toBeGreaterThan(20);
      expect(draft.lore).toContain(CANARY_TRUTH);
      expect(draft.silhouette).toBeTruthy();

      for (const forbidden of forbiddenInContent) {
        expect(draft.content).not.toContain(forbidden);
      }
    }

    const npcDraft = localDraftFor(nodes[1]!, nodes, edges);
    expect(npcDraft.entityType).toBe("character");
    expect(npcDraft.visibility).toBe("visible");
    expect(npcDraft.lore).toContain("Knowledge & Secrets");
    expect(npcDraft.lore).toContain(CANARY_SECRET);

    const factionDraft = localDraftFor(nodes[2]!, nodes, edges);
    expect(factionDraft.entityType).toBe("faction");
    expect(factionDraft.lore).toContain("Why they are dangerous");

    const clueDraft = localDraftFor(nodes[3]!, nodes, edges);
    expect(clueDraft.entityType).toBe("note");
    expect(clueDraft.kind).toBe("clue-handout");
    expect(clueDraft.visibility).toBe("hidden");

    const locationDraft = localDraftFor(nodes[0]!, nodes, edges);
    expect(locationDraft.entityType).toBe("location");
    expect(locationDraft.kind).toBe("dungeon");
    expect(locationDraft.lore).toContain(CANARY_HAZARD);
  });

  it("handles legacy situation and outcome nodes without invalid categories or secret leaks", () => {
    const situationNode = mkNode("node-sit", "situation", {
      title: "Flooded Quay Cold Open",
      summary: "Bell buoys clang through crimson fog.",
      hiddenTruth: CANARY_TRUTH,
      escalationBeats: ["Act II: Locks fail"],
    });
    const outcomeNode = mkNode("node-out", "outcome", {
      title: "Harbour Saved",
      description: "The sluice holds until high tide.",
      secret: CANARY_SECRET,
    });

    const sitDraft = localDraftFor(situationNode, [situationNode]);
    expect(sitDraft.entityType).toBe("event");
    expect(sitDraft.content).not.toContain(CANARY_TRUTH);
    expect(sitDraft.lore).toContain(CANARY_TRUTH);
    expect(sitDraft.lore).toContain("Act II: Locks fail");
    expect(sitDraft.lore.match(/Act II: Locks fail/g)?.length ?? 0).toBe(1);

    const outDraft = localDraftFor(outcomeNode, [outcomeNode]);
    expect(outDraft.entityType).toBe("note");
    expect(outDraft.content).not.toContain(CANARY_SECRET);
    expect(outDraft.lore).toContain(CANARY_SECRET);
  });

  it("relocates NPC Knowledge & Secrets and Tome deception/hooks via secrecy helpers", () => {
    const npcSplit = stripForbiddenNpcTableCardSecrets(
      "### The Six Elements\n- **Immediate Want**: Lantern oil\n- **Knowledge & Secrets**: Hides forged pass",
      "### At a Glance\n- **Role**: Guard",
    );
    expect(npcSplit.content).not.toContain("Knowledge & Secrets");
    expect(npcSplit.lore).toContain("Hides forged pass");

    const tomeSplit = splitTomeToPlayerHandout(
      "### Contents & Revelations\nFaded tidal chart.\n\nThe author's central interpretation is compromised by deliberate deception.\n\n### Adventure Hooks\n1. Raid the vault.",
      "",
      { opens: "Sunken Cistern", hiddenTruth: CANARY_TRUTH },
    );
    expect(tomeSplit.content).toContain("Faded tidal chart.");
    expect(tomeSplit.content).not.toContain("deliberate deception");
    expect(tomeSplit.content).not.toContain("Adventure Hooks");
    expect(tomeSplit.lore).toContain("Sunken Cistern");
    expect(tomeSplit.lore).toContain(CANARY_TRUTH);
  });

  it("resolves R2 artwork and silhouettes strictly from player-visible cues", () => {
    const nodes = makeDetailedNodes();
    const baseNode: AdventureNode = {
      ...nodes[1]!,
      data: {
        ...nodes[1]!.data,
        role: "Harbour Guard",
        description:
          "A watchful merchant-quarter guard in a salt-stained cloak.",
      },
    };
    const poisonedNode: AdventureNode = {
      ...baseNode,
      data: {
        ...baseNode.data,
        secret: "Actually a cyberpunk neon dragon werewolf spaceship lich",
        leverage: "Cyberpunk neon dragon secret leverage",
        dilemma: "Cyberpunk neon spaceship dilemma",
      },
    };

    const baseDraft = localDraftFor(baseNode, [baseNode], [], {
      genre: "Classic Fantasy",
      themeId: "fantasy",
      hiddenTruth: "Secret dragon werewolf",
      artworkAssets: seedArtwork,
    });
    const poisonedDraft = localDraftFor(poisonedNode, [poisonedNode], [], {
      genre: "Classic Fantasy",
      themeId: "fantasy",
      hiddenTruth: "Secret cyberpunk neon dragon werewolf",
      artworkAssets: seedArtwork,
    });

    expect(baseDraft.illustrationId).toBeTruthy();
    expect(baseDraft.illustrationId).toBe(poisonedDraft.illustrationId);
    expect(baseDraft.silhouette).toBe(poisonedDraft.silhouette);
    expect(baseDraft.publicCues).toEqual(poisonedDraft.publicCues);

    const horrorLocation: AdventureNode = {
      ...nodes[0]!,
      data: {
        ...nodes[0]!.data,
        title: "Old Lantern Tavern",
        description: "A creaking roadside tavern overlooking a misty swamp.",
      },
    };
    const locationDraft = localDraftFor(horrorLocation, [horrorLocation], [], {
      themeId: "horror",
      artworkAssets: seedArtwork,
    });
    expect(locationDraft.illustrationId).toBeTruthy();
    expect(locationDraft.silhouette).toBeTruthy();

    const factionDraft = localDraftFor(nodes[2]!, nodes, [], {
      artworkAssets: seedArtwork,
    });
    expect(factionDraft.illustrationId).toBeUndefined();
    expect(factionDraft.silhouette).toBeTruthy();

    const clueDraft = localDraftFor(nodes[4]!, nodes, [], {
      artworkAssets: seedArtwork,
    });
    expect(clueDraft.illustrationId).toBeUndefined();
    expect(clueDraft.silhouette).toBeTruthy();
  });

  it("supports AI hydration, rejects malformed or leaking AI responses, and respects AbortSignal", async () => {
    const nodes = makeDetailedNodes();
    const edges = makeEdges();
    const ctx = collectNodeHydrationContext({
      node: nodes[1]!,
      nodes,
      edges,
      genre: "Cyberpunk / Corporate",
      themeId: "cyberpunk",
      hiddenTruth: CANARY_TRUTH,
    });

    const prompt = buildAdventureNodeHydrationPrompt(ctx);
    expect(prompt.userMessage).toContain("Cyberpunk / Corporate");
    expect(prompt.userMessage).toContain("The Salt-Veil Syndicate");

    const cleanDraft = await hydrateAdventureNodeDraft(ctx, {
      useAI: true,
      artworkAssets: seedArtwork,
      complete: async () =>
        JSON.stringify({
          title: "Warden Maren Vale",
          summary: "Oilskin-clad inspector watching the outer lock.",
          content:
            "### The Six Elements\n- **Immediate Want**: Needs an escort to inspect the lower lock.\n- **Why they are dangerous**: Quietly armed with a flare pistol.",
          lore: "### GM Notes\n- **Secret**: Keeps duplicate lock keys.",
          labels: ["npc", "harbour"],
          publicCues: ["harbour", "inspector", "coat"],
        }),
    });
    expect(cleanDraft.aiFallback).toBe(false);
    expect(cleanDraft.content).not.toContain("Why they are dangerous");
    expect(cleanDraft.lore).toContain("Why they are dangerous");

    const fallbackFromLeak = await hydrateAdventureNodeDraft(ctx, {
      useAI: true,
      complete: async () =>
        JSON.stringify({
          title: "Warden Maren Vale",
          summary: "Inspector",
          content: `Player sees ${CANARY_SECRET}`,
          lore: "GM note",
        }),
    });
    expect(fallbackFromLeak.aiFallback).toBe(true);
    expect(fallbackFromLeak.content).not.toContain(CANARY_SECRET);
    expect(fallbackFromLeak.warnings[0]).toContain(
      "offline deterministic hydration",
    );

    for (const bad of ["null", "[]", "{}", '{"content":"only"}', "not json"]) {
      expect(() => parseAdventureNodeHydrationResponse(bad, ctx)).toThrow();
    }

    const aiDisabledSpy = vi.fn(async () => "{}");
    const disabledDraft = await hydrateAdventureNodeDraft(ctx, {
      useAI: true,
      aiDisabled: true,
      complete: aiDisabledSpy,
    });
    expect(aiDisabledSpy).not.toHaveBeenCalled();
    expect(disabledDraft.aiFallback).toBe(true);

    const controller = new AbortController();
    controller.abort();
    await expect(
      hydrateAdventureNodeDraft(ctx, {
        useAI: true,
        signal: controller.signal,
        complete: async () => "{}",
      }),
    ).rejects.toThrow();
  });

  it("rejects unexpanded Horizon sketches regardless of caller options", async () => {
    const horizonNode = mkNode("node-horizon-1", "location", {
      title: "Outer Reef Lighthouse",
      horizon: { hook: "Signal flares blink out", stakes: "Ship runs aground" },
    });
    horizonNode.data.detailState = "horizon";
    expect(isAdventureNodeHydratable(horizonNode).ok).toBe(false);
    const ctx = collectNodeHydrationContext({
      node: horizonNode,
      nodes: [horizonNode],
      edges: [],
      genre: "Pirate",
    });
    await expect(hydrateAdventureNodeDraft(ctx)).rejects.toThrow(
      AdventureHorizonGuardError,
    );
    await expect(
      hydrateAdventureNodeDraft(ctx, {
        useAI: true,
        complete: async () => "{}",
      }),
    ).rejects.toThrow(AdventureHorizonGuardError);
  });

  it("isolates hidden neighbors, strips reserved labels, and rejects metadata/short secret leaks", () => {
    const npc = mkNode("n-wants", "npc", {
      title: "Corvus Finch",
      role: "Harbour Clerk",
      description: "Keeps neat ledgers beside an uncrowned iron scale.",
      wants: "Smuggle Crown",
      secret: "Spy",
    });
    const clue = mkNode("n-secret-clue", "clue", {
      title: "Obsidian Tide Vault",
    });
    const ctx = collectNodeHydrationContext({
      node: npc,
      nodes: [npc, clue],
      edges: [
        { id: "e-hc", source: npc.id, target: clue.id, type: "holds_clue" },
      ],
      genre: "Gothic Horror",
    });
    const promptText = buildAdventureNodeHydrationPrompt(ctx).userMessage;
    const publicNeighborSection = promptText.split(
      "INCIDENT GRAPH NEIGHBOURS (publicly observable links):",
    )[1];
    expect(publicNeighborSection).not.toContain("Obsidian Tide Vault");

    const sanitized = parseAdventureNodeHydrationResponse(
      JSON.stringify({
        title: "Corvus Finch",
        summary: "Clerk at the sluice office.",
        content:
          "### At a Glance\n- **Public Face**: Works behind an uncrowned iron scale.\n- **Wants / Drive**: Bribe the night watch",
        lore: "### GM Notes\n- **Secret**: Reports to the magistrate.",
        labels: ["npc", "hidden", "revealed", "gm-only"],
      }),
      ctx,
    );
    expect(sanitized.aiFallback).toBe(false);
    expect(sanitized.content).not.toContain("Wants / Drive");
    expect(sanitized.lore).toContain("Bribe the night watch");
    expect(sanitized.labels).toEqual(["npc", "adventure-canvas"]);

    const badPayloads = [
      { content: "### Overview\nHis hidden aim is to Smuggle Crown." },
      { content: "### Overview\nEveryone suspects he is a Spy on the docks." },
      { content: "### Overview\nGuards the Obsidian Tide Vault secretly." },
      { title: "Corvus Finch (Spy)" },
      { summary: "Clerk linked to Obsidian Tide Vault." },
      { labels: ["npc", "Spy"] },
    ];
    for (const override of badPayloads) {
      expect(() =>
        parseAdventureNodeHydrationResponse(
          JSON.stringify({
            title: "Corvus Finch",
            summary: "Clerk",
            content: "### Overview\nHarbour official.",
            lore: "### GM Notes\n- **Secret**: Spy",
            ...override,
          }),
          ctx,
        ),
      ).toThrow(/leak/i);
    }
  });

  it("preserves exact escalationBeats in lore across both AI and offline specialist hydration", async () => {
    const villainNode = mkNode("n-villain-beats", "threat", {
      title: "Lord Cassian Thorne",
      role: "Port Magistrate",
      description: "Commands the customs cutters from an ivory gallery.",
      secret: CANARY_SECRET,
      tactic: CANARY_TACTIC,
      escalationBeats: [
        "Act II: Customs cutters blockade the inner harbour",
        "Act III: Tide-locks open onto the flooded archive",
      ],
    });
    const ctx = collectNodeHydrationContext({
      node: villainNode,
      nodes: [villainNode],
      edges: [],
      genre: "Gothic Horror",
      hiddenTruth: CANARY_TRUTH,
      midpointTurn: CANARY_MIDPOINT,
    });

    const prompt = buildAdventureNodeHydrationPrompt(ctx);
    const fullPrompt = `${prompt.systemInstruction}\n${prompt.userMessage}`;
    for (const beat of villainNode.data.escalationBeats!) {
      expect(fullPrompt).not.toContain(beat);
    }
    expect(fullPrompt).not.toContain(CANARY_SECRET);
    expect(fullPrompt).not.toContain(CANARY_TRUTH);

    const localDraft = planAdventureNodeHydrationLocal(ctx, {
      artworkAssets: seedArtwork,
    });
    const aiDraft = await hydrateAdventureNodeDraft(ctx, {
      useAI: true,
      artworkAssets: seedArtwork,
      complete: async () =>
        JSON.stringify({
          title: "Lord Cassian Thorne",
          summary: "Magistrate commanding the ivory-trimmed customs gallery.",
          content:
            "### Reputation & Presence\nRules the customs fleet with crisp punctuality.",
          lore: "### GM Notes\nWatches the outer beacon.",
          labels: ["villain"],
          publicCues: ["magistrate", "harbour"],
        }),
    });

    for (const draft of [localDraft, aiDraft]) {
      expect(draft.lore).toContain(
        "Act II: Customs cutters blockade the inner harbour",
      );
      expect(draft.lore).toContain(
        "Act III: Tide-locks open onto the flooded archive",
      );
      expect(draft.lore).toContain(CANARY_SECRET);
      expect(draft.content).not.toContain("Customs cutters blockade");
      expect(draft.content).not.toContain("flooded archive");
    }
  });

  it("enforces 3-10 bounded publicCues across empty, under-minimum, and over-limit responses", async () => {
    const terseNode = mkNode("n-terse-cue", "clue", {
      title: "Seal",
    });
    const terseCtx = collectNodeHydrationContext({
      node: terseNode,
      nodes: [terseNode],
      edges: [],
      genre: "",
    });

    const emptyCueDraft = parseAdventureNodeHydrationResponse(
      JSON.stringify({
        title: "Seal",
        summary: "A plain wax impression.",
        content: "### Physical Form\nStamped wax mark.",
        lore: "### GM Notes\nFound under the lintel.",
        publicCues: [],
      }),
      terseCtx,
    );
    expect(emptyCueDraft.publicCues.length).toBeGreaterThanOrEqual(3);
    expect(emptyCueDraft.publicCues.length).toBeLessThanOrEqual(10);

    const underMinDraft = await hydrateAdventureNodeDraft(terseCtx, {
      useAI: true,
      complete: async () =>
        JSON.stringify({
          title: "Seal",
          summary: "A plain wax impression.",
          content: "### Physical Form\nStamped wax mark.",
          lore: "### GM Notes\nFound under the lintel.",
          publicCues: ["brass", "123", "!!!"],
        }),
    });
    expect(underMinDraft.publicCues.length).toBeGreaterThanOrEqual(3);
    expect(underMinDraft.publicCues.length).toBeLessThanOrEqual(10);

    const overLimitCues = [
      "lantern",
      "oilskin",
      "harbour",
      "barometer",
      "pier",
      "rope",
      "anchor",
      "brass",
      "fog",
      "stone",
      "slate",
      "timber",
      "bell",
      "chain",
    ];
    const richNode = mkNode("n-rich-cue", "npc", {
      title: "Warden Maren",
      role: "Harbour Watchman",
      description: "Carries a brass storm-lantern along the sea wall.",
    });
    const richCtx = collectNodeHydrationContext({
      node: richNode,
      nodes: [richNode],
      edges: [],
      genre: "Gothic Horror",
      themeId: "horror",
    });
    const overLimitDraft = parseAdventureNodeHydrationResponse(
      JSON.stringify({
        title: "Warden Maren",
        summary: "Watchman on the sea wall.",
        content: "### At a Glance\nPatrols the pier at dusk.",
        lore: "### GM Notes\nHolds the gate ledger.",
        publicCues: overLimitCues,
      }),
      richCtx,
      { artworkAssets: seedArtwork },
    );
    expect(overLimitDraft.publicCues.length).toBe(10);
  });
});
