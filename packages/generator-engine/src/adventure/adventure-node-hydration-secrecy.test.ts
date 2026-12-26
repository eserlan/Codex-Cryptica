import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { generateAdventureLocal } from "../public-adventure";
import type { AdventureNode } from "./adventure-graph-types";
import {
  buildAdventureNodeHydrationPrompt,
  buildSafePlayerCampaignContext,
  collectHiddenNeighborTitles,
  collectNodeHydrationContext,
  createSeededRng,
  extractPlayerVisibleVisualCues,
  findPlayerContentLeaks,
  generateAdventureGraphTopology,
  hydrateAdventureNodeDraft,
  isNeighborPlayerVisible,
  parseAdventureNodeHydrationResponse,
  partitionAdventureNeighborsByPlayerVisibility,
  planAdventureNodeHydrationLocal,
  sanitizeHydratedContentAndLore,
} from "./index";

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
    data: { detailState: "detailed", act: 1, ...data, type },
  };
}

interface GmLabelCase {
  name: string;
  snippet: string;
  expectedInLore: string;
}

const GM_LABEL_CASES: readonly GmLabelCase[] = [
  {
    name: "h1 Secret",
    snippet: "# Secret\nCANARY_H1_SECRET",
    expectedInLore: "CANARY_H1_SECRET",
  },
  {
    name: "h2 Hidden Truth",
    snippet: "## Hidden Truth\nCANARY_H2_TRUTH",
    expectedInLore: "CANARY_H2_TRUTH",
  },
  {
    name: "h3 Leverage",
    snippet: "### Leverage\nCANARY_H3_LEVERAGE",
    expectedInLore: "CANARY_H3_LEVERAGE",
  },
  {
    name: "h4 Midpoint Turn",
    snippet: "#### Midpoint Turn\nCANARY_H4_MIDPOINT",
    expectedInLore: "CANARY_H4_MIDPOINT",
  },
  {
    name: "h5 Dilemma",
    snippet: "##### Dilemma\nCANARY_H5_DILEMMA",
    expectedInLore: "CANARY_H5_DILEMMA",
  },
  {
    name: "h6 bold Agenda",
    snippet: "###### **Agenda**:\nCANARY_H6_AGENDA",
    expectedInLore: "CANARY_H6_AGENDA",
  },
  {
    name: "h3 Tactic",
    snippet: "### Tactic\nCANARY_H3_TACTIC",
    expectedInLore: "CANARY_H3_TACTIC",
  },
  {
    name: "unordered hyphen bold Leverage",
    snippet: "- **Leverage**: CANARY_UL_HYPHEN",
    expectedInLore: "CANARY_UL_HYPHEN",
  },
  {
    name: "unordered asterisk colon-inside Secret",
    snippet: "* **Secret:** CANARY_UL_ASTERISK",
    expectedInLore: "CANARY_UL_ASTERISK",
  },
  {
    name: "unordered plus plain Dilemma",
    snippet: "+ Dilemma: CANARY_UL_PLUS",
    expectedInLore: "CANARY_UL_PLUS",
  },
  {
    name: "ordered dot bold Leverage",
    snippet: "1. **Leverage**: CANARY_OL_DOT_BOLD",
    expectedInLore: "CANARY_OL_DOT_BOLD",
  },
  {
    name: "ordered paren bold colon-inside Midpoint Turn",
    snippet: "2) **Midpoint Turn:** CANARY_OL_PAREN",
    expectedInLore: "CANARY_OL_PAREN",
  },
  {
    name: "ordered plain Tactic",
    snippet: "3. Tactic: CANARY_OL_PLAIN",
    expectedInLore: "CANARY_OL_PLAIN",
  },
  {
    name: "explicit plain Leverage line",
    snippet: "Leverage: CANARY_EXPLICIT_PLAIN",
    expectedInLore: "CANARY_EXPLICIT_PLAIN",
  },
  {
    name: "explicit bold Hidden Truth line",
    snippet: "**Hidden Truth**: CANARY_EXPLICIT_BOLD",
    expectedInLore: "CANARY_EXPLICIT_BOLD",
  },
  {
    name: "explicit bold colon-inside Agenda line",
    snippet: "**Agenda:** CANARY_EXPLICIT_COLON_IN",
    expectedInLore: "CANARY_EXPLICIT_COLON_IN",
  },
  {
    name: "explicit blockquote Secret line",
    snippet: "> **Secret** — CANARY_QUOTE_SECRET",
    expectedInLore: "CANARY_QUOTE_SECRET",
  },
  {
    name: "explicit Wants / Drive line",
    snippet: "Wants / Drive: CANARY_WANTS_DRIVE",
    expectedInLore: "CANARY_WANTS_DRIVE",
  },
  {
    name: "explicit Active Move line",
    snippet: "Active Move: CANARY_ACTIVE_MOVE",
    expectedInLore: "CANARY_ACTIVE_MOVE",
  },
  {
    name: "explicit Gated By line",
    snippet: "Gated By: CANARY_GATED_BY",
    expectedInLore: "CANARY_GATED_BY",
  },
  {
    name: "explicit Set-Piece / Hazard line",
    snippet: "Set-Piece / Hazard: CANARY_HAZARD_LINE",
    expectedInLore: "CANARY_HAZARD_LINE",
  },
  {
    name: "explicit Climax Set-Piece line",
    snippet: "Climax Set-Piece: CANARY_CLIMAX_LINE",
    expectedInLore: "CANARY_CLIMAX_LINE",
  },
  {
    name: "backtick-wrapped Secret line with bold payload",
    snippet: "`Secret: **CANARY_BT_BOLD_SECRET**`",
    expectedInLore: "CANARY_BT_BOLD_SECRET",
  },
  {
    name: "HTML bold Leverage line",
    snippet: "<b>Leverage</b>: CANARY_HTML_BOLD_LEVERAGE",
    expectedInLore: "CANARY_HTML_BOLD_LEVERAGE",
  },
  {
    name: "ordered list with span-wrapped Dilemma",
    snippet: "1. <span>**Dilemma**</span>: CANARY_SPAN_DILEMMA",
    expectedInLore: "CANARY_SPAN_DILEMMA",
  },
  {
    name: "backtick-wrapped heading Hidden Truth",
    snippet: "### `Hidden Truth`\nCANARY_BT_HEADING",
    expectedInLore: "CANARY_BT_HEADING",
  },
  {
    name: "italicized h4 Agenda",
    snippet: "#### _Agenda_\nCANARY_ITALIC_H4",
    expectedInLore: "CANARY_ITALIC_H4",
  },
  {
    name: "blockquote HTML Secret em-dash",
    snippet: "> <strong>Secret</strong> — CANARY_QUOTE_HTML_SECRET",
    expectedInLore: "CANARY_QUOTE_HTML_SECRET",
  },
  {
    name: "HTML numeric entity Secret line",
    snippet: "&#83;ecret: CANARY_HTML_ENTITY_SECRET",
    expectedInLore: "CANARY_HTML_ENTITY_SECRET",
  },
  {
    name: "HTML comment Secret line",
    snippet: "<!-- Secret: CANARY_HTML_COMMENT_SECRET -->",
    expectedInLore: "CANARY_HTML_COMMENT_SECRET",
  },
];

