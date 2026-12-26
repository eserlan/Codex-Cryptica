import { describe, expect, it } from "bun:test";
import {
  AdventureJsonV1Schema,
  computeAdventureJsonHash,
  preflightAdventureJson,
  retrieveAdventureJsonContext,
  validateAdventureJson,
} from "../index";
import {
  compileAdventureJsonV1Sync,
  compileAdventureToJsonV1,
  MAX_COMPILER_DISCOVERIES,
  MAX_COMPILER_GRAPH_EDGES,
  MAX_COMPILER_INPUT_CHARS,
  MAX_COMPILER_INPUT_ENTRIES,
  MAX_SECRET_MATCHERS,
  MAX_SECRET_SOURCE_CHARS,
  type CompilableAdventureScenarioDocument,
  type CompilableCanvasInput,
  type CompilableLegacyMarkdownInput,
} from "./index";
import { ScopedIdAllocator } from "./id-allocator";
import { sanitizePackageSecrecy } from "./sanitize-secrecy";
import type { AdventureJsonV1 } from "../schema";

function makeFullScenario(): CompilableAdventureScenarioDocument {
  return {
    version: 1,
    prepMode: "full",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "One-Shot (Single Session)",
    tone: "Tense & Atmospheric",
    title: "The Drowned Bell of Oakhaven",
    summary:
      "Salt tides expose a sunken bell tower while rival factions race to claim its ledger.",
    throughline: "Unmask who flooded Oakhaven before the next spring tide.",
    lockedTruth: {
      coldOpen:
        "Lanterns bob across the flooded causeway as the drowned bell tolls underwater.",
      initialSituation:
        "A spring ebb has exposed the upper arches of the sunken bell tower.",
      primaryObjective:
        "Recover the harbourmaster's ledger from the tower before high tide.",
      hiddenTruth:
        "Harbourmaster Corvo deliberately opened the sea-wall sluices ten years ago to hide a smuggling debt.",
      midpointTurn:
        "At midnight the Ash Syndicate floods the lower vaults to erase the brass seal.",
      assets: [
        {
          name: "Harbourmaster's Copper Seal",
          status: "Secretly critical",
          place: "Drowned Bell Tower",
          heldBy: "Corvo Vance",
        },
      ],
    },
    locations: [
      {
        id: "loc-0",
        name: "Silt Landing",
        act: 1,
        tier: "entry",
        detailState: "detailed",
        isEntry: true,
        connectsTo: ["Drowned Bell Tower", "Sluice House"],
        description: "Rotting timber pilings jut out of ankle-deep black silt.",
        hazard: "Slick barnacle pilings threaten a fall into freezing brine.",
        leverage: "Dockhands know the safe low-tide plank path.",
        dilemma: "Pay the toll or risk crossing the unstable jetty.",
      },
      {
        id: "loc-1",
        name: "Sluice House",
        act: 2,
        tier: "core",
        detailState: "detailed",
        connectsTo: ["Silt Landing", "Drowned Bell Tower"],
        description: "A squat stone winch house humming with trapped sea wind.",
        hazard: "Corroded chain gears can snap under tension.",
        leverage: "The iron crank can drain the upper cellar for one hour.",
        dilemma: "Draining the tower floods the fishermen's huts below.",
      },
      {
        id: "loc-2",
        name: "Drowned Bell Tower",
        act: 3,
        tier: "crucible",
        detailState: "detailed",
        isCrucible: true,
        connectsTo: ["Sluice House", "Silt Landing"],
        gatedBy: "Brass Tide Key",
        description:
          "A tilted spire draped in kelp and bronze chains above a dark shaft.",
        hazard: "Rising surf surges through cracked lancet windows.",
        leverage: "The bell rope reaches straight into the flooded crypt.",
        dilemma:
          "Ring the bell to summon help or stay silent to evade syndicate divers.",
      },
    ],
    npcs: [
      {
        id: "npc-0",
        name: "Corvo Vance",
        act: 1,
        detailState: "detailed",
        operatesAt: "Silt Landing",
        opposes: "Captain Mirel",
        role: "Harbourmaster of Oakhaven",
        agenda: "Harbour Guild",
        tactic: "Delays diving crews with forged tide charts.",
        goal: "Destroy the ledger before anyone reads the tenth-year entry.",
        secret: "Corvo took Ash Syndicate gold to open the sea-wall sluices.",
        leverage: "Terrified of his niece learning his betrayal.",
        dilemma: "Burn the ledger now or save his niece trapped below.",
      },
      {
        id: "npc-1",
        name: "Captain Mirel",
        act: 2,
        detailState: "detailed",
        operatesAt: "Sluice House",
        opposes: "Corvo Vance",
        role: "Syndicate Salvage Captain",
        agenda: "Ash Syndicate",
        tactic: "Deploys grapple-divers at dusk.",
        goal: "Claim the copper seal and blackmail the town council.",
        secret: "She already possesses the spare sluice key.",
        leverage: "Short on lanterns and loyal divers.",
        dilemma: "Secure the seal or rescue her stranded lookout.",
      },
    ],
    threats: [
      {
        id: "threat-0",
        title: "Rising Solstice Surge",
        act: 1,
        detailState: "detailed",
        text: "The tide rises one storey every twenty minutes.",
        escalates: "Submerges the Sluice House winch room at midnight.",
        involves: ["Sluice House", "Drowned Bell Tower"],
      },
    ],
    discoveries: [
      {
        id: "clue-0",
        title: "Waterlogged Winch Tally",
        act: 1,
        detailState: "detailed",
        text: "Proves the sluices were unlocked from inside on the night of the storm.",
        foundAt: ["Silt Landing", "Sluice House"],
        opens: "Drowned Bell Tower",
        involves: ["Corvo Vance"],
      },
    ],
    escalationBeats: [
      {
        phase: "Act I Tide",
        act: 1,
        trigger: "Divers enter the silt basin",
        consequence: "Corvo orders the causeway lanterns extinguished.",
        involves: ["Corvo Vance", "Silt Landing"],
      },
    ],
    climaxSetPieces: [
      {
        id: "climax-0",
        title: "Reckoning in the Belfry",
        act: 3,
        detailState: "detailed",
        location: "Drowned Bell Tower",
        situation:
          "Water pours over the stone sill as Mirel and Corvo confront each other.",
        dynamicElements: "Swinging bronze bell and snapping winch chains.",
        stakes: "Whoever holds the ledger controls Oakhaven's future.",
        involves: ["Corvo Vance", "Captain Mirel"],
      },
    ],
    complications: [
      "Fog blankets the causeway, cutting lantern sightlines in half.",
    ],
    rewards: ["A salvaged salvage-charter worth 400 silver marks."],
    outcomes: [
      "Truth Exposed: The council arrests Corvo and rebuilds the sea-wall.",
      "Tide Claims All: The tower collapses into the deep trench.",
    ],
    hooks: ["Fishermen report a bronze bell ringing from beneath the waves."],
    graph: {
      nodes: [
        {
          id: "situation",
          kind: "situation",
          title: "The Drowned Bell of Oakhaven",
          act: 1,
          tier: "entry",
          detailState: "detailed",
        },
        {
          id: "loc-0",
          kind: "location",
          title: "Silt Landing",
          act: 1,
          tier: "entry",
          detailState: "detailed",
          isEntry: true,
        },
        {
          id: "loc-1",
          kind: "location",
          title: "Sluice House",
          act: 2,
          tier: "core",
          detailState: "detailed",
        },
        {
          id: "loc-2",
          kind: "location",
          title: "Drowned Bell Tower",
          act: 3,
          tier: "crucible",
          detailState: "detailed",
          isCrucible: true,
          gatedBy: "Brass Tide Key",
        },
      ],
      edges: [
        {
          from: "situation",
          to: "loc-0",
          type: "leads_to",
          label: "starts at",
        },
        { from: "loc-0", to: "loc-1", type: "leads_to", label: "connects to" },
        { from: "loc-1", to: "loc-2", type: "leads_to", label: "connects to" },
        { from: "loc-2", to: "loc-0", type: "leads_to", label: "connects to" },
      ],
    },
    playUpdates: [],
  };
}

