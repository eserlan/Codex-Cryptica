import { describe, expect, it } from "vitest";
import { generateAdventureLocal } from "../public-adventure";
import { generateAdventureGraphTopology } from "./adventure-graph-generator";
import { syncSituationFromCanvas } from "./adventure-horizon-situation-projection";
import { validateAdventureGraph } from "./adventure-graph-validator";
import type { PublicGeneratorOutput } from "../public-generator-types";

const MOCK_ADVENTURE_OUTPUT: PublicGeneratorOutput = {
  // The fixture had drifted from the type: it predates `type`, `lore` and
  // `labels` becoming required, and nothing noticed because the file imported
  // `bun:test` and never ran.
  type: "adventure",
  lore: "",
  labels: [],
  title: "The Salt-Toll Affidavit",
  summary:
    "An exiled magistrate's missing confession must be seized before the audit.",
  content: `# The Salt-Toll Affidavit
*An exiled magistrate's missing confession must be seized.*

## Initial Situation
Foreign occupation enforcers have thrown an iron-clad curfew over the port city.

## Primary Objective & Pressure
Locate the missing salt-toll affidavit before midnight.

## Key Locations
- **The Weeping Salt-Bazaar**: A tiered marketplace.
  - **Role:** Primary zone of investigation.
  - **Relation:** Connects to courier.
  - **Leverage:** Bribe merchants.
  - **Dilemma:** Spend time or sacrifice stealth.
- **The Sunken Wharf**: A dilapidated district.
  - **Role:** Hiding place of courier.
  - **Relation:** Connected to Chancellor network.
  - **Leverage:** Exploit bell escape.
  - **Dilemma:** Risk rising tide or leave evidence.

## Important NPCs & Factions
- **Magistrate Varos**: Chief tax-inquisitor
  - **Relation:** Hunting the party
  - **Wants:** Recover affidavit.
  - **Secret:** Altered ledger himself.
  - **Leverage:** Fear of superiors.
  - **Dilemma:** Expose or blackmail.

## Threats & Antagonists
- Occupation's midnight audit clock ticks relentlessly.
- Inquisitorial hounds roam the alleys.

## Clues, Secrets & Discoveries
- A charred manifest fragment reveals the courier is hiding in the bell tower.
- A hidden marginal note proves the governor orchestrated the famine.

### Complications & Escalating Pressures
- Inner district gate sealed early.

### Rewards & Stakes
- Complete salt-toll affidavit.

### Possible Outcomes
- The affidavit is delivered to the resistance.
- The ledger is lost to the rising tide.

### Adventure Hooks
- The party's shipping house was seized.`,
  status: "active",
};

describe("generateAdventureGraphTopology", () => {
  it("generates an AdventureCanvasDocument with expected node types", () => {
    const fakeClock = { now: () => 1234567890 };
    const doc = generateAdventureGraphTopology(
      MOCK_ADVENTURE_OUTPUT,
      fakeClock,
    );

    expect(doc.id).toBe("adv-canvas-1234567890");
    expect(doc.createdAt).toBe("1970-01-15T06:56:07.890Z");
    expect(doc.updatedAt).toBe("1970-01-15T06:56:07.890Z");
    expect(doc.title).toBe("The Salt-Toll Affidavit");
    expect(doc.nodes.length).toBeGreaterThan(0);
    expect(doc.edges.length).toBeGreaterThan(0);

    const nodeTypes = new Set(doc.nodes.map((n) => n.type));
    expect(nodeTypes.has("situation")).toBe(true);
    expect(nodeTypes.has("location")).toBe(true);
    expect(nodeTypes.has("npc")).toBe(true);
    expect(nodeTypes.has("clue")).toBe(true);
    expect(nodeTypes.has("threat")).toBe(true);
    expect(nodeTypes.has("outcome")).toBe(true);
  });

  it("assigns spatial coordinates without overlapping origins", () => {
    const fakeClock = { now: () => 1234567890 };
    const doc = generateAdventureGraphTopology(
      MOCK_ADVENTURE_OUTPUT,
      fakeClock,
    );
    const locNodes = doc.nodes.filter((n) => n.type === "location");

    expect(locNodes.length).toBe(2);
    expect(locNodes[0].position.y).toBe(320);
    expect(locNodes[1].position.y).toBe(320);
    expect(locNodes[1].position.x).toBeGreaterThan(locNodes[0].position.x);
  });
});