function createMarenContext() {
  const npc = mkNode("n-labels", "npc", {
    title: "Maren Holt",
    role: "Pier Inspector",
    description: "Watches incoming barges in a salt-stained coat.",
  });
  return collectNodeHydrationContext({
    node: npc,
    nodes: [npc],
    edges: [],
    genre: "Gothic Horror",
  });
}

describe("adventure-node-hydration secrecy & real-graph regression", () => {
  it("does not treat an inflected form of a sensitive word as a leak", () => {
    const npc = mkNode("n-survivor", "npc", {
      title: "Maren Holt",
      secret: "Survivor",
    });
    const ctx = collectNodeHydrationContext({
      node: npc,
      nodes: [npc],
      edges: [],
      genre: "Fantasy",
    });

    expect(
      findPlayerContentLeaks("The survivors regroup after the storm.", ctx),
    ).toEqual([]);
    expect(
      findPlayerContentLeaks("The survivor hid the evidence.", ctx),
    ).toContain('Leaked GM-only field content: "Survivor"');
  });

  it("matches a sensitive term across punctuation and markup boundaries (#6055)", () => {
    const npc = mkNode("n-smuggler", "npc", {
      title: "Maren Holt",
      secret: "smuggle crown",
    });
    const ctx = collectNodeHydrationContext({
      node: npc,
      nodes: [npc],
      edges: [],
      genre: "Fantasy",
    });
    const leak = 'Leaked GM-only field content: "smuggle crown"';
    for (const prose of [
      "She plans to smuggle-crown jewels out.",
      "Rumour says smuggle_crown is her codename.",
      "She will **smuggle** crown silver tonight.",
    ]) {
      expect(findPlayerContentLeaks(prose, ctx)).toContain(leak);
    }
    // Word boundaries still hold: no match inside longer words.
    expect(
      findPlayerContentLeaks("The smugglers crowned a new captain.", ctx),
    ).not.toContain(leak);
  });

  it("relocates a whole multi-line secret quote or list item (#6055)", () => {
    // The shape of the response in the #6044 finding: continuation lines with
    // no indentation after a Secret line.
    const response = [
      "### Public Face",
      "Calm customs clerk.",
      "",
      "- **Secret:** She skims the harbour tithe",
      "and hides it in the chapel crypt.",
      "- **Look:** Ink-stained cuffs.",
      "",
      "> **Secret:** The abbot knows,",
      "> and lets it happen.",
      "> **Mood:** Wary.",
      "",
      "> **Secret:** The priest took the key",
      "and hid it below the chapel.",
      "",
      "Public closing line.",
    ].join("\n");
    const { content, lore } = sanitizeHydratedContentAndLore(
      response,
      "### GM Notes\nBase note.",
    );

    for (const secret of [
      "chapel crypt",
      "lets it happen",
      "harbour tithe",
      "abbot",
      "hid it below the chapel",
    ]) {
      expect(content).not.toContain(secret);
      expect(lore).toContain(secret);
    }
    for (const kept of [
      "Calm customs clerk.",
      "Ink-stained cuffs.",
      "Wary.",
      "Public closing line.",
    ]) {
      expect(content).toContain(kept);
    }
  });

  it.each(GM_LABEL_CASES)(
    "extracts and detects GM-only label ($name)",
    ({ snippet, expectedInLore }) => {
      const ctx = createMarenContext();
      expect(findPlayerContentLeaks(snippet, ctx).length).toBeGreaterThan(0);

      const sanitized = sanitizeHydratedContentAndLore(
        `### Public Face\nCalm customs clerk.\n\n${snippet}`,
        "### GM Notes\nBase note.",
      );
      expect(sanitized.content).not.toContain(expectedInLore);
      expect(sanitized.lore).toContain(expectedInLore);
      expect(findPlayerContentLeaks(sanitized.content, ctx)).toEqual([]);

      const parsed = parseAdventureNodeHydrationResponse(
        JSON.stringify({
          title: "Maren Holt",
          summary: "Customs clerk at the north pier.",
          content: `### Public Face\nCalm customs clerk.\n\n${snippet}`,
          lore: "### GM Notes\nBase note.",
          labels: ["npc"],
        }),
        ctx,
      );
      expect(parsed.content).not.toContain(expectedInLore);
      expect(parsed.lore).toContain(expectedInLore);

      expect(() =>
        parseAdventureNodeHydrationResponse(
          JSON.stringify({
            title: "Maren Holt",
            summary: "Customs clerk.",
            content: snippet,
            lore: "### GM Notes\nBase note.",
          }),
          ctx,
        ),
      ).toThrow();
    },
  );

  it("rejects inline bold GM labels mid-paragraph and falls back cleanly", async () => {
    const ctx = createMarenContext();
    const inlineSecretPayload = JSON.stringify({
      title: "Maren Holt",
      summary: "Customs clerk.",
      content: "### Public Face\nCalm clerk. **Leverage**: CANARY_INLINE_LEV.",
      lore: "### GM Notes\nBase note.",
    });
    expect(() =>
      parseAdventureNodeHydrationResponse(inlineSecretPayload, ctx),
    ).toThrow(/leak/i);

    const inlineFallback = await hydrateAdventureNodeDraft(ctx, {
      useAI: true,
      complete: async () => inlineSecretPayload,
    });
    expect(inlineFallback.aiFallback).toBe(true);
    expect(inlineFallback.content).not.toContain("CANARY_INLINE_LEV");
  });

  it("rejects formatting-altered secrets, HTML wrappers, and inline-code labels while falling back cleanly", async () => {
    const npc = mkNode("n-format-bypass", "npc", {
      title: "Maren Holt",
      role: "Pier Inspector",
      description: "Watches incoming barges in a salt-stained coat.",
      secret: "She forged the harbor charter for Captain Vance.",
      leverage: "Stolen iron signet key",
    });
    const ctx = collectNodeHydrationContext({
      node: npc,
      nodes: [npc],
      edges: [],
      genre: "Gothic Horror",
    });

    // Inline-code GM label + formatting-altered source secret flags both leaks cleanly.
    const combinedLeak =
      "`Secret: She **forged** the harbor charter for Captain Vance.`";
    expect(
      findPlayerContentLeaks(combinedLeak, ctx).length,
    ).toBeGreaterThanOrEqual(2);

    const bypassContents = [
      "### Public Face\nCalm customs clerk.\n\nShe **forged** the *harbor* [charter](https://example.test) for Captain `Vance`.",
      "### Public Face\nCalm customs clerk.\n\nShe <span>for</span><b>ged</b> the harbor charter for Captain Vance.",
      "### Public Face\nCalm clerk. `Leverage:` Stolen _iron_ signet key.",
      "### Public Face\nCalm clerk. <b>Leverage</b>: quiet dock rumor.",
      "### Public Face\nCalm clerk. **<span>Agenda</span>**: flood the dock.",
      "### Public Face\nCalm clerk.\n\n<h3>Secret</h3>\nBurned the logbook.",
    ];

    for (const content of bypassContents) {
      expect(findPlayerContentLeaks(content, ctx).length).toBeGreaterThan(0);

      const payload = JSON.stringify({
        title: "Maren Holt",
        summary: "Pier Inspector.",
        content,
        lore: "### GM Notes\nBase note.",
      });
      expect(() => parseAdventureNodeHydrationResponse(payload, ctx)).toThrow(
        /leak/i,
      );

      const draft = await hydrateAdventureNodeDraft(ctx, {
        useAI: true,
        complete: async () => payload,
      });
      expect(draft.aiFallback).toBe(true);
      expect(draft.content).not.toContain("forged");
      expect(draft.content).not.toContain("signet key");
    }
  });

  it("preserves benign player-facing prose and headings", () => {
    const ctx = createMarenContext();
    const safeProseCases = [
      "Secret passages run beneath the old pier.",
      "`Secret` passages run beneath the old pier.",
      "**Secret** doors open below the lighthouse.",
      "<span>Leverage</span> against the rusted gate.",
      "An iron crowbar provides leverage against the rusted gate.",
      "1. Secret doors line the cellar corridor.",
      "1. Drive the cart past the tollgate before dawn.",
      "### What they want\nTo survive the winter blockade.",
      "### Drive Bay\nHumming coolant coils line the deck.",
      "### Secretarial Office\nNeatly stacked customs forms.",
      "### Open Courtyard\nA cobbled yard open to the sky.",
      "- **Immediate Want**: Lantern oil for the watchtower.",
    ];
    for (const safe of safeProseCases) {
      expect(findPlayerContentLeaks(safe, ctx)).toEqual([]);
      const sanitized = sanitizeHydratedContentAndLore(safe, "");
      expect(sanitized.content).toBe(safe);
    }
  });

  it("hydrates generated Clue and NPC nodes without false neighbor-leak failures while guarding hidden links", () => {
    const output = generateAdventureLocal(
      {
        genre: "Classic Fantasy",
        tone: "Mystery",
        scale: "short-arc",
        seed: "Sunken Observatory",
      },
      createSeededRng("clue-regression-6044"),
    );
    const topology = generateAdventureGraphTopology(output);
    const hiddenTruth = output.adventureScenario?.lockedTruth.hiddenTruth;
    const midpointTurn = output.adventureScenario?.lockedTruth.midpointTurn;

    const clueNodes = topology.nodes.filter(
      (n) => n.type === "clue" && n.data.detailState !== "horizon",
    );
    expect(clueNodes.length).toBeGreaterThanOrEqual(1);

    for (const clueNode of clueNodes) {
      const ctx = collectNodeHydrationContext({
        node: clueNode,
        nodes: topology.nodes,
        edges: topology.edges,
        genre: "Classic Fantasy",
        hiddenTruth,
        midpointTurn,
      });
      const draft = planAdventureNodeHydrationLocal(ctx, {
        artworkAssets: seedArtwork,
      });
      expect(draft.visibility).toBe("hidden");
      expect(draft.content).toContain(clueNode.data.description!);
      if (hiddenTruth) expect(draft.lore).toContain(hiddenTruth);
    }

    const holdsClueEdge = topology.edges.find((e) => e.type === "holds_clue");
    expect(holdsClueEdge).toBeDefined();
    const holderLoc = topology.nodes.find(
      (n) => n.id === holdsClueEdge!.source,
    )!;
    const heldClue = topology.nodes.find(
      (n) => n.id === holdsClueEdge!.target,
    )!;
    const holderCtx = collectNodeHydrationContext({
      node: holderLoc,
      nodes: topology.nodes,
      edges: topology.edges,
      genre: "Classic Fantasy",
      hiddenTruth,
      midpointTurn,
    });
    expect(holderCtx.sensitiveTerms).toContain(heldClue.data.title);
    const holderDraft = planAdventureNodeHydrationLocal(holderCtx);
    expect(holderDraft.content).not.toContain(heldClue.data.title);
    expect(() =>
      parseAdventureNodeHydrationResponse(
        JSON.stringify({
          title: holderLoc.data.title,
          summary: "Quiet settlement.",
          content: `### Overview\nSearch here for ${heldClue.data.title}.`,
          lore: "### GM Notes\nHidden clue.",
        }),
        holderCtx,
      ),
    ).toThrow(/leak/i);

    const genNpc = topology.nodes.find(
      (n) => n.type === "npc" && n.data.detailState !== "horizon",
    );
    expect(genNpc).toBeDefined();
    if (genNpc?.data.wants) {
      const npcCtx = collectNodeHydrationContext({
        node: genNpc,
        nodes: topology.nodes,
        edges: topology.edges,
        genre: "Classic Fantasy",
        hiddenTruth,
        midpointTurn,
      });
      const prompt = buildAdventureNodeHydrationPrompt(npcCtx);
      const fullPrompt = `${prompt.systemInstruction}\n${prompt.userMessage}`;
      expect(fullPrompt).not.toContain(genNpc.data.wants);
      if (hiddenTruth) expect(fullPrompt).not.toContain(hiddenTruth);
      if (midpointTurn) expect(fullPrompt).not.toContain(midpointTurn);
    }
  });

  it("relocates HTML comments, rejects hidden links/attributes/split comments, and blocks hiddenTruth component cues before artwork selection", async () => {
    const npc = mkNode("n-comment-cue", "npc", {
      title: "Sister Elara",
      role: "Cathedral Archivist",
      description: "Catalogues stone tablets in a lantern-lit study.",
      secret: "She forged the harbor charter for Captain Vance.",
    });
    const ctx = collectNodeHydrationContext({
      node: npc,
      nodes: [npc],
      edges: [],
      genre: "Classic Fantasy",
      themeId: "fantasy",
      hiddenTruth:
        "The magistrate smuggles obsidian serpent idols beneath the cloister.",
      midpointTurn: "Bell chimes expose the smuggler sluice.",
    });

    const commentedRaw =
      "### Public Face\nQuiet archivist.\n\n<!-- The magistrate smuggles obsidian serpent idols beneath the cloister. -->";
    expect(findPlayerContentLeaks(commentedRaw, ctx).length).toBeGreaterThan(0);

    const sanitized = sanitizeHydratedContentAndLore(commentedRaw, "");
    expect(sanitized.content).not.toContain("<!--");
    expect(sanitized.content).not.toContain("obsidian serpent");
    expect(sanitized.lore).toContain("obsidian serpent idols");
    expect(findPlayerContentLeaks(sanitized.content, ctx)).toEqual([]);

    const parsedCommented = parseAdventureNodeHydrationResponse(
      JSON.stringify({
        title: "Sister Elara",
        summary: "Archivist at the lantern study.",
        content: commentedRaw,
        lore: "### GM Notes\nBase note.",
      }),
      ctx,
    );
    expect(parsedCommented.content).not.toContain("<!--");
    expect(parsedCommented.content).not.toContain("obsidian serpent");
    expect(parsedCommented.lore).toContain("obsidian serpent idols");

    const hiddenBypassPayloads = [
      "### Public Face\nQuiet archivist.\nShe for<!-- noise -->ged the harbor charter for Captain Vance!",
      "### Public Face\nQuiet archivist [note](https://example.test/she-forged-the-harbor-charter-for-captain-vance).",
      '### Public Face\nQuiet archivist <span title="She forged the harbor charter for Captain Vance">helper</span>.',
      "```Secret: She forged the harbor charter for Captain Vance\nQuiet archivist\n```",
    ];
    for (const content of hiddenBypassPayloads) {
      expect(findPlayerContentLeaks(content, ctx).length).toBeGreaterThan(0);
      expect(() =>
        parseAdventureNodeHydrationResponse(
          JSON.stringify({
            title: "Sister Elara",
            summary: "Archivist.",
            content,
            lore: "### GM Notes\nBase note.",
          }),
          ctx,
        ),
      ).toThrow(/leak/i);
    }

    const filteredCues = extractPlayerVisibleVisualCues(
      ctx.node,
      "Classic Fantasy",
      "fantasy",
      ["archivist", "obsidian-serpent", "serpent", "idols", "smuggles"],
      ctx,
    );
    expect(filteredCues).toContain("archivist");
    for (const forbiddenCue of [
      "obsidian-serpent",
      "obsidian",
      "serpent",
      "idols",
      "smuggles",
    ]) {
      expect(filteredCues).not.toContain(forbiddenCue);
    }

    const cuePoisonPayload = JSON.stringify({
      title: "Sister Elara",
      summary: "Archivist at the lantern study.",
      content:
        "### Public Face\nQuietly catalogues stone tablets by lanternlight.",
      lore: "### GM Notes\nBase note.",
      publicCues: ["archivist", "obsidian-serpent", "smuggles"],
    });
    expect(() =>
      parseAdventureNodeHydrationResponse(cuePoisonPayload, ctx, {
        artworkAssets: seedArtwork,
      }),
    ).toThrow(/leak/i);

    const cueFallback = await hydrateAdventureNodeDraft(ctx, {
      useAI: true,
      artworkAssets: seedArtwork,
      complete: async () => cuePoisonPayload,
    });
    expect(cueFallback.aiFallback).toBe(true);
    expect(cueFallback.publicCues.join(" ")).not.toMatch(
      /obsidian|serpent|idols|smuggles/i,
    );
  });

  it("still rejects opaque Clue drafts that leak an unmentioned hidden holder", () => {
    const opaqueClue = mkNode("opaque-clue", "clue", {
      title: "Tarnished Brass Seal",
      description: "An unsigned wax stamp bearing three crescent moons.",
    });
    const secretHolder = mkNode("secret-holder", "location", {
      title: "Abbot's Hidden Reliquary",
    });
    const opaqueCtx = collectNodeHydrationContext({
      node: opaqueClue,
      nodes: [opaqueClue, secretHolder],
      edges: [
        {
          id: "e-opaque-hc",
          source: secretHolder.id,
          target: opaqueClue.id,
          type: "holds_clue",
        },
      ],
      genre: "Classic Fantasy",
    });
    expect(opaqueCtx.sensitiveTerms).toContain("Abbot's Hidden Reliquary");
    expect(() =>
      parseAdventureNodeHydrationResponse(
        JSON.stringify({
          title: opaqueClue.data.title,
          summary: "Wax stamp.",
          content:
            "### Physical Form & Inspection\nRecovered from Abbot's Hidden Reliquary.",
          lore: "### GM Notes\nHidden holder.",
        }),
        opaqueCtx,
      ),
    ).toThrow(/leak/i);
  });

  it("excludes default-hidden threats, clues, and explicitly hidden neighbors on public edges across prompt, fallback, and leak guards", () => {
    const tavern = mkNode("n-tavern", "location", {
      title: "Old Lantern Wharf",
      description: "Timber wharf overlooking the grey outer channel.",
    });
    const hiddenThreat = mkNode("n-hidden-threat", "threat", {
      title: "Sunken Leviathan Cult",
    });
    const hiddenClue = mkNode("n-hidden-clue", "clue", {
      title: "Crimson Salt Cypher",
    });
    const explicitlyHiddenNpc = mkNode("n-explicit-hidden-npc", "npc", {
      title: "Spymaster Orlov Krell",
      hydratedVisibility: "hidden",
    });
    const horizonNpc = mkNode("n-horizon-npc", "npc", {
      title: "Archduke Horizon Envoy",
      detailState: "horizon",
    });
    const visibleNpc = mkNode("n-visible-npc", "npc", {
      title: "Dockmaster Brenna",
    });
    const explicitVisibleThreat = mkNode("n-visible-threat", "threat", {
      title: "Crimson Kraken Sightings",
      hydratedVisibility: "visible",
    });

    const nodes = [
      tavern,
      hiddenThreat,
      hiddenClue,
      explicitlyHiddenNpc,
      horizonNpc,
      visibleNpc,
      explicitVisibleThreat,
    ];
    const edges = [
      {
        id: "e-threatens",
        source: hiddenThreat.id,
        target: tavern.id,
        type: "threatens" as const,
      },
      {
        id: "e-leads-clue",
        source: tavern.id,
        target: hiddenClue.id,
        type: "leads_to" as const,
      },
      {
        id: "e-opposes-hidden",
        source: explicitlyHiddenNpc.id,
        target: tavern.id,
        type: "opposes" as const,
      },
      {
        id: "e-leads-horizon",
        source: tavern.id,
        target: horizonNpc.id,
        type: "leads_to" as const,
      },
      {
        id: "e-leads-visible",
        source: tavern.id,
        target: visibleNpc.id,
        type: "leads_to" as const,
      },
      {
        id: "e-threatens-visible",
        source: explicitVisibleThreat.id,
        target: tavern.id,
        type: "threatens" as const,
      },
    ];

    const ctx = collectNodeHydrationContext({
      node: tavern,
      nodes,
      edges,
      genre: "Gothic Horror",
    });
    const prompt = buildAdventureNodeHydrationPrompt(ctx);
    const fullPrompt = `${prompt.systemInstruction}\n${prompt.userMessage}`;
    const safeCampaignCtx = buildSafePlayerCampaignContext(ctx);
    const localDraft = planAdventureNodeHydrationLocal(ctx, {
      artworkAssets: seedArtwork,
    });

    for (const hiddenTitle of [
      "Sunken Leviathan Cult",
      "Crimson Salt Cypher",
      "Spymaster Orlov Krell",
      "Archduke Horizon Envoy",
    ]) {
      expect(fullPrompt).not.toContain(hiddenTitle);
      expect(safeCampaignCtx).not.toContain(hiddenTitle);
      expect(localDraft.content).not.toContain(hiddenTitle);
      expect(ctx.sensitiveTerms).toContain(hiddenTitle);
      expect(() =>
        parseAdventureNodeHydrationResponse(
          JSON.stringify({
            title: "Old Lantern Wharf",
            summary: "Harbour wharf.",
            content: `### Overview\nRumours speak of ${hiddenTitle} nearby.`,
            lore: "### GM Notes\nBase note.",
          }),
          ctx,
        ),
      ).toThrow(/leak/i);
    }

    expect(fullPrompt).toContain("Dockmaster Brenna");
    expect(fullPrompt).toContain("Crimson Kraken Sightings");
    expect(safeCampaignCtx).toContain("Dockmaster Brenna");
    expect(safeCampaignCtx).toContain("Crimson Kraken Sightings");

    const filteredNeighborCues = extractPlayerVisibleVisualCues(
      ctx.node,
      "Gothic Horror",
      "horror",
      ["wharf", "leviathan", "orlov", "cypher"],
      ctx,
    );
    expect(filteredNeighborCues.length).toBeGreaterThanOrEqual(3);
    expect(filteredNeighborCues.length).toBeLessThanOrEqual(10);
    for (const secretCue of ["leviathan", "orlov", "cypher"]) {
      expect(filteredNeighborCues).not.toContain(secretCue);
    }
  });

  it("blocks contradictory playerVisible: true on hidden/confidential neighbours and allows playerVisible: false restrictions", () => {
    const tavern = mkNode("n-tavern", "location", {
      title: "Lantern Tavern",
      description: "Smoke-stained common room above the harbour.",
    });
    const handBuiltContext = {
      node: tavern,
      hydrationKind: "location" as const,
      genre: "Gothic Horror",
      neighbors: [
        {
          nodeId: "n-crypt",
          title: "Contradictory Crypt",
          type: "location" as const,
          relation: "holds_clue" as const,
          direction: "incoming" as const,
          visibility: "visible" as const,
          playerVisible: true,
        },
        {
          nodeId: "n-horizon",
          title: "Contradictory Horizon",
          type: "npc" as const,
          relation: "leads_to" as const,
          direction: "outgoing" as const,
          detailState: "horizon" as const,
          visibility: "visible" as const,
          playerVisible: true,
        },
        {
          nodeId: "n-hidden-npc",
          title: "Contradictory Hidden Spy",
          type: "npc" as const,
          relation: "opposes" as const,
          direction: "incoming" as const,
          visibility: "hidden" as const,
          playerVisible: true,
        },
        {
          nodeId: "n-default-threat",
          title: "Contradictory Lurking Horror",
          type: "threat" as const,
          relation: "threatens" as const,
          direction: "incoming" as const,
          playerVisible: true,
        },
        {
          nodeId: "n-caller-restricted",
          title: "Restricted Alley",
          type: "location" as const,
          relation: "leads_to" as const,
          direction: "outgoing" as const,
          visibility: "visible" as const,
          playerVisible: false,
        },
        {
          nodeId: "n-public",
          title: "Open Fishmarket",
          type: "location" as const,
          relation: "leads_to" as const,
          direction: "outgoing" as const,
          visibility: "visible" as const,
          playerVisible: true,
        },
      ],
      sensitiveTerms: [],
    };

    const { publicNeighbors, hiddenNeighbors } =
      partitionAdventureNeighborsByPlayerVisibility(handBuiltContext.neighbors);
    expect(publicNeighbors.map((n) => n.title)).toEqual(["Open Fishmarket"]);
    expect(hiddenNeighbors.map((n) => n.title)).toEqual([
      "Contradictory Crypt",
      "Contradictory Horizon",
      "Contradictory Hidden Spy",
      "Contradictory Lurking Horror",
      "Restricted Alley",
    ]);
    expect(isNeighborPlayerVisible(handBuiltContext.neighbors[0]!)).toBe(false);
    expect(isNeighborPlayerVisible(handBuiltContext.neighbors[4]!)).toBe(false);
    expect(isNeighborPlayerVisible(handBuiltContext.neighbors[5]!)).toBe(true);
    expect(
      collectHiddenNeighborTitles(handBuiltContext.neighbors),
    ).toHaveLength(5);

    const prompt = buildAdventureNodeHydrationPrompt(handBuiltContext);
    const safeCampaign = buildSafePlayerCampaignContext(handBuiltContext);
    expect(`${prompt.systemInstruction}\n${prompt.userMessage}`).toContain(
      "Open Fishmarket",
    );
    for (const excluded of hiddenNeighbors.map((n) => n.title)) {
      expect(prompt.userMessage).not.toContain(excluded);
      expect(safeCampaign).not.toContain(excluded);
      expect(() =>
        parseAdventureNodeHydrationResponse(
          JSON.stringify({
            title: "Lantern Tavern",
            summary: "Harbour tavern.",
            content: `### Overview\nLocals whisper about ${excluded}.`,
            lore: "### GM Notes\nBase note.",
          }),
          handBuiltContext,
        ),
      ).toThrow(/leak/i);
    }
  });

  it("detects unquoted single-token secret HTML attributes and structurally strips raw HTML attributes and unsafe tags", async () => {
    const npc = mkNode("n-attr-unquoted", "npc", {
      title: "Maren Holt",
      role: "Harbour Clerk",
      description: "Checks shipping manifests at dawn.",
      secret: "VANCE",
      leverage: "KRAKEN_NEST",
    });
    const ctx = collectNodeHydrationContext({
      node: npc,
      nodes: [npc],
      edges: [],
      genre: "Gothic Horror",
    });

    const unquotedPayloads = [
      "### Public Face\nQuiet helper <span title=VANCE>assistant</span>.",
      "### Public Face\nQuiet helper <span title=VANCE/>assistant.",
      "### Public Face\nQuiet helper <div data-note=KRAKEN_NEST>assistant</div>.",
      "### Public Face\nQuiet helper <https://example.test/VANCE>.",
    ];
    for (const content of unquotedPayloads) {
      expect(findPlayerContentLeaks(content, ctx).length).toBeGreaterThan(0);

      const payload = JSON.stringify({
        title: "Maren Holt",
        summary: "Harbour clerk.",
        content,
        lore: "### GM Notes\nBase note.",
      });
      expect(() => parseAdventureNodeHydrationResponse(payload, ctx)).toThrow(
        /leak/i,
      );

      const fallbackDraft = await hydrateAdventureNodeDraft(ctx, {
        useAI: true,
        complete: async () => payload,
      });
      expect(fallbackDraft.aiFallback).toBe(true);
      expect(fallbackDraft.content).not.toContain("VANCE");
      expect(fallbackDraft.content).not.toContain("KRAKEN_NEST");
    }

    const sanitizedUnlisted = sanitizeHydratedContentAndLore(
      '### Public Face\n<span title=UNLISTED_HOVER>Quiet</span> <div data-secret="bar">clerk</div><img src=x alt=VANCE><script>leak()</script>.',
      "",
    );
    expect(sanitizedUnlisted.content).toBe(
      "### Public Face\n<span>Quiet</span> clerk.",
    );
    expect(sanitizedUnlisted.content).not.toContain("title=");
    expect(sanitizedUnlisted.content).not.toContain("data-secret=");
    expect(sanitizedUnlisted.content).not.toContain("<script");
    expect(sanitizedUnlisted.content).not.toContain("<img");
  });

  it("strips ## GM Briefing, singular GM Note, and Villain Motive labels and blocks villainMotive leaks (#6420)", () => {
    const npc = mkNode("n-motive", "npc", {
      title: "Maren Holt",
      role: "Harbour Clerk",
      description: "Inspects incoming manifests.",
      villainMotive: "PAY_BACK_DROWNED_MILL_DEBT",
    });
    const ctx = collectNodeHydrationContext({
      node: npc,
      nodes: [npc],
      edges: [],
      genre: "Gothic Horror",
    });

    const sanitized = sanitizeHydratedContentAndLore(
      [
        "### Overview",
        "Quiet clerk at the pier.",
        "",
        "## GM Briefing",
        "**GM Note:** CANARY_SINGULAR_GM_NOTE",
        "**Villain Motive:** CANARY_VILLAIN_MOTIVE",
        "",
        "- **Villain Motive:** CANARY_BULLET_MOTIVE",
      ].join("\n"),
      "",
    );
    expect(sanitized.content).toBe("### Overview\nQuiet clerk at the pier.");
    expect(sanitized.lore).toContain("CANARY_SINGULAR_GM_NOTE");
    expect(sanitized.lore).toContain("CANARY_VILLAIN_MOTIVE");
    expect(sanitized.lore).toContain("CANARY_BULLET_MOTIVE");

    for (const leaky of [
      "## GM Briefing\nPrivate notes.",
      "**GM Note:** She forged the ledger.",
      "**Villain Motive:** Greed.",
      "This reveals her villainMotive.",
      "She acts to PAY_BACK_DROWNED_MILL_DEBT.",
    ]) {
      expect(findPlayerContentLeaks(leaky, ctx).length).toBeGreaterThan(0);
    }
  });
});