function makeHorizonScenario(): CompilableAdventureScenarioDocument {
  const base = makeFullScenario();
  return {
    ...base,
    prepMode: "horizon",
    scale: "Short Arc (2-3 Sessions)",
    locations: [
      base.locations[0]!,
      {
        id: "loc-1",
        name: "Tide-Gate Cistern",
        act: 2,
        tier: "core",
        detailState: "horizon",
        connectsTo: ["Silt Landing", "Drowned Bell Tower"],
        gatedBy: "Harbour Guild Seal",
        description: "",
        horizon: {
          hook: "A locked cistern beneath the breakwater hums with muffled hammering.",
          stakes:
            "If the cistern collapses, the Ash Syndicate loses its smuggler tunnel.",
          gate: "Harbour Guild Seal",
          factionOwner: "Deepwater Smugglers",
        },
      },
      {
        ...base.locations[2]!,
        detailState: "horizon",
        description: "",
        horizon: {
          hook: "Lantern sparks flicker inside the sunken belfry at dead low tide.",
          stakes: "Whoever claims the sunken archive rewrites Oakhaven's debt.",
          gate: "Brass Tide Key",
          factionOwner: "Ash Syndicate",
        },
      },
    ],
    npcs: [
      base.npcs[0]!,
      {
        id: "npc-1",
        name: "Warden Selene",
        act: 3,
        detailState: "horizon",
        operatesAt: "Tide-Gate Cistern",
        role: "Vault Keeper",
        horizon: {
          hook: "An armoured diver guarding the eastern bulkhead.",
          stakes: "Selene holds the second copy of the town debt ledger.",
          factionOwner: "Deepwater Smugglers",
        },
      },
    ],
    discoveries: [
      base.discoveries[0]!,
      {
        id: "clue-1",
        title: "Chalked Tide Marks",
        act: 2,
        detailState: "horizon",
        text: "",
        foundAt: ["Tide-Gate Cistern"],
        opens: "Drowned Bell Tower",
        involves: [],
        horizon: {
          hook: "Fresh chalk tally marks line the cistern arch.",
          stakes:
            "Reveals the exact midnight slack-water window into the belfry.",
        },
      },
    ],
    climaxSetPieces: [
      {
        ...base.climaxSetPieces[0]!,
        detailState: "horizon",
        horizon: {
          hook: "The belfry trembles as the final tide surge begins.",
          stakes: "Decides whether the ledger surfaces or sinks forever.",
        },
      },
    ],
  };
}

