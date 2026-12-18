import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { generateAdventureLocal } from "../public-adventure";
import type { AdventureNode } from "./adventure-graph-types";
import {
  buildAdventureNodeHydrationPrompt,
  collectNodeHydrationContext,
  createSeededRng,
  findPlayerContentLeaks,
  generateAdventureGraphTopology,
  hydrateAdventureNodeDraft,
  parseAdventureNodeHydrationResponse,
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
    data: { ...data, type, detailState: "detailed", act: 1 },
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
      const playerSeedSection = prompt.userMessage.split(
        "GM-ONLY OPERATIONAL SEED",
      )[0];
      expect(playerSeedSection).not.toContain(genNpc.data.wants);
    }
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
});