describe("validateAdventureGraph", () => {
  it("returns no warnings for a fully connected document", () => {
    const fakeClock = { now: () => 1234567890 };
    const doc = generateAdventureGraphTopology(
      MOCK_ADVENTURE_OUTPUT,
      fakeClock,
    );
    const warnings = validateAdventureGraph(doc);

    expect(warnings.filter((w) => w.severity === "warning")).toHaveLength(0);
  });

  it("detects orphan nodes", () => {
    const fakeClock = { now: () => 1234567890 };
    const doc = generateAdventureGraphTopology(
      MOCK_ADVENTURE_OUTPUT,
      fakeClock,
    );
    doc.nodes.push({
      id: "node-orphan-1",
      type: "clue",
      position: { x: 999, y: 999 },
      data: { title: "Unconnected Clue", type: "clue" },
    });

    const warnings = validateAdventureGraph(doc);
    expect(warnings.some((w) => w.message.includes("Orphan Node"))).toBe(true);
  });

  it("detects unreachable outcomes, requires key-behind-lock cycles, and cut-vertex location bottlenecks", () => {
    const fakeClock = { now: () => 1234567890 };
    const doc = generateAdventureGraphTopology(
      MOCK_ADVENTURE_OUTPUT,
      fakeClock,
    );

    // 1. Disconnected outcome attached only to an isolated island
    doc.nodes.push(
      {
        id: "node-loc-island",
        type: "location",
        position: { x: 0, y: 0 },
        data: { title: "Isolated Island", type: "location" },
      },
      {
        id: "node-outcome-island",
        type: "outcome",
        position: { x: 0, y: 0 },
        data: { title: "Unreachable Ending", type: "outcome" },
      },
    );
    doc.edges.push({
      id: "edge-island-outcome",
      source: "node-loc-island",
      target: "node-outcome-island",
      type: "resolves_to",
    });

    // 2. Key-behind-lock cycle on requires edge: loc-1 holds clue-0 AND requires clue-0
    const loc1 = doc.nodes.find((n) => n.id === "node-loc-1")!;
    const clue0 = doc.nodes.find((n) => n.id === "node-clue-0")!;
    doc.edges = doc.edges.filter((e) => e.target !== clue0.id);
    doc.edges.push(
      {
        id: "edge-lock-holds",
        source: loc1.id,
        target: clue0.id,
        type: "holds_clue",
      },
      {
        id: "edge-lock-requires",
        source: loc1.id,
        target: clue0.id,
        type: "requires",
      },
    );

    const warnings = validateAdventureGraph(doc);
    expect(
      warnings.some(
        (w) =>
          w.nodeId === "node-outcome-island" &&
          w.message.includes("Unreachable Outcome"),
      ),
    ).toBe(true);
    expect(warnings.some((w) => w.message.includes("Key-Behind-Lock"))).toBe(
      true,
    );

    // 3. Cut-vertex bottleneck: situation -> loc-0 -> loc-1 -> outcome-0 (with no bypass)
    const chainDoc = {
      ...doc,
      nodes: [
        doc.nodes.find((n) => n.type === "situation")!,
        { ...doc.nodes.find((n) => n.id === "node-loc-0")! },
        { ...loc1 },
        { ...doc.nodes.find((n) => n.id === "node-outcome-0")! },
      ],
      edges: [
        {
          id: "e1",
          source: "node-situation",
          target: "node-loc-0",
          type: "leads_to" as const,
        },
        {
          id: "e2",
          source: "node-loc-0",
          target: "node-loc-1",
          type: "leads_to" as const,
        },
        {
          id: "e3",
          source: "node-loc-1",
          target: "node-outcome-0",
          type: "resolves_to" as const,
        },
      ],
    };
    const chainWarnings = validateAdventureGraph(chainDoc);
    expect(
      chainWarnings.some(
        (w) =>
          w.id.startsWith("warn-bottleneck-") &&
          w.message.includes("The Weeping Salt-Bazaar"),
      ),
    ).toBe(true);
  });

  it("does not emit false-positive bottleneck warnings when no outcome is reachable from the situation", () => {
    const fakeClock = { now: () => 1234567890 };
    const doc = generateAdventureGraphTopology(
      MOCK_ADVENTURE_OUTPUT,
      fakeClock,
    );
    const situation = doc.nodes.find((n) => n.type === "situation")!;
    const loc0 = doc.nodes.find((n) => n.id === "node-loc-0")!;
    const loc1 = doc.nodes.find((n) => n.id === "node-loc-1")!;
    const outcome0 = doc.nodes.find((n) => n.id === "node-outcome-0")!;

    const disconnectedMulti = {
      ...doc,
      nodes: [situation, loc0, loc1, outcome0],
      edges: [
        {
          id: "e1",
          source: situation.id,
          target: loc0.id,
          type: "leads_to" as const,
        },
      ],
    };
    const multiWarnings = validateAdventureGraph(disconnectedMulti);
    expect(multiWarnings.some((w) => w.id.startsWith("warn-bottleneck-"))).toBe(
      false,
    );
    expect(
      multiWarnings.some((w) => w.id.startsWith("warn-unreachable-outcome-")),
    ).toBe(true);

    const disconnectedSingle = {
      ...doc,
      nodes: [situation, loc0, outcome0],
      edges: [],
    };
    const singleWarnings = validateAdventureGraph(disconnectedSingle);
    expect(
      singleWarnings.some((w) => w.id.startsWith("warn-bottleneck-")),
    ).toBe(false);
    expect(
      singleWarnings.some((w) => w.id.startsWith("warn-unreachable-outcome-")),
    ).toBe(true);

    const connectedSingle = {
      ...disconnectedSingle,
      edges: [
        {
          id: "e-in",
          source: situation.id,
          target: loc0.id,
          type: "leads_to" as const,
        },
        {
          id: "e-out",
          source: loc0.id,
          target: outcome0.id,
          type: "resolves_to" as const,
        },
      ],
    };
    const connectedSingleWarnings = validateAdventureGraph(connectedSingle);
    expect(
      connectedSingleWarnings.some((w) =>
        w.message.includes("Single Bottleneck"),
      ),
    ).toBe(true);
  });
});