describe("compileAdventureToJsonV1", () => {
  it("compiles a Phase 2 full scenario into a validated, hash-deterministic AdventureJsonV1 package", async () => {
    const scenario = makeFullScenario();

    const first = await compileAdventureToJsonV1(scenario, {
      author: "Codex Tester",
      systemName: "System-Agnostic TTRPG",
    });
    const second = await compileAdventureToJsonV1(scenario, {
      author: "Codex Tester",
      systemName: "System-Agnostic TTRPG",
    });
    const syncResult = compileAdventureJsonV1Sync(scenario, {
      author: "Codex Tester",
      systemName: "System-Agnostic TTRPG",
    });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(syncResult.ok).toBe(true);
    if (!first.ok || !second.ok || !syncResult.ok) return;

    expect(first.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.hash).toBe(second.hash);
    expect(first.canonicalJson).toBe(second.canonicalJson);
    expect(syncResult.package).toEqual(first.package);
    expect(await computeAdventureJsonHash(first.package)).toBe(first.hash);

    expect(AdventureJsonV1Schema.safeParse(first.package).success).toBe(true);
    expect(validateAdventureJson(first.package).ok).toBe(true);
    expect(first.preflight.status).toBe("valid");
    expect(preflightAdventureJson(JSON.stringify(first.package)).status).toBe(
      "valid",
    );

    // Scenes[0] is the opening scene and cycles have no mandatory dead-end loops
    expect(first.package.scenes.length).toBeGreaterThanOrEqual(4);
    expect(first.package.scenes[0]!.id).toContain("scene-");
    expect(first.package.scenes[0]!.locationId).toBe(
      first.package.locations[0]!.id,
    );

    // Secretly critical item is redacted in player-visible summary
    const copperSeal = first.package.items.find((i) =>
      i.name.includes("Copper Seal"),
    );
    expect(copperSeal).toBeTruthy();
    expect(copperSeal!.summary.toLowerCase()).not.toContain(
      "secretly critical",
    );
    expect(copperSeal!.fieldVisibility?.description).toBe("gm-only");

    // Secrets & retrieval surface GM context while keeping playerSafe clean
    const retrieval = retrieveAdventureJsonContext(first.package, {
      sceneId: first.package.scenes[0]!.id,
    });
    const playerText = retrieval.playerSafe.map((e) => e.text).join("\n");
    const gmText = retrieval.gmOnly.map((e) => e.text).join("\n");
    expect(playerText).not.toContain(scenario.lockedTruth.hiddenTruth);
    expect(playerText).not.toContain(scenario.lockedTruth.midpointTurn);
    expect(playerText).not.toContain(scenario.npcs[0]!.secret!);
    expect(gmText).toContain(scenario.lockedTruth.hiddenTruth);
  });

  it("compiles Horizon scenarios cleanly without inventing prose or dangling references", async () => {
    const horizonScenario = makeHorizonScenario();
    const result = await compileAdventureToJsonV1(horizonScenario);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(validateAdventureJson(result.package).ok).toBe(true);
    expect(result.preflight.status).toBe("valid");

    const horizonNotices = result.package.unresolved.filter(
      (u) => u.code === "HORIZON_NODE_UNEXPANDED",
    );
    expect(horizonNotices.length).toBeGreaterThanOrEqual(3);

    const cistern = result.package.locations.find(
      (l) => l.name === "Tide-Gate Cistern",
    );
    expect(cistern?.epistemicStatus).toBe("inferred");
    expect(cistern?.summary).not.toContain("smuggler tunnel");

    const retrieval = retrieveAdventureJsonContext(result.package, {
      sceneId: result.package.scenes[0]!.id,
    });
    const playerText = retrieval.playerSafe.map((e) => e.text).join("\n");
    expect(playerText).not.toContain("smuggler tunnel");
    expect(playerText).not.toContain("rewrites Oakhaven's debt");
  });

  it("falls back to Phase 1 markdown + adventureGraph and markdown-only drafts", async () => {
    const markdownWithGraph: CompilableLegacyMarkdownInput = {
      title: "Vault of the Glass Choir",
      summary: "An ancient conservatory sinks beneath frozen marshland.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Frost cracks across the drowned nave as chimes sound below. Water spills through broken stained glass.",
        "",
        "## Primary Objective & Pressure",
        "Silence the resonant choir organ before the ice shelf collapses.",
        "",
        "## Key Locations",
        "- **Frozen Cloister**: Ice-rimed arches overlooking the flooded nave.\n  - **Set-Piece / Hazard:** Thin ice sheets over deep water.\n  - **Connections:** Choir Organ Hall\n  - **Leverage:** Loose bell-pulls hang along the gallery.\n  - **Dilemma:** Cut the ropes for climbing or keep the alarm silent.",
        "- **Choir Organ Hall**: Bronze pipes rise through frozen mist.\n  - **Set-Piece / Hazard:** Deafening harmonic blasts.\n  - **Connections:** Frozen Cloister\n  - **Leverage:** Steam valves sit behind the altar.\n  - **Dilemma:** Shatter the pipes or preserve the guild's relic.",
        "",
        "## Important NPCs & Factions",
        "- **Cantor Vael**: Blind archivist of the choir.\n  - **Drive & Faction:** Glasswright Guild | Operates at Frozen Cloister | Opposes Warden Orla\n  - **Active Move:** Seeks to seal the nave doors.\n  - **Secret & Leverage:** Vael hid the master tuning fork inside his staff. | Leverage: Needs escorts through the ice.\n  - **Dilemma:** Save the scores or save the trapped apprentices.",
        "- **Warden Orla**: Ice-breaker captain.\n  - **Drive & Faction:** Salvage Company | Operates at Choir Organ Hall | Opposes Cantor Vael\n  - **Active Move:** Prepares blasting charges.\n  - **Secret & Leverage:** Works for a rival city patron. | Leverage: Lacks dry fuses.",
        "",
        "## Threats & Antagonists",
        "- **Harmonic Quake**: Every chime fractures the ice ceiling further.",
        "",
        "## Clues, Secrets & Discoveries",
        "- **Cracked Tuning Sheet**: Shows the organ responds to cold iron rather than bronze.",
      ].join("\n"),
      lore: [
        "### Hidden Truth & Midpoint Turn",
        "The choir organ was built to imprison a dormant leviathan beneath the marsh.\n\n**Midpoint Turn:** Orla's charges awaken the leviathan's pulse.",
        "",
        "### Escalation & Act Beats",
        "- **Act I**: Ice cracks across the cloister -> Apprentices trapped on the gallery.",
        "",
        "### Climax Crucible",
        "- **Crucible (Choir Organ Hall)**: Water surges as the pipes roar. Dynamic Element: Collapsing gallery rafters. Stakes: Floods the entire valley if unstopped.",
        "",
        "### Complications & Escalating Pressures",
        "- Freezing spray numbs ungloved hands.",
        "",
        "### Rewards & Stakes",
        "- Undamaged guild tuning forks worth 300 crowns.",
        "",
        "### Possible Outcomes",
        "- **Organ Silenced**: The ice holds and the apprentices escape.",
        "- **Vault Flooded**: The leviathan stirs beneath the valley.",
        "",
        "### Adventure Hooks",
        "- Choir bells ring underwater every winter solstice.",
      ].join("\n"),
      adventureGraph: {
        nodes: [
          {
            id: "situation",
            kind: "situation",
            title: "Vault of the Glass Choir",
            act: 1,
            tier: "entry",
            detailState: "detailed",
          },
          {
            id: "loc-0",
            kind: "location",
            title: "Frozen Cloister",
            act: 1,
            tier: "entry",
            detailState: "detailed",
            isEntry: true,
          },
          {
            id: "loc-1",
            kind: "location",
            title: "Choir Organ Hall",
            act: 3,
            tier: "crucible",
            detailState: "detailed",
            isCrucible: true,
          },
        ],
        edges: [
          { from: "situation", to: "loc-0", type: "leads_to" },
          { from: "loc-0", to: "loc-1", type: "leads_to" },
        ],
      },
    };

    const withGraph = await compileAdventureToJsonV1(markdownWithGraph);
    expect(withGraph.ok).toBe(true);
    if (!withGraph.ok) return;
    expect(validateAdventureJson(withGraph.package).ok).toBe(true);
    expect(withGraph.preflight.status).toBe("valid");
    expect(withGraph.package.locations.length).toBeGreaterThanOrEqual(2);
    expect(withGraph.package.actors.length).toBeGreaterThanOrEqual(2);
    expect(
      withGraph.package.secrets.some((s) => s.text.includes("leviathan")),
    ).toBe(true);

    const markdownOnly: CompilableLegacyMarkdownInput = {
      title: markdownWithGraph.title,
      summary: markdownWithGraph.summary,
      content: markdownWithGraph.content,
      lore: markdownWithGraph.lore,
    };
    const withoutGraph = await compileAdventureToJsonV1(markdownOnly);
    expect(withoutGraph.ok).toBe(true);
    if (!withoutGraph.ok) return;
    expect(validateAdventureJson(withoutGraph.package).ok).toBe(true);
    expect(withoutGraph.preflight.status).toBe("valid");
  });

  it("handles disconnected Canvas clusters via UNKNOWN_SCENE_PROGRESSION and broken references via UNRESOLVED_LINK_TARGET without inventing branches", async () => {
    const canvas: CompilableCanvasInput = {
      name: "Edited Sanctuary Canvas",
      nodes: [
        {
          id: "sit-1",
          type: "situation",
          data: {
            title: "Broken Gate Crisis",
            summary: "Smoke rises from the outer gatehouse.",
            description: "Find the missing magistrate inside the keep.",
            hiddenTruth: "The magistrate staged his own abduction.",
          },
        },
        {
          id: "loc-entry",
          type: "location",
          data: {
            title: "Outer Gatehouse",
            act: 1,
            tier: "entry",
            isEntry: true,
            description: "Shattered oak doors swing over charred cobbles.",
            connectsTo: ["Nonexistent Vault"],
          },
        },
        {
          id: "loc-orphan",
          type: "location",
          data: {
            title: "Isolated Crypt",
            act: 1,
            tier: "core",
            description: "An unlinked vault deep beneath the hill.",
          },
        },
      ],
      edges: [
        { id: "e1", source: "sit-1", target: "loc-entry", type: "leads_to" },
      ],
    };

    const result = await compileAdventureToJsonV1({ canvas });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(validateAdventureJson(result.package).ok).toBe(true);
    expect(result.preflight.status).toBe("valid");
    const openingBranches = result.package.scenes[0]?.branches ?? [];
    expect(openingBranches.length).toBe(1);
    expect(
      result.package.scenes.find((s) => s.title === "Isolated Crypt")?.id,
    ).toBeDefined();
    const orphanScene = result.package.scenes.find(
      (s) => s.title === "Isolated Crypt",
    )!;
    expect(
      openingBranches.some((b) => b.targetSceneId === orphanScene.id),
    ).toBe(false);
    expect(
      result.package.unresolved.some(
        (u) =>
          u.code === "UNKNOWN_SCENE_PROGRESSION" &&
          u.relatedEntityId === orphanScene.id,
      ),
    ).toBe(true);
    expect(
      result.package.unresolved.some(
        (u) => u.code === "UNRESOLVED_LINK_TARGET",
      ),
    ).toBe(true);
  });

  it("leads a clue that opens a locked route to the far end of that route (#6438)", () => {
    const leadOf = (opens: string) => {
      const scenario = makeFullScenario();
      scenario.discoveries[0]!.opens = opens;
      const result = compileAdventureJsonV1Sync(scenario, {});
      if (!result.ok) throw new Error("did not compile");
      const { clues, locations, unresolved } = result.package;
      const lead = clues[0]!.leadTargetId;
      return {
        name: locations.find((l) => l.id === lead)?.name,
        missing: unresolved.filter((u) => u.context?.includes("leadTargetId")),
      };
    };
    expect(leadOf("Silt Landing ↔ Drowned Bell Tower")).toEqual({
      name: "Drowned Bell Tower",
      missing: [],
    });
    // A route to a place that does not exist is still reported.
    const broken = leadOf("Silt Landing ↔ Ghost Watchtower");
    expect(broken.name).toBeUndefined();
    expect(broken.missing).toHaveLength(1);
  });

  it("scrubs hidden-truth phrases echoed in threat descriptions from player-visible encounter context", async () => {
    const scenario = makeFullScenario();
    const secretPhrase = scenario.lockedTruth.hiddenTruth.trim();
    scenario.threats.push({
      id: "threat-echo",
      title: "Drowned Bell Patrol",
      act: 1,
      detailState: "detailed",
      text: `Armored wardens guard the causeway. ${secretPhrase}`,
      involves: ["Silt Landing"],
    });

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const threatEnc = compiled.package.encounters.find(
      (e) => e.title === "Drowned Bell Patrol",
    );
    expect(threatEnc).toBeDefined();
    expect(threatEnc!.description).not.toContain(secretPhrase);

    for (const scene of compiled.package.scenes) {
      const ctx = retrieveAdventureJsonContext(compiled.package, {
        sceneId: scene.id,
      });
      expect(ctx.playerSafe).not.toContain(secretPhrase);
    }
  });

  it("rejects oversized graphs exceeding compiler resource bounds before synchronous traversal", async () => {
    const tooManyEdges = Array.from(
      { length: MAX_COMPILER_GRAPH_EDGES + 1 },
      (_, idx) => ({
        id: `e-${idx}`,
        source: "sit-1",
        target: "loc-1",
        type: "leads_to",
      }),
    );
    const result = await compileAdventureToJsonV1({
      canvas: {
        name: "Oversized Canvas",
        nodes: [{ id: "sit-1", type: "situation", data: { title: "Huge" } }],
        edges: tooManyEdges,
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("validation-failed");
      expect(result.errors[0]?.message).toContain("edge count");
    }
  });

  it("returns structured failure on empty or invalid input without throwing", async () => {
    const emptyRes = await compileAdventureToJsonV1({
      title: "",
      content: "",
      lore: "",
    });
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.reason).toBe("empty-adventure-input");
      expect(emptyRes.preflight.status).toBe("invalid");
    }

    const badVersion = await compileAdventureToJsonV1(makeFullScenario(), {
      version: "invalid-semver",
    });
    expect(badVersion.ok).toBe(false);
    if (!badVersion.ok) {
      expect(badVersion.reason).toBe("validation-failed");
      expect(badVersion.errors.length).toBeGreaterThan(0);
    }

    const malformedCanvasMeta = await compileAdventureToJsonV1({
      canvas: {
        name: "Corrupt Metadata Canvas",
        metadata: {
          adventureScenario: {
            title: "Broken",
            locations: [],
            lockedTruth: null,
            graph: {},
          },
        },
        nodes: [],
        edges: [],
      },
    });
    expect(malformedCanvasMeta.ok).toBe(false);
    if (!malformedCanvasMeta.ok) {
      expect(malformedCanvasMeta.reason).toBe("empty-adventure-input");
    }

    const nullMemberCanvasMeta = await compileAdventureToJsonV1({
      canvas: {
        name: "Null Collection Member Canvas",
        metadata: {
          adventureScenario: {
            ...makeFullScenario(),
            locations: [
              null as unknown as CompilableAdventureScenarioDocument["locations"][number],
            ],
          },
        },
        nodes: [],
        edges: [],
      },
    });
    expect(nullMemberCanvasMeta.ok).toBe(false);

    const nullMemberScenario = await compileAdventureToJsonV1({
      scenario: {
        ...makeFullScenario(),
        locations: [
          null as unknown as CompilableAdventureScenarioDocument["locations"][number],
        ],
      },
    });
    expect(nullMemberScenario.ok).toBe(false);
    if (!nullMemberScenario.ok) {
      expect(nullMemberScenario.reason).toBe("validation-failed");
    }

    const nullCanvasNode = await compileAdventureToJsonV1({
      canvas: {
        name: "Null Canvas Node",
        nodes: [null as unknown as CompilableCanvasInput["nodes"][number]],
        edges: [],
      },
    });
    expect(nullCanvasNode.ok).toBe(false);
    if (!nullCanvasNode.ok) {
      expect(nullCanvasNode.reason).toBe("validation-failed");
    }
  });

  it("merges edited and newly added Canvas nodes of all supported kinds into scenario collections and graph", async () => {
    const scenario = makeFullScenario();
    const canvas: CompilableCanvasInput = {
      name: scenario.title,
      metadata: { adventureScenario: scenario },
      nodes: [
        {
          id: "node-situation",
          type: "situation",
          data: {
            type: "situation",
            title: "The Drowned Bell (Canvas Revised)",
            description:
              "Objective: Reclaim the copper seal before flood peak.",
            hiddenTruth: "Corvo framed the diver guild.",
          },
        },
        {
          id: "node-loc-0",
          type: "location",
          data: {
            type: "location",
            title: "Silt Landing Revised",
            description: "Salt-crusted jetty lashed by gale-force spray.",
            isEntry: true,
          },
        },
        {
          id: "loc-canvas-new",
          type: "location",
          data: {
            type: "location",
            title: "Tide-Gate Vault",
            act: 2,
            description: "Flooded stone chamber beneath the outer seawall.",
          },
        },
        {
          id: "node-npc-0",
          type: "npc",
          data: {
            type: "npc",
            title: "Corvo Vance",
            role: "Disgraced Harbourmaster",
            wants: "Burn the Vault Ledger",
            secret: "Hid the spare key inside the buoy bell.",
          },
        },
        {
          id: "npc-canvas-new",
          type: "npc",
          data: {
            type: "npc",
            title: "Lantern-Keeper Mara",
            role: "Breakwater Lookout",
            wants: "Protect the fishing quarter",
          },
        },
        {
          id: "node-clue-0",
          type: "clue",
          data: {
            type: "clue",
            title: "Waterlogged Winch Tally",
            description: "Margin marks list bribes paid to the Silt Watch.",
          },
        },
        {
          id: "clue-canvas-new",
          type: "clue",
          data: {
            type: "clue",
            title: "Barnacled Brass Cipher",
            description: "Unlocks the inner vault wheel combination.",
          },
        },
        {
          id: "threat-canvas-new",
          type: "threat",
          data: {
            type: "threat",
            title: "Drowned Leviathan Eel",
            description:
              "Circles the pilings at slack water. Escalates: Breaches the sluice gate.",
          },
        },
        {
          id: "node-outcome-0",
          type: "outcome",
          data: {
            type: "outcome",
            title: "Bell Raised",
            description: "Townspeople salvage the seal and oust the syndicate.",
          },
        },
        {
          id: "outcome-canvas-new",
          type: "outcome",
          data: {
            type: "outcome",
            title: "Salt Vault Sealed",
            description: "Both factions retreat as the tide seals the vault.",
          },
        },
      ],
      edges: [
        { source: "node-situation", target: "node-loc-0", type: "leads_to" },
        { source: "node-loc-0", target: "loc-canvas-new", type: "leads_to" },
        {
          source: "loc-canvas-new",
          target: "clue-canvas-new",
          type: "holds_clue",
        },
        { source: "node-loc-2", target: "clue-canvas-new", type: "requires" },
        {
          source: "npc-canvas-new",
          target: "loc-canvas-new",
          type: "leads_to",
        },
        {
          source: "threat-canvas-new",
          target: "loc-canvas-new",
          type: "threatens",
        },
      ],
    };

    const compiled = await compileAdventureToJsonV1({ canvas });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    expect(compiled.package.title).toBe("The Drowned Bell (Canvas Revised)");
    expect(
      compiled.package.locations.some((l) => l.name === "Tide-Gate Vault"),
    ).toBe(true);
    expect(
      compiled.package.actors.some((a) => a.name === "Lantern-Keeper Mara"),
    ).toBe(true);

    const editedClue = compiled.package.clues.find(
      (c) => c.text === "Waterlogged Winch Tally",
    );
    expect(editedClue?.reveals).toContain("bribes paid to the Silt Watch");

    const addedClue = compiled.package.clues.find(
      (c) => c.text === "Barnacled Brass Cipher",
    );
    expect(addedClue).toBeDefined();
    expect(addedClue!.reveals).toContain("inner vault wheel combination");
    expect(addedClue!.placedLocationId).toBeDefined();
    expect(addedClue!.leadTargetId).toBeDefined();

    const addedThreat = compiled.package.encounters.find(
      (e) => e.title === "Drowned Leviathan Eel",
    );
    expect(addedThreat).toBeDefined();
    expect(addedThreat!.conditions).toContain(
      "Escalation: Breaches the sluice gate.",
    );
    expect(addedThreat!.locationId).toBeDefined();

    expect(
      compiled.package.endings.some((e) => e.title === "Bell Raised"),
    ).toBe(true);
    expect(
      compiled.package.endings.some((e) => e.title === "Salt Vault Sealed"),
    ).toBe(true);
  });

  it("scrubs short (< 12 char) GM-only secrets verbatim from opening readAloud and player-visible fields", async () => {
    const scenario = makeFullScenario();
    const shortTruth = "He lies.";
    const shortNpcSecret = "Bribed";
    scenario.lockedTruth.hiddenTruth = shortTruth;
    scenario.lockedTruth.coldOpen = `Lanterns flicker over the harbour. ${shortTruth} ${shortNpcSecret} guards watch the pier.`;
    scenario.npcs[0] = {
      ...scenario.npcs[0]!,
      secret: shortNpcSecret,
    };

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const openingScene = compiled.package.scenes[0];
    const readAloudText = Array.isArray(openingScene?.readAloud)
      ? openingScene.readAloud.join(" ")
      : (openingScene?.readAloud ?? "");
    expect(readAloudText.toLowerCase()).not.toContain(shortTruth.toLowerCase());
    expect(readAloudText.toLowerCase()).not.toContain(
      shortNpcSecret.toLowerCase(),
    );

    for (const scene of compiled.package.scenes) {
      const ctx = retrieveAdventureJsonContext(compiled.package, {
        sceneId: scene.id,
      });
      const blob = JSON.stringify(ctx.playerSafe).toLowerCase();
      expect(blob).not.toContain(shortTruth.toLowerCase());
      expect(blob).not.toContain(shortNpcSecret.toLowerCase());
    }

    expect(
      compiled.package.secrets.some((s) => s.text.includes(shortTruth)),
    ).toBe(true);
  });

  it("enforces discovery bounds early and allocates duplicate IDs in O(1) time", async () => {
    const scenario = makeFullScenario();
    scenario.discoveries = Array.from(
      { length: MAX_COMPILER_DISCOVERIES + 1 },
      (_, idx) => ({
        id: `clue-dup-${idx}`,
        title: "Identical Clue Title",
        act: 1,
        detailState: "detailed",
        text: `Clue body ${idx}`,
        foundAt: ["Silt Landing"],
        opens: "",
        involves: [],
      }),
    );

    const bounded = await compileAdventureToJsonV1(scenario);
    expect(bounded.ok).toBe(false);
    if (!bounded.ok) {
      expect(bounded.reason).toBe("validation-failed");
      expect(bounded.errors[0]?.message).toContain("discoveries");
    }

    const alloc = new ScopedIdAllocator();
    const allocated = new Set<string>();
    const startedAt = performance.now();
    for (let i = 0; i < 10_000; i += 1) {
      allocated.add(alloc.allocate("clue", "Identical Clue Title"));
    }
    const elapsedMs = performance.now() - startedAt;
    expect(allocated.size).toBe(10_000);
    expect(elapsedMs).toBeLessThan(200);
  });

  it("applies authoritative live Canvas deletions (including empty nodes/edges) without resurrecting base records", async () => {
    const scenario = makeFullScenario();
    const keepSit = scenario.graph.nodes.find((n) => n.kind === "situation")!;
    const keepLoc = scenario.locations[0]!;
    const partialLiveCanvas: CompilableCanvasInput = {
      name: scenario.title,
      isLiveSnapshot: true,
      metadata: { adventureScenario: scenario },
      nodes: [
        {
          id: "node-situation",
          type: "situation",
          data: { title: keepSit.title },
        },
        {
          id: `node-${keepLoc.id}`,
          type: "location",
          data: {
            title: keepLoc.name,
            description: keepLoc.description,
            isEntry: true,
          },
        },
      ],
      edges: [],
    };

    const partialResult = await compileAdventureToJsonV1({
      canvas: partialLiveCanvas,
    });
    expect(partialResult.ok).toBe(true);
    if (!partialResult.ok) return;

    expect(partialResult.package.locations.map((l) => l.name)).toEqual([
      keepLoc.name,
    ]);
    expect(
      partialResult.package.locations[0]?.connectedLocationIds,
    ).toBeUndefined();
    expect(partialResult.package.actors).toEqual([]);
    expect(partialResult.package.clues).toEqual([]);
    expect(partialResult.package.encounters).toEqual([]);
    expect(partialResult.package.endings).toEqual([]);

    const clearedLiveCanvas: CompilableCanvasInput = {
      name: scenario.title,
      isLiveSnapshot: true,
      metadata: { adventureScenario: scenario },
      nodes: [],
      edges: [],
    };
    const clearedResult = await compileAdventureToJsonV1({
      canvas: clearedLiveCanvas,
    });
    expect(clearedResult.ok).toBe(true);
    if (!clearedResult.ok) return;

    expect(clearedResult.package.locations).toEqual([]);
    expect(clearedResult.package.actors).toEqual([]);
    expect(clearedResult.package.clues).toEqual([]);
    expect(clearedResult.package.encounters).toEqual([]);
    expect(clearedResult.package.endings).toEqual([]);
    expect(clearedResult.package.scenes).toHaveLength(1);
  });

  it("records UNRESOLVED_LINK_TARGET for missing clue, threat, climax, and escalation targets while preserving resolved ones", async () => {
    const scenario = makeFullScenario();
    const validLoc = scenario.locations[1]!.name;
    const validNpc = scenario.npcs[0]!.name;

    scenario.discoveries.push({
      id: "clue-partial-missing",
      title: "Cracked Cipher Ledger",
      act: 1,
      detailState: "detailed",
      text: "Lists hidden harbour bribes.",
      foundAt: [validLoc, "Ghost Watchtower"],
      opens: validLoc,
      involves: [validNpc, "Phantom Clerk"],
    });
    scenario.threats.push({
      id: "threat-partial-missing",
      title: "Dockside Ambush",
      act: 1,
      detailState: "detailed",
      text: "Crossbowmen wait on the catwalk.",
      involves: [validNpc, "Deleted Assassin"],
    });
    scenario.climaxSetPieces = [
      {
        id: "climax-missing-target",
        title: "Breakwater Reckoning",
        act: 3,
        detailState: "detailed",
        location: "Sunken Nonexistent Citadel",
        situation: "Water pours across the seawall.",
        dynamicElements: "Broken sluice chains swing across the arch.",
        stakes: "The entire harbour collapses if the seal breaks.",
        involves: [validNpc, "Missing Commodore"],
      },
    ];
    scenario.escalationBeats.push({
      phase: "Act 2",
      trigger: "The tide bell strikes midnight.",
      consequence: "Conspirators burn the quay.",
      involves: [validNpc, "Forgotten Smuggler"],
    });

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const clue = compiled.package.clues.find(
      (c) => c.text === "Cracked Cipher Ledger",
    )!;
    expect(clue.placedLocationId).toBeDefined();
    expect(clue.placedActorId).toBeDefined();
    expect(clue.placedSceneId).not.toBe(compiled.package.scenes[0]?.id);

    const threatEnc = compiled.package.encounters.find(
      (e) => e.title === "Dockside Ambush",
    )!;
    expect(threatEnc.actorIds?.length).toBe(1);

    const climaxEnc = compiled.package.encounters.find(
      (e) => e.title === "Breakwater Reckoning",
    )!;
    expect(climaxEnc.locationId).toBeUndefined();
    expect(climaxEnc.actorIds?.length).toBe(1);

    const escalationSecret = compiled.package.secrets.find((s) =>
      s.text.includes("The tide bell strikes midnight."),
    )!;
    expect(escalationSecret.relatedEntityIds.length).toBeGreaterThanOrEqual(2);

    const linkNotices = compiled.package.unresolved.filter(
      (u) => u.code === "UNRESOLVED_LINK_TARGET",
    );
    const messages = linkNotices.map((u) => u.message);
    for (const missing of [
      "Ghost Watchtower",
      "Phantom Clerk",
      "Deleted Assassin",
      "Sunken Nonexistent Citadel",
      "Missing Commodore",
      "Forgotten Smuggler",
    ]) {
      expect(messages.some((m) => m.includes(missing))).toBe(true);
    }
  });

  it("preserves scrubbed scenario.throughline in premise.theme and discards emptied secret theme entries before player retrieval", async () => {
    const cleanScenario = makeFullScenario();
    const cleanCompiled = await compileAdventureToJsonV1(cleanScenario);
    expect(cleanCompiled.ok).toBe(true);
    if (!cleanCompiled.ok) return;
    expect(cleanCompiled.package.premise.theme).toContain(
      cleanScenario.throughline,
    );

    const leakedScenario = makeFullScenario();
    const secretPhrase = leakedScenario.lockedTruth.hiddenTruth.trim();
    leakedScenario.throughline = secretPhrase;
    leakedScenario.genre = `Harbour Noir — ${secretPhrase}`;

    const compiled = await compileAdventureToJsonV1(leakedScenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    expect(compiled.package.premise.theme).not.toContain(secretPhrase);
    expect(
      compiled.package.premise.theme?.every(
        (entry) =>
          entry.trim().length > 0 &&
          !entry.toLowerCase().includes(secretPhrase.toLowerCase()),
      ),
    ).toBe(true);

    const ctx = retrieveAdventureJsonContext(compiled.package, {
      sceneId: compiled.package.scenes[0]!.id,
    });
    expect(JSON.stringify(ctx.playerSafe).toLowerCase()).not.toContain(
      secretPhrase.toLowerCase(),
    );
  });

  it("compiles a near-cap Canvas (250 clues and 4,000 edges) efficiently via indexed edge lookups", async () => {
    const sitNode: CompilableCanvasInput["nodes"][number] = {
      id: "sit-cap",
      type: "situation",
      data: {
        title: "Crowded Docks",
        description: "Find the ledger before high tide.",
        hiddenTruth: "The bellman copied the seal.",
      },
    };
    const locNodes: CompilableCanvasInput["nodes"][number][] = Array.from(
      { length: 20 },
      (_, idx) => ({
        id: `loc-${idx}`,
        type: "location",
        data: {
          title: `Berth ${idx + 1}`,
          description: `Salt-washed pier section ${idx + 1}.`,
          ...(idx === 0 ? { isEntry: true } : {}),
        },
      }),
    );
    const clueNodes: CompilableCanvasInput["nodes"][number][] = Array.from(
      { length: MAX_COMPILER_DISCOVERIES },
      (_, idx) => ({
        id: `clue-${idx}`,
        type: "clue",
        data: {
          title: `Manifest Fragment ${idx + 1}`,
          description: `Note stamped at berth ${(idx % 20) + 1}.`,
        },
      }),
    );
    const edges: CompilableCanvasInput["edges"][number][] = [
      { id: "e-sit-0", source: "sit-cap", target: "loc-0", type: "leads_to" },
    ];
    for (let i = 0; i < 19; i += 1) {
      edges.push({
        id: `e-loc-${i}`,
        source: `loc-${i}`,
        target: `loc-${i + 1}`,
        type: "leads_to",
      });
    }
    for (let i = 0; i < MAX_COMPILER_DISCOVERIES; i += 1) {
      edges.push({
        id: `e-hold-${i}`,
        source: `loc-${i % 20}`,
        target: `clue-${i}`,
        type: "holds_clue",
      });
      edges.push({
        id: `e-open-${i}`,
        source: `clue-${i}`,
        target: `loc-${(i + 1) % 20}`,
        type: "leads_to",
      });
    }
    let filler = 0;
    while (edges.length < MAX_COMPILER_GRAPH_EDGES) {
      const a = filler % 20;
      const b = (filler + 3) % 20;
      edges.push({
        id: `e-fill-${filler}`,
        source: `loc-${a}`,
        target: `loc-${b}`,
        type: "relates",
      });
      filler += 1;
    }

    const startedAt = performance.now();
    const compiled = await compileAdventureToJsonV1({
      canvas: {
        name: "Near-Cap Harbour Canvas",
        isLiveSnapshot: true,
        nodes: [sitNode, ...locNodes, ...clueNodes],
        edges,
      },
    });
    const elapsedMs = performance.now() - startedAt;

    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.package.clues).toHaveLength(MAX_COMPILER_DISCOVERIES);
    expect(compiled.package.clues[0]?.placedLocationId).toBeDefined();
    expect(compiled.package.clues[0]?.leadTargetId).toBeDefined();
    expect(elapsedMs).toBeLessThan(1500);
  });

  it("keeps NPC agendas strictly GM-only without inventing factions or actor.factionId", () => {
    const scenario = makeFullScenario();
    scenario.npcs = [
      {
        ...scenario.npcs[0]!,
        agenda: "Bribe the harbour watch and flood the vault at midnight",
      },
      {
        id: "npc-horizon",
        name: "Bosun Vex",
        act: 2,
        detailState: "horizon",
        operatesAt: "Sluice House",
        role: "Quartermaster",
        agenda: "Secretly sell the brass astrolabe to pirates",
        horizon: {
          hook: "Inspects cargo nets under the pier.",
          stakes: "Vex keeps the astrolabe hidden.",
          factionOwner: "Deepwater Smugglers",
        },
      },
    ];

    const compiled = compileAdventureJsonV1Sync({ scenario });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const factionNames = compiled.package.factions.map((f) => f.name);
    expect(factionNames).toEqual(["Deepwater Smugglers"]);
    expect(factionNames).not.toContain(
      "Bribe the harbour watch and flood the vault at midnight",
    );
    expect(factionNames).not.toContain(
      "Secretly sell the brass astrolabe to pirates",
    );

    const corvo = compiled.package.actors.find((a) => a.name === "Corvo Vance");
    expect(corvo?.factionId).toBeUndefined();
    expect(corvo?.motivation).toContain(
      "Bribe the harbour watch and flood the vault at midnight",
    );
    expect(corvo?.fieldVisibility?.motivation).toBe("gm-only");

    const vex = compiled.package.actors.find((a) => a.name === "Bosun Vex");
    expect(vex?.factionId).toBe(compiled.package.factions[0]!.id);
    expect(vex?.motivation).toContain(
      "Secretly sell the brass astrolabe to pirates",
    );

    for (const scene of compiled.package.scenes) {
      const retrieval = retrieveAdventureJsonContext(compiled.package, {
        sceneId: scene.id,
      });
      const scenePlayerText = retrieval.playerSafe
        .map((e) => e.text)
        .join("\n");
      expect(scenePlayerText).not.toContain("Bribe the harbour watch");
      expect(scenePlayerText).not.toContain("brass astrolabe to pirates");
    }
    const openingRetrieval = retrieveAdventureJsonContext(compiled.package, {
      sceneId: compiled.package.scenes[0]!.id,
    });
    expect(openingRetrieval.gmOnly.map((e) => e.text).join("\n")).toContain(
      "Bribe the harbour watch",
    );
    const allGmText = compiled.package.scenes
      .flatMap(
        (scene) =>
          retrieveAdventureJsonContext(compiled.package, { sceneId: scene.id })
            .gmOnly,
      )
      .map((e) => e.text)
      .join("\n");
    expect(allGmText).toContain("brass astrolabe to pirates");
  });

  it("rejects inputs exceeding aggregate text or secret-sanitization matcher budgets without crashing", () => {
    const scenarioTextOverBudget = makeFullScenario();
    scenarioTextOverBudget.summary = "x".repeat(MAX_COMPILER_INPUT_CHARS + 1);
    const overTextResult = compileAdventureJsonV1Sync({
      scenario: scenarioTextOverBudget,
    });
    expect(overTextResult.ok).toBe(false);
    if (!overTextResult.ok) {
      expect(overTextResult.reason).toBe("validation-failed");
      expect(overTextResult.errors[0]?.message).toContain(
        String(MAX_COMPILER_INPUT_CHARS),
      );
    }

    const secretCharsOverBudget = makeFullScenario();
    secretCharsOverBudget.lockedTruth.hiddenTruth = "y".repeat(
      MAX_SECRET_SOURCE_CHARS + 1,
    );
    const overSecretChars = compileAdventureJsonV1Sync({
      scenario: secretCharsOverBudget,
    });
    expect(overSecretChars.ok).toBe(false);
    if (!overSecretChars.ok) {
      expect(overSecretChars.reason).toBe("validation-failed");
      expect(overSecretChars.errors[0]?.message).toContain(
        String(MAX_SECRET_SOURCE_CHARS),
      );
    }

    const manySecretPhrases = makeFullScenario();
    manySecretPhrases.lockedTruth.hiddenTruth = Array.from(
      { length: MAX_SECRET_MATCHERS + 25 },
      (_, idx) => `Secret clause number ${idx + 1} remains hidden.`,
    ).join(" ");
    const overMatchers = compileAdventureJsonV1Sync({
      scenario: manySecretPhrases,
    });
    expect(overMatchers.ok).toBe(false);
    if (!overMatchers.ok) {
      expect(overMatchers.reason).toBe("validation-failed");
      expect(overMatchers.errors[0]?.message).toContain(
        String(MAX_SECRET_MATCHERS),
      );
    }
  });

  it("scrubs GM-only outcomes, NPC motivations, and climax encounters echoed in premise or visible summaries", async () => {
    const scenario = makeFullScenario();
    const outcomeSecret =
      "The flooded bell-chamber seals with the magistrate inside.";
    const motivationSecret =
      "Extort the harbour guild for ten thousand sovereigns.";
    const climaxSecret = "Clockwork Kraken Breach at the Inner Sluice.";
    scenario.outcomes = [outcomeSecret];
    scenario.npcs[0] = {
      ...scenario.npcs[0]!,
      agenda: motivationSecret,
    };
    scenario.climaxSetPieces = [
      {
        id: "climax-secret",
        title: climaxSecret,
        act: 3,
        detailState: "detailed",
        location: "Silt Landing",
        situation: "Water surges into the inner sluice.",
        dynamicElements: "Chains snap across the floodgate.",
        stakes: "The lower ward floods in three rounds.",
        involves: [scenario.npcs[0]!.name],
      },
    ];
    scenario.summary = `Harbour trouble. ${outcomeSecret} ${motivationSecret} ${climaxSecret}`;

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const visibleOpening = JSON.stringify({
      premise: compiled.package.premise,
      opening: compiled.package.scenes[0],
    });
    expect(visibleOpening).not.toContain(outcomeSecret);
    expect(visibleOpening).not.toContain(motivationSecret);
    expect(visibleOpening).not.toContain(climaxSecret);
  });

  it("sanitizes near-cap secret matchers in linear time without blocking the event loop", async () => {
    const scenario = makeFullScenario();
    const phrases = Array.from(
      { length: 1_500 },
      (_, idx) => `Confidential clause alpha-${idx} must stay secret.`,
    );
    scenario.lockedTruth.hiddenTruth = phrases.join(" ");
    scenario.summary = `Public harbour briefing. ${"Visible patrol route along the seawall. ".repeat(400)}`;

    const startedAt = performance.now();
    const compiled = await compileAdventureToJsonV1(scenario);
    const elapsedMs = performance.now() - startedAt;

    expect(compiled.ok).toBe(true);
    expect(elapsedMs).toBeLessThan(250);
  });
  it("scrubs a GM-only phrase used as the scenario title from the title, premise fallbacks, source and package ID", async () => {
    const scenario = makeFullScenario();
    const secret = scenario.lockedTruth.hiddenTruth.trim().slice(0, 200);
    scenario.title = secret;
    scenario.summary = "";
    scenario.lockedTruth.initialSituation = "";
    scenario.lockedTruth.coldOpen = "";

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    const pkg = compiled.package;

    expect(pkg.title).toBe("Untitled Adventure");
    expect(pkg.premise.background).not.toContain(secret);
    expect(pkg.premise.hook).not.toContain(secret);
    expect(pkg.source.title).not.toContain(secret);
    const secretSlug = secret
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 16);
    expect(pkg.id).not.toContain(secretSlug);
    for (const scene of pkg.scenes) {
      const ctx = retrieveAdventureJsonContext(pkg, { sceneId: scene.id });
      expect(ctx.playerSafe).not.toContain(secret);
    }

    const explicitId = await compileAdventureToJsonV1(scenario, {
      packageId: "my-module",
    });
    expect(explicitId.ok && explicitId.package.id).toBe("my-module");
  });

  it("scrubs every player-visible text field, including nested and newly added ones, while leaving IDs and GM-only fields intact", () => {
    const scenario = makeFullScenario();
    const secret = "The abbess drowned the bell-ringer herself.";
    scenario.lockedTruth.hiddenTruth = secret;
    const pkg: AdventureJsonV1 = {
      formatVersion: "adventure-json/v1",
      id: "pkg-test",
      title: "Harbour Bells",
      version: "1.0.0",
      source: { title: "Harbour Bells", publisher: `Press. ${secret}` },
      premise: { background: "Fog gathers.", hook: "Ring the bell." },
      locations: [
        {
          id: "loc-a",
          name: secret,
          summary: "A quiet cloister.",
          visibility: "player-visible",
          epistemicStatus: "explicit",
          aliases: [secret, "The Cloister"],
          sourceRef: { textQuote: `Read aloud: ${secret}` },
          connections: [
            {
              targetLocationId: "loc-b",
              travelConditions: [secret],
            },
          ],
        },
        {
          id: "loc-b",
          name: "Bell Yard",
          summary: "Mud and rope.",
          description: secret,
          visibility: "player-visible",
          fieldVisibility: { description: "gm-only" },
          epistemicStatus: "explicit",
        },
      ],
      actors: [],
      factions: [
        {
          id: "fac-a",
          name: "Ringers",
          summary: "Guild of ringers.",
          goals: [`Keep quiet. ${secret}`],
          dispositionTowardsParty: secret,
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      scenes: [
        {
          id: "scene-a",
          title: `Night Vigil. ${secret}`,
          summary: "The vigil begins.",
          locationId: "loc-a",
          branches: [
            {
              targetSceneId: "scene-a",
              description: secret,
              condition: secret,
            },
          ],
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      encounters: [],
      clues: [
        {
          id: "clue-a",
          text: "A torn rope.",
          reveals: secret,
          leadTargetId: "loc-b",
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      rumours: [],
      items: [],
      secrets: [],
      endings: [],
      unresolved: [
        {
          id: "unresolved-a",
          code: "TEST",
          message: `Check this. ${secret}`,
          epistemicStatus: "unresolved",
        },
      ],
    };

    sanitizePackageSecrecy(pkg, scenario);

    const gmOnlyDescription = pkg.locations[1]!.description;
    pkg.locations[1]!.description = undefined;
    expect(JSON.stringify(pkg)).not.toContain(secret);
    expect(gmOnlyDescription).toBe(secret);
    expect(pkg.locations[0]!.name).toBe("Unnamed location");
    expect(pkg.locations[0]!.aliases).toEqual(["The Cloister"]);
    expect(pkg.locations[0]!.connections?.[0]?.targetLocationId).toBe("loc-b");
    expect(
      pkg.locations[0]!.connections?.[0]?.travelConditions,
    ).toBeUndefined();
    expect(pkg.scenes[0]!.title).toBe("Night Vigil.");
    expect(pkg.scenes[0]!.branches?.[0]?.description).toBe("Continue");
    expect(pkg.clues[0]!.reveals).toBeUndefined();
    expect(pkg.clues[0]!.leadTargetId).toBe("loc-b");
    expect(pkg.factions[0]!.goals).toEqual(["Keep quiet."]);
    expect(pkg.unresolved[0]!.code).toBe("TEST");
  });

  it("keeps climax set-piece titles GM-only on their player-visible scenes", async () => {
    const scenario = makeFullScenario();
    const climaxTitle = scenario.climaxSetPieces[0]!.title;

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const climaxScene = compiled.package.scenes.find(
      (s) => s.sourceRef?.section === "Climax Crucible",
    );
    expect(climaxScene?.title).toBe(climaxTitle);
    expect(climaxScene?.fieldVisibility?.title).toBe("gm-only");
    const ctx = retrieveAdventureJsonContext(compiled.package, {
      sceneId: climaxScene!.id,
    });
    expect(ctx.playerSafe).not.toContain(climaxTitle);
  });

  it("rejects input with too many container entries before walking it, and accepts input under the entry budget", () => {
    const scenario = makeFullScenario();
    const oversized = {
      ...scenario,
      hooks: new Array(MAX_COMPILER_INPUT_ENTRIES + 1).fill(0),
    } as unknown as CompilableAdventureScenarioDocument;

    const rejected = compileAdventureJsonV1Sync(oversized);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.reason).toBe("validation-failed");
      expect(rejected.errors[0]?.message).toContain(
        String(MAX_COMPILER_INPUT_ENTRIES),
      );
    }

    expect(compileAdventureJsonV1Sync(makeFullScenario()).ok).toBe(true);
  });

  it("keeps location-free climaxes on a live Canvas with no locations and drops climaxes whose location was removed", async () => {
    const scenario = makeFullScenario();
    const located = scenario.climaxSetPieces[0]!;
    const floating = {
      ...located,
      id: "climax-floating",
      title: "Storm Over Nowhere",
      location: "",
    };
    scenario.climaxSetPieces = [located, floating];
    const situation = scenario.graph.nodes.find((n) => n.kind === "situation")!;

    const compiled = await compileAdventureToJsonV1({
      canvas: {
        name: scenario.title,
        isLiveSnapshot: true,
        metadata: { adventureScenario: scenario },
        nodes: [
          {
            id: "node-situation",
            type: "situation",
            data: { title: situation.title },
          },
        ],
        edges: [],
      },
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const climaxTitles = compiled.package.scenes
      .filter((s) => s.sourceRef?.section === "Climax Crucible")
      .map((s) => s.title);
    expect(climaxTitles).toEqual(["Storm Over Nowhere"]);
  });
  it("redacts secrets in text containing case-expanding characters such as U+0130", () => {
    const scenario = makeFullScenario();
    const secret = "İstanbul vault holds the stolen bell.";
    const asciiSecret = "The ferryman sank the bell at midnight.";
    scenario.lockedTruth.hiddenTruth = secret;
    scenario.lockedTruth.midpointTurn = asciiSecret;
    const pkg: AdventureJsonV1 = {
      formatVersion: "adventure-json/v1",
      id: "pkg-fold",
      title: "Harbour Bells",
      version: "1.0.0",
      source: { title: "Harbour Bells" },
      premise: { background: "Fog gathers.", hook: "Ring the bell." },
      locations: [
        {
          id: "loc-a",
          name: "Market",
          // U+0130 before the ASCII secret lengthens a naive lowercase copy.
          summary: `İİİİ market news. ${asciiSecret} Nothing more.`,
          description: `Rumour: ${secret} Then silence.`,
          visibility: "player-visible",
          epistemicStatus: "explicit",
        },
      ],
      actors: [],
      factions: [],
      scenes: [],
      encounters: [],
      clues: [],
      rumours: [],
      items: [],
      secrets: [],
      endings: [],
      unresolved: [],
    };

    sanitizePackageSecrecy(pkg, scenario);

    expect(pkg.locations[0]!.summary).toBe("İİİİ market news. Nothing more.");
    expect(pkg.locations[0]!.description).toBe("Rumour: Then silence.");
  });

  it("reports Canvas links to missing nodes as unresolved and ignores links to ordinary Canvas cards", async () => {
    const canvas: CompilableCanvasInput = {
      name: "Gate Canvas",
      nodes: [
        {
          id: "sit-1",
          type: "situation",
          data: { title: "Broken Gate Crisis", summary: "Smoke rises." },
        },
        {
          id: "loc-entry",
          type: "location",
          data: { title: "Outer Gatehouse", act: 1, isEntry: true },
        },
        { id: "card-note", type: "entity", data: { title: "GM Notes" } },
      ],
      edges: [
        { id: "e1", source: "sit-1", target: "loc-entry", type: "leads_to" },
        { id: "e2", source: "loc-entry", target: "ghost-node" },
        { id: "e3", source: "loc-entry", target: "card-note" },
      ],
    };

    const result = await compileAdventureToJsonV1({ canvas });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const dangling = result.package.unresolved.filter(
      (u) =>
        u.code === "UNRESOLVED_LINK_TARGET" &&
        u.context?.startsWith("graph edge"),
    );
    expect(dangling.map((u) => u.context)).toEqual([
      "graph edge loc-entry -> ghost-node",
    ]);
    expect(dangling[0]!.message).toContain("Outer Gatehouse");
    expect(result.package.scenes[0]?.branches?.length).toBe(1);
  });

  it("uses Unicode word boundaries in sanitizePackageSecrecy so short GM-only labels do not collide with substrings (#6443)", () => {
    const scenario = makeFullScenario();
    const pkg: AdventureJsonV1 = {
      formatVersion: "adventure-json/v1",
      id: "pkg-boundary",
      title: "Harbour Bells",
      version: "1.0.0",
      source: { title: "Harbour Bells" },
      premise: {
        background:
          "A crowd gathers near the ashes in the hall outside Åsen, watching a crow-faced statue.",
        hook: "Ring the bell.",
      },
      locations: [],
      actors: [
        {
          id: "actor-crow",
          name: "Crow",
          summary: "Secret assassin on the roof.",
          aliases: ["Blackwing"],
          role: "assassin",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
        {
          id: "actor-ash",
          name: "Ash",
          summary: "Secret arsonist.",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
        {
          id: "actor-al",
          name: "Al",
          summary: "Secret informant.",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
        {
          id: "actor-aas",
          name: "Ås",
          summary: "Secret northern contact.",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      factions: [],
      scenes: [],
      encounters: [
        {
          id: "enc-crow",
          title: "Crow",
          description: "Secret rooftop ambush.",
          visibility: "gm-only",
          epistemicStatus: "explicit",
        },
      ],
      clues: [],
      rumours: [],
      items: [],
      secrets: [],
      endings: [],
      unresolved: [],
    };

    sanitizePackageSecrecy(pkg, scenario);

    // Substrings ("crowd", "ashes", "hall", "Åsen", "crow-faced") do NOT flip gm-only records
    expect(pkg.actors.map((a) => a.visibility)).toEqual([
      "gm-only",
      "gm-only",
      "gm-only",
      "gm-only",
    ]);
    expect(pkg.encounters[0]!.visibility).toBe("gm-only");

    // Whole-word mentions ("Crow's nest", "near Ås,") reveal label only with all other redactable fields kept gm-only
    pkg.premise.background = "Rumours speak of Crow's nest near Ås, at dusk.";
    sanitizePackageSecrecy(pkg, scenario);

    expect(pkg.actors.find((a) => a.id === "actor-crow")?.visibility).toBe(
      "player-visible",
    );
    expect(
      pkg.actors.find((a) => a.id === "actor-crow")?.fieldVisibility,
    ).toEqual(
      expect.objectContaining({
        summary: "gm-only",
        aliases: "gm-only",
        role: "gm-only",
      }),
    );
    expect(pkg.actors.find((a) => a.id === "actor-aas")?.visibility).toBe(
      "player-visible",
    );
    expect(pkg.encounters[0]!.visibility).toBe("player-visible");
    expect(pkg.encounters[0]!.fieldVisibility).toEqual(
      expect.objectContaining({ description: "gm-only" }),
    );
    // Non-mentioned "Ash" and "Al" stay gm-only
    expect(pkg.actors.find((a) => a.id === "actor-ash")?.visibility).toBe(
      "gm-only",
    );
    expect(pkg.actors.find((a) => a.id === "actor-al")?.visibility).toBe(
      "gm-only",
    );
  });
});

describe("PR 4a compiler fidelity for clocks, routes, edge locks, and villainMotive (#6445)", () => {
  it("preserves clockSpec, routeSummary (with fromLocationId/toLocationId), travelConditions, and GM-only villainMotive", async () => {
    const scenario = makeFullScenario();
    // Keep opening scene retrieval under MAX_ADVENTURE_RETRIEVAL_CHARS after openingScene.body (#6461).
    scenario.lockedTruth.assets = [];
    scenario.lockedTruth.villainMotive =
      "CANARY_MOTIVE: Corvo fears bankruptcy at the autumn audit.";
    scenario.lockedTruth.clockSpec = {
      mode: "time",
      unit: "watches",
      length: 6,
      unitLasts: "2 hours",
      steps: 3,
      stepMarks: [
        { step: 1, at: 2 },
        { step: 2, at: 4 },
        { step: 3, at: 6 },
      ],
      startsAt: "Silt Landing",
      climaxAt: "Drowned Bell Tower",
      fastestRouteCost: 3,
      spareBudget: 3,
      delayCost: 1,
      midpointCost: 1,
      hasTravelTimes: true,
    };
    scenario.lockedTruth.routeSummary = {
      hasTravelTimes: true,
      unit: "watches",
      entryPlace: "Silt Landing",
      climaxPlace: "Drowned Bell Tower",
      fastestRouteCost: 3,
      assumesLocksOpen: true,
      entries: [
        {
          from: "Silt Landing",
          to: "Sluice House",
          twoWay: true,
          cost: 1,
          unit: "watch",
          status: "open",
        },
        {
          from: "Sluice House",
          to: "Drowned Bell Tower",
          twoWay: false,
          cost: 2,
          unit: "watches",
          status: "locked",
          gatedBy: "Brass Tide Key",
          pastLockCost: 1,
        },
        {
          from: "Silt Landing",
          to: "Missing Ghost Isle",
          twoWay: false,
          cost: 4,
          unit: "watches",
          status: "open",
        },
      ],
    };

    const compiled = await compileAdventureToJsonV1(scenario);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    expect(validateAdventureJson(compiled.package).ok).toBe(true);
    const ext = compiled.package.extensions?.[
      "com.codexcryptica.scenario"
    ] as Record<string, unknown>;
    expect(ext.clockSpec).toEqual(scenario.lockedTruth.clockSpec);
    expect(JSON.stringify(ext)).not.toContain("CANARY_MOTIVE");
    expect(JSON.stringify(ext)).not.toContain(scenario.lockedTruth.hiddenTruth);
    expect(JSON.stringify(ext)).not.toContain(
      scenario.lockedTruth.midpointTurn,
    );

    const silt = compiled.package.locations.find(
      (l) => l.name === "Silt Landing",
    )!;
    const sluice = compiled.package.locations.find(
      (l) => l.name === "Sluice House",
    )!;
    const tower = compiled.package.locations.find(
      (l) => l.name === "Drowned Bell Tower",
    )!;

    const routeSummary = ext.routeSummary as {
      entries: Array<{ fromLocationId?: string; toLocationId?: string }>;
    };
    expect(routeSummary.entries).toHaveLength(2);
    expect(routeSummary.entries[0]).toMatchObject({
      fromLocationId: silt.id,
      toLocationId: sluice.id,
    });
    expect(routeSummary.entries[1]).toMatchObject({
      fromLocationId: sluice.id,
      toLocationId: tower.id,
      gatedBy: "Brass Tide Key",
      pastLockCost: 1,
    });

    const sluiceToTower = sluice.connections?.find(
      (c) => c.targetLocationId === tower.id,
    );
    expect(sluiceToTower?.travelConditions).toEqual([
      "Gated by: Brass Tide Key",
      "Travel: 2 watches",
    ]);

    expect(
      compiled.package.secrets.some((s) => s.text.includes("CANARY_MOTIVE")),
    ).toBe(true);
    const retrieval = retrieveAdventureJsonContext(compiled.package, {
      sceneId: compiled.package.scenes[0]!.id,
    });
    expect(retrieval.playerSafe.map((e) => e.text).join("\n")).not.toContain(
      "CANARY_MOTIVE",
    );
    expect(retrieval.gmOnly.map((e) => e.text).join("\n")).toContain(
      "CANARY_MOTIVE",
    );
  });

  it("preserves #6439 edge-level locks and closed shortcuts even without node-level gatedBy", async () => {
    const compiled = await compileAdventureToJsonV1({
      title: "Bridge of Rust",
      summary: "Two towers connected by a locked chain bridge.",
      content: [
        "## Initial Situation",
        "**Cold Open:** Chains rattle over the gorge.",
        "",
        "## Primary Objective & Pressure",
        "Cross before dusk.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Time |",
        "| Length | 4 hours |",
        "",
        "| From | To | Dir | Cost | Status |",
        "|---|---|---|---|---|",
        "| West Pier | East Bastion | → | 1 hour | Locked |",
        "| East Bastion | West Pier | → | 2 hours | Closed until Gatehouse |",
        "",
        "## Key Locations",
        "- **West Pier**: Weathered dock.",
        "- **East Bastion**: Stone fort.",
      ].join("\n"),
    });

    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const west = compiled.package.locations.find(
      (l) => l.name === "West Pier",
    )!;
    const east = compiled.package.locations.find(
      (l) => l.name === "East Bastion",
    )!;
    expect(west.connections?.[0]?.travelConditions).toEqual([
      "Locked route",
      "Travel: 1 hour",
    ]);
    expect(east.connections?.[0]?.travelConditions).toEqual([
      "Closed shortcut until Gatehouse",
      "Travel: 2 hours",
    ]);
  });
});