describe("semantic Adventure Canvas conversion (Phase 1)", () => {
  it("renders output.adventureGraph edges semantically instead of modulo wiring", () => {
    const output: PublicGeneratorOutput = {
      type: "note",
      kind: "adventure",
      title: "Sky-Dock Fracture",
      summary: "A broken sky-dock threatens the upper spire.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Cables snap across Sky-Dock Seven.\n\n**GM Note:** Vex cut them to cover the theft.",
        "## Primary Objective & Pressure",
        "Reach Spire Core before midnight.",
        "## Key Locations",
        "- **Sky-Dock Seven**: Swaying iron pier.\n  - **Set-Piece / Hazard:** Gale crosswinds.\n  - **Connections:** Spire Core\n  - **Leverage:** Winch controls.\n  - **Dilemma:** Save crew or hold the cable.",
        "- **Spire Core**: Glass apex chamber.\n  - **Set-Piece / Hazard:** Arcing coils.\n  - **Connections:** Sky-Dock Seven (Gated by: Core Cipher)\n  - **Leverage:** Stabilizer prism.\n  - **Dilemma:** Shatter prism or cede control.",
        "## Important NPCs & Factions",
        "- **Captain Vex**: Dock warden\n  - **Drive & Faction:** Hold the pier | Operates at Sky-Dock Seven | Opposes Guild Envoy Orin\n  - **Active Move:** Cuts the outer mooring lines.\n  - **Secret & Leverage:** Stole the Core Cipher.\n  - **Dilemma:** Expose Vex or strike a deal.",
        "- **Guild Envoy Orin**: Sky-guild negotiator\n  - **Drive & Faction:** Seize Spire Core | Operates at Spire Core | Opposes Captain Vex\n  - **Active Move:** Marches guards up the stair.\n  - **Secret & Leverage:** Forged the quarantine order.\n  - **Dilemma:** Back Orin or warn the dock.",
        "## Threats & Antagonists",
        "- **Boarding Skiffs**: Corsairs sweep Sky-Dock Seven.",
        "## Clues, Secrets & Discoveries",
        "- **Core Cipher**: Found at Sky-Dock Seven, opens Spire Core.",
      ].join("\n\n"),
      lore: [
        "### Hidden Truth & Midpoint Turn",
        "Vex and Orin staged the fracture together.\n\n**Midpoint Turn:** The tether snaps.",
        "### Escalation & Act Beats",
        "- **Beat 1**: Alarm -> Pier seals.",
        "### Climax Crucible",
        "- **Apex Standoff (Spire Core)**: Both sides clash. Dynamic Element: Lightning arcs. Stakes: Power grid.",
        "### Possible Outcomes",
        "- **Spire Saved**: The prism holds.",
      ].join("\n\n"),
      labels: ["adventure"],
      status: "active",
      adventureGraph: {
        nodes: [
          {
            id: "situation",
            kind: "situation",
            title: "Sky-Dock Fracture",
            act: 1,
            tier: "entry",
            detailState: "detailed",
          },
          {
            id: "loc-0",
            kind: "location",
            title: "Sky-Dock Seven",
            act: 1,
            tier: "entry",
            detailState: "detailed",
            isEntry: true,
          },
          {
            id: "loc-1",
            kind: "location",
            title: "Spire Core",
            act: 3,
            tier: "crucible",
            detailState: "detailed",
            gatedBy: "Core Cipher",
            isCrucible: true,
          },
          {
            id: "npc-0",
            kind: "npc",
            title: "Captain Vex",
            act: 1,
            tier: "entry",
            detailState: "detailed",
            agenda: "Hold the pier",
          },
          {
            id: "npc-1",
            kind: "npc",
            title: "Guild Envoy Orin",
            act: 3,
            tier: "core",
            detailState: "detailed",
            agenda: "Seize Spire Core",
          },
          {
            id: "clue-0",
            kind: "clue",
            title: "Core Cipher",
            act: 2,
            tier: "core",
            detailState: "detailed",
          },
          {
            id: "threat-0",
            kind: "threat",
            title: "Boarding Skiffs",
            act: 2,
            tier: "core",
            detailState: "detailed",
          },
          {
            id: "outcome-0",
            kind: "outcome",
            title: "Spire Saved",
            act: 3,
            tier: "crucible",
            detailState: "detailed",
          },
        ],
        edges: [
          {
            from: "situation",
            to: "loc-0",
            type: "leads_to",
            label: "starts at",
          },
          {
            from: "loc-0",
            to: "loc-1",
            type: "leads_to",
            label: "connects to",
          },
          {
            from: "loc-0",
            to: "npc-0",
            type: "leads_to",
            label: "operates at",
          },
          {
            from: "loc-1",
            to: "npc-1",
            type: "leads_to",
            label: "operates at",
          },
          { from: "npc-0", to: "npc-1", type: "opposes", label: "opposes" },
          {
            from: "loc-0",
            to: "clue-0",
            type: "holds_clue",
            label: "holds clue",
          },
          { from: "loc-1", to: "clue-0", type: "requires", label: "requires" },
          { from: "clue-0", to: "loc-1", type: "leads_to", label: "opens" },
          {
            from: "situation",
            to: "threat-0",
            type: "threatens",
            label: "threatens",
          },
          {
            from: "loc-1",
            to: "outcome-0",
            type: "resolves_to",
            label: "resolves to",
          },
        ],
      },
    };

    const doc = generateAdventureGraphTopology(output, { now: () => 42 });
    const sit = doc.nodes.find((n) => n.type === "situation")!;
    const dock = doc.nodes.find((n) => n.data.title === "Sky-Dock Seven")!;
    const spire = doc.nodes.find((n) => n.data.title === "Spire Core")!;
    const vex = doc.nodes.find((n) => n.data.title === "Captain Vex")!;
    const orin = doc.nodes.find((n) => n.data.title === "Guild Envoy Orin")!;
    const clue = doc.nodes.find((n) => n.type === "clue")!;

    // The read-aloud cold open stops before the GM note (#6081).
    expect(sit.data.coldOpen).toBe("Cables snap across Sky-Dock Seven.");
    expect(sit.data.hiddenTruth).toContain("staged the fracture");
    expect(dock.data.hazard).toBe("Gale crosswinds.");
    expect(dock.data.tier).toBe("entry");
    expect(spire.data.tier).toBe("crucible");
    expect(spire.data.detailState).toBe("detailed");
    expect(vex.data.tactic).toContain("Cuts the outer mooring lines.");
    expect(vex.data.agenda).toBe("Hold the pier");

    // Verify semantic edges (not modulo!)
    expect(
      doc.edges.some(
        (e) =>
          e.source === vex.id && e.target === orin.id && e.type === "opposes",
      ),
    ).toBe(true);
    expect(
      doc.edges.some(
        (e) =>
          e.source === spire.id &&
          e.target === clue.id &&
          e.type === "requires",
      ),
    ).toBe(true);
    expect(
      doc.edges.some(
        (e) =>
          e.source === dock.id &&
          e.target === spire.id &&
          e.type === "leads_to",
      ),
    ).toBe(true);
    // Situation should ONLY connect to entry dock, not directly to gated spire
    expect(
      doc.edges.some(
        (e) =>
          e.source === sit.id && e.target === spire.id && e.type === "leads_to",
      ),
    ).toBe(false);
  });

  it("suppresses key-behind-lock warnings when at least one requires key is reachable outside the lock", () => {
    const fakeClock = { now: () => 1234567890 };
    const doc = generateAdventureGraphTopology(
      MOCK_ADVENTURE_OUTPUT,
      fakeClock,
    );
    const loc0 = doc.nodes.find((n) => n.id === "node-loc-0")!;
    const loc1 = doc.nodes.find((n) => n.id === "node-loc-1")!;
    const npc0 = doc.nodes.find((n) => n.id === "node-npc-0")!;
    const clue0 = doc.nodes.find((n) => n.id === "node-clue-0")!;
    doc.edges.push(
      {
        id: "edge-loc0-npc0",
        source: loc0.id,
        target: npc0.id,
        type: "leads_to",
      },
      {
        id: "edge-loc1-req-npc0",
        source: loc1.id,
        target: npc0.id,
        type: "requires",
      },
      {
        id: "edge-loc1-holds-clue0",
        source: loc1.id,
        target: clue0.id,
        type: "holds_clue",
      },
      {
        id: "edge-loc1-req-clue0",
        source: loc1.id,
        target: clue0.id,
        type: "requires",
      },
    );

    const warnings = validateAdventureGraph(doc);
    expect(warnings.some((w) => w.message.includes("Key-Behind-Lock"))).toBe(
      false,
    );
  });

  it("propagates Horizon sketches, detailState, and adventureScenario metadata onto Canvas and emits info diagnostic", () => {
    const out = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "Short Arc (2-3 Sessions)",
      prepMode: "horizon",
    });
    const canvasDoc = generateAdventureGraphTopology(out, { now: () => 99 });

    expect(canvasDoc.metadata?.adventureScenario).toEqual(
      out.adventureScenario,
    );
    const horizonNodes = canvasDoc.nodes.filter(
      (n) => n.data.detailState === "horizon",
    );
    expect(horizonNodes.length).toBeGreaterThan(0);
    for (const hn of horizonNodes) {
      expect(hn.data.title).not.toContain("[Horizon");
      expect(hn.data.horizon?.hook).toBeTruthy();
      expect(hn.data.horizon?.stakes).toBeTruthy();
    }

    const warnings = validateAdventureGraph(canvasDoc);
    expect(
      warnings.some(
        (w) => w.id === "info-horizon-unexpanded" && w.severity === "info",
      ),
    ).toBe(true);
  });

  it("never materializes indented Horizon Hook/Stakes/Gate sub-bullets as standalone Canvas nodes and strips GM prose from unexpanded Horizon nodes", () => {
    const out = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "Campaign Arc (4+ Sessions)",
      prepMode: "horizon",
    });
    const canvasDoc = generateAdventureGraphTopology(out, { now: () => 105 });
    const horizonNodes = canvasDoc.nodes.filter(
      (n) => n.data.detailState === "horizon",
    );
    expect(horizonNodes.length).toBeGreaterThan(0);

    // No indented Hook / Stakes / Gate / Faction sub-bullet may become a standalone Canvas node
    expect(
      canvasDoc.nodes.some((n) =>
        /^(hook|stakes|gate|faction):?$/i.test(n.data.title.trim()),
      ),
    ).toBe(false);

    for (const hn of horizonNodes) {
      expect(hn.data.description).toBeUndefined();
      expect(hn.data.climaxSetPiece).toBeUndefined();
      expect(hn.data.hazard).toBeUndefined();
      expect(hn.data.leverage).toBeUndefined();
      expect(hn.data.dilemma).toBeUndefined();
      expect(hn.data.tactic).toBeUndefined();
      expect(hn.data.secret).toBeUndefined();
    }

    // Even when Markdown sections contain indented Hook/Stakes/Gate bullets under Clues/Threats/Outcomes,
    // only top-level column-0 bullets spawn nodes.
    const withSubBullets: PublicGeneratorOutput = {
      ...MOCK_ADVENTURE_OUTPUT,
      content: `${MOCK_ADVENTURE_OUTPUT.content}
- **[Horizon — Act 3] Vault Cipher**: Act 3 Horizon lead awaiting play expansion.
  - **Hook:** LEAK-HOOK-CANARY
  - **Stakes:** LEAK-STAKES-CANARY
  - **Gate:** LEAK-GATE-CANARY`,
      lore: `${MOCK_ADVENTURE_OUTPUT.lore ?? ""}`,
    };
    const subBulletDoc = generateAdventureGraphTopology(withSubBullets, {
      now: () => 106,
    });
    const serialized = JSON.stringify(subBulletDoc.nodes);
    expect(serialized).not.toContain("LEAK-HOOK-CANARY");
    expect(serialized).not.toContain("LEAK-STAKES-CANARY");
    expect(serialized).not.toContain("LEAK-GATE-CANARY");
  });

  it("reads ## GM Briefing, split **Secret:**/**Leverage:** bullets, and Discovery tables without creating table-row nodes (#6420)", () => {
    const output: PublicGeneratorOutput = {
      type: "note",
      kind: "adventure",
      title: "The Drowned Bell",
      summary: "Save the harbour before the final bell breaks.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Cold mist rolls across Ash Pier.",
        "## Primary Objective & Pressure",
        "Silence the submerged bell before dawn.\n\n| Clock | Value |\n|---|---|\n| Mode | Time |\n| Length | 3 stages |",
        "## Adventure Hooks",
        "- **Toll Debt**: The guild offered double coin.",
        "## GM Briefing",
        "**GM Note:** The harbourmaster cut the anchor chain.\n\n**Hidden Truth:** The bell summons a sleeping leviathan.\n\n**Villain Motive:** Reclaim his family's sunken cargo.\n\n**Midpoint Turn:** The inner chain snaps.",
        "## Key Locations",
        "- **Ash Pier**: A rotting wharf.",
        "## Important NPCs & Factions",
        "- **Captain Vex**: Harbourmaster\n  - **Drive & Faction:** Guard the pier | Operates at Ash Pier\n  - **Active Move:** Locks the chain winch.\n  - **Secret:** Cut the anchor chain himself.\n  - **Leverage:** Fears the salvage crew mutiny.\n  - **Dilemma:** Burn the pier or lose the cargo.",
        "## Threats & Antagonists",
        "- **Harbour Patrol**: Armed skiffs.",
        "## Clues, Secrets & Discoveries",
        "| Discovery | Found at | Opens |\n|---|---|---|\n| Brass Clapper | Ash Pier | Tide Vault |\n\n- **Brass Clapper**: Wrapped in salt-stained oilcloth.",
      ].join("\n\n"),
      lore: "### Possible Outcomes\n- **Bell Silenced**: The harbour holds.",
      labels: ["adventure"],
      status: "active",
    };

    const doc = generateAdventureGraphTopology(output, { now: () => 500 });
    const sit = doc.nodes.find((n) => n.type === "situation")!;
    const vex = doc.nodes.find((n) => n.data.title === "Captain Vex")!;
    const clues = doc.nodes.filter((n) => n.type === "clue");

    expect(sit.data.summary).toBe(
      "**Cold Open:** Cold mist rolls across Ash Pier.",
    );
    expect(sit.data.summary).not.toContain("cut the anchor chain");
    expect(sit.data.description).toBe(
      "Objective: Silence the submerged bell before dawn.",
    );
    expect(sit.data.hiddenTruth).toBe("The bell summons a sleeping leviathan.");
    expect(sit.data.villainMotive).toBe("Reclaim his family's sunken cargo.");
    expect(sit.data.midpointTurn).toBe("The inner chain snaps.");
    expect(vex.data.secret).toBe("Cut the anchor chain himself.");
    expect(vex.data.leverage).toBe("Fears the salvage crew mutiny.");
    expect(clues).toHaveLength(1);
    expect(clues[0]!.data.title).toBe("Brass Clapper");
  });

  it("preserves doc.summary across both legacy and new cold-open-only situation projections (#6420)", () => {
    const local = generateAdventureLocal({
      genre: "Classic Fantasy",
      scale: "One-Shot (Single Session)",
    });
    const scenarioDoc = structuredClone(local.adventureScenario!);
    scenarioDoc.lockedTruth.coldOpen = "Mist curls across the jetty.";
    scenarioDoc.lockedTruth.initialSituation =
      "The warden secretly sold the keys.";
    scenarioDoc.summary = "Original scenario summary.";

    const sitGraphNode = scenarioDoc.graph.nodes.find(
      (n) => n.kind === "situation",
    )!;
    const canvasMap = new Map([
      [
        sitGraphNode.id,
        {
          id: "node-situation",
          type: "situation" as const,
          position: { x: 0, y: 0 },
          data: {
            title: scenarioDoc.title,
            type: "situation" as const,
            summary: "**Cold Open:** Mist curls across the jetty.",
            coldOpen: "Mist curls across the jetty.",
            villainMotive: "Wants to buy back his dock.",
          },
        },
      ],
    ]);

    syncSituationFromCanvas(scenarioDoc, sitGraphNode, canvasMap);
    expect(scenarioDoc.summary).toBe("Original scenario summary.");
    expect(scenarioDoc.lockedTruth.villainMotive).toBe(
      "Wants to buy back his dock.",
    );
  });
});
