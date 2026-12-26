/**
 * Cross-layer Typed Topology, Clock Metadata & Top-Loaded Briefing Contract Test (#6420):
 * generateAdventureStaged -> AdventureScenarioDocument -> getGeneratorDocumentLayout ->
 * buildGeneratorMarkdown -> compileAdventureToJsonV1 (.v1.json) + selectAdventureForPlay +
 * generateAdventureGraphTopology & sanitizeHydratedContentAndLore + buildGeneratorSavePayload + GuestExporter.
 */
import { describe, expect, it } from "vitest";
import { compileAdventureToJsonV1 } from "@codex/adventure-engine";
import { CanvasSchema } from "@codex/canvas-engine";
import { GuestExporter } from "@codex/vault-engine";
import {
  buildAdventurePrompt,
  generateAdventureStaged,
} from "generator-engine";
import { selectAdventureForPlay } from "generator-engine/adventure-play-selection";
import {
  assertPlayerContentLeakFree,
  generateAdventureGraphTopology,
  sanitizeHydratedContentAndLore,
  type AdventureScenarioDocument,
} from "generator-engine/adventure";
import type { GeneratorOutput } from "#lib/services/seo/generator-helpers.js";
import { buildGeneratorMarkdown } from "./generator-copy";
import { buildAdventureCanvasTransfer } from "./generator-canvas-transfer";
import { getGeneratorDocumentLayout } from "./generator-document-layout";
import { buildGeneratorSavePayload } from "./generator-save";

const GM_CANARIES = {
  gmNote: "CANARY_GM_NOTE_6420",
  hiddenTruth: "CANARY_HIDDEN_TRUTH_6420",
  villainMotive: "CANARY_VILLAIN_MOTIVE_6420",
  midpointTurn: "CANARY_MIDPOINT_TURN_6420",
  npcSecret: "CANARY_NPC_SECRET_6420",
} as const;

const SKELETON = {
  shape: "hub-and-spokes" as const,
  nodes: [
    {
      id: "n1",
      kind: "location" as const,
      role: "entry" as const,
      purpose: "Entry pier",
      act: 1 as const,
    },
    {
      id: "n2",
      kind: "location" as const,
      role: "hub" as const,
      purpose: "Toll archive",
      act: 2 as const,
    },
    {
      id: "n3",
      kind: "location" as const,
      role: "objective" as const,
      purpose: "Flooded vault",
      act: 3 as const,
    },
  ],
  links: [
    { from: "n1", to: "n2", cost: 0.75, twoWay: true },
    { from: "n2", to: "n3", cost: 0.75, gatedBy: "c1" },
  ],
  clock: {
    unit: "stages",
    length: 3,
    moves: "time" as const,
    steps: 3,
    unitLasts: "about two hours",
  },
  conclusions: [
    { id: "k1", statement: "The brass cipher unlocks the floodgate." },
  ],
  clues: [
    { id: "c1", at: "n2", supports: "k1", foreshadowsMidpoint: false },
    { id: "c2", at: "n1", supports: "k1", foreshadowsMidpoint: true },
  ],
  midpoint: { trigger: { kind: "clue" as const, ref: "c2" } },
  climax: { at: "n3", objectiveNeeds: "seal the floodgate" },
};

function createStagedMock() {
  const situation = {
    title: "The Sunken Lock",
    summary: "A coastal lock fails as rival salvage crews converge.",
    throughline:
      "A corrupt harbourmaster sells the sea-wall cipher before the storm.",
    villainMotive: `${GM_CANARIES.villainMotive} wants to erase his harbour debt.`,
    coldOpen:
      "Salt spray whips across Ash Pier as the warning bell tolls twice.",
    initialSituation: `${GM_CANARIES.gmNote} harbourmaster Pell cut the signal chains before dawn.`,
    primaryObjective:
      "Reach Tide Vault and seal the floodgate before the third stage ends.",
    hiddenTruth: `${GM_CANARIES.hiddenTruth} Pell forged the charter to claim salvage rights.`,
    midpointTurn: `${GM_CANARIES.midpointTurn} The outer sluice collapses and cuts off retreat.`,
    assets: [],
  };

  const cast = {
    keyLocations: [
      {
        slot: "n1",
        name: "Ash Pier",
        isEntry: true,
        connectsTo: ["Lantern Gate"],
        gatedBy: "",
        description: "Weathered timber pilings slick with harbour foam.",
        hazard: "Shattered planks hide deep tidal eddies.",
        leverage: "Dockhands spotted the signal lantern moving inland.",
        dilemma: "Save the stranded ferry crew or pursue the cipher carrier.",
      },
      {
        slot: "n2",
        name: "Lantern Gate",
        isEntry: false,
        connectsTo: ["Ash Pier", "Tide Vault"],
        gatedBy: "",
        description: "A stone tollhouse straddling the inner canal.",
        hazard: "Oil braziers swing low over wooden walkways.",
        leverage: "The customs clerk keeps duplicate manifests.",
        dilemma: "",
      },
      {
        slot: "n3",
        name: "Tide Vault",
        isEntry: false,
        connectsTo: [],
        gatedBy: "Brass Cipher",
        description: "A submerged sea-lock cavern beneath the breakwater.",
        hazard: "Rising surge narrows the stone ledge every turn.",
        leverage: "Manual counterweights can jam the main valve.",
        dilemma: "",
      },
    ],
    npcs: [
      {
        slot: "p1",
        name: "Harbourmaster Pell",
        role: "Grizzled lock warden in a salt-crusted coat",
        operatesAt: "Lantern Gate",
        opposes: "Sera Holt",
        agenda: "Destroy the charter before the guild arrives",
        tactic: "Orders toll guards to inspect every lantern boat",
        goal: "Keep Tide Vault sealed until high water",
        secret: `${GM_CANARIES.npcSecret} Pell sank the survey cutter last winter.`,
        leverage: "Fears the customs clerk's duplicate manifest.",
        dilemma: "Strike a deal with Pell or expose him to the dockhands.",
      },
      {
        slot: "p2",
        name: "Sera Holt",
        role: "Guild diver carrying bronze calipers",
        operatesAt: "Ash Pier",
        opposes: "Harbourmaster Pell",
        agenda: "Recover the charter before the vault floods",
        tactic: "Recruits salvage crews along the pier",
        goal: "Force the sea-lock open",
        secret: "Holt already copied half the charter markings.",
        leverage: "Needs safe passage past the tollhouse guards.",
        dilemma: "",
      },
      {
        slot: "p3",
        name: "Bram Kell",
        role: "Tollhouse archivist with ink-stained cuffs",
        operatesAt: "Tide Vault",
        opposes: "Harbourmaster Pell",
        agenda: "Preserve the harbour ledger at any cost",
        tactic: "Locks duplicate papers inside iron canisters",
        goal: "Outlast both factions",
        secret: "Knows where the spare valve key is stored.",
        leverage: "Values guild protection for his family.",
        dilemma: "",
      },
    ],
  };

  const consequences = {
    threats: [
      {
        title: "Tollhouse Pickets",
        text: "Armed lock guards sweep Lantern Gate with shuttered lanterns.",
        involves: ["Harbourmaster Pell", "Lantern Gate"],
      },
      {
        title: "Storm Surge",
        text: "Cold swells batter the breakwater and flood lower stairs.",
        involves: ["Tide Vault"],
      },
    ],
    discoveries: [
      {
        conclusion: "k1",
        title: "Brass Cipher",
        text: "A stamped wheel of notched bronze reveals the vault sequence.",
        foundAt: ["Ash Pier", "Lantern Gate"],
        opens: "Tide Vault",
        involves: ["Ash Pier", "Lantern Gate", "Tide Vault"],
      },
    ],
    escalationBeats: [
      {
        phase: "Act I",
        trigger: "The party crosses Ash Pier",
        consequence: "Tollhouse horns alert the canal pickets.",
        involves: ["Ash Pier"],
      },
      {
        phase: "Act II",
        trigger: "The Brass Cipher is recovered",
        consequence: "Pell seals the inner canal gate.",
        involves: ["Lantern Gate", "Harbourmaster Pell"],
      },
      {
        phase: "Act III",
        trigger: "The storm crest reaches the breakwater",
        consequence: "Tide Vault begins flooding rapidly.",
        involves: ["Tide Vault"],
      },
    ],
    climaxSetPieces: [
      {
        title: "Floodgate Reckoning",
        location: "Tide Vault",
        situation: "Pell and Holt confront the party above the roaring sluice.",
        dynamicElements: "Swinging winch chains and rising surf.",
        stakes: "Whether the lower harbour survives the storm.",
        involves: ["Tide Vault", "Harbourmaster Pell", "Sera Holt"],
      },
    ],
    complications: [
      {
        title: "Slick Causeway",
        text: "Spray coats every stone stair in kelp.",
        involves: ["Ash Pier"],
      },
      {
        title: "Bribed Watch",
        text: "Patrols turn away boats without guild seals.",
        involves: ["Harbourmaster Pell"],
      },
    ],
    rewards: [
      {
        title: "Harbour Charter",
        text: "Free mooring and salvage rights for a season.",
        involves: ["Sera Holt"],
      },
      {
        title: "Guild Coin",
        text: "Three hundred silver marks from the diver's guild.",
        involves: ["Bram Kell"],
      },
    ],
    outcomes: [
      {
        title: "Vault Sealed",
        text: "The floodgate holds and Pell faces tribunal.",
        involves: ["Harbourmaster Pell", "Tide Vault"],
      },
      {
        title: "Breakwater Breached",
        text: "The lower docks flood under Pell's salvage claim.",
        involves: ["Harbourmaster Pell"],
      },
      {
        title: "Compromise Struck",
        text: "Holt takes the charter while Pell flees by sea.",
        involves: ["Sera Holt", "Harbourmaster Pell"],
      },
    ],
    hooks: [
      {
        title: "Double Salvage Bounty",
        text: "The divers' guild offers double pay before the storm breaks.",
        involves: ["Sera Holt"],
      },
      {
        title: "Missing Cutter",
        text: "A widow on Ash Pier begs for word of last winter's survey crew.",
        involves: ["Ash Pier"],
      },
    ],
  };

  const review = {
    checks: {
      antagonist: { ok: true, problem: "" },
      causality: { ok: true, problem: "" },
      resolution: { ok: true, problem: "" },
      timeline: { ok: true, problem: "" },
      agency: { ok: true, problem: "" },
      repetition: { ok: true, problem: "" },
      continuity: { ok: true, problem: "" },
      redundancy: { ok: true, problem: "" },
    },
    revisions: [],
  };

  return async (_system: string, message: string) => {
    if (message.includes("STAGE 1 OF 3")) return JSON.stringify(situation);
    if (message.includes("STAGE 2 OF 3")) return JSON.stringify(cast);
    if (message.includes("STAGE 3 OF 3")) return JSON.stringify(consequences);
    return JSON.stringify(review);
  };
}

function assertNoCanaries(text: string, allowSecrets = false) {
  if (allowSecrets) return;
  for (const [label, canary] of Object.entries(GM_CANARIES)) {
    expect(text, `leaked ${label}`).not.toContain(canary);
  }
}

describe("Typed topology, clock metadata, and top-loaded briefing cross-layer contract (#6420)", () => {
  it("preserves typed topology/clues and zero-leak GM secrecy across staged -> Markdown -> .v1.json -> Solo -> Canvas -> Vault -> GuestExporter", async () => {
    const options = {
      genre: "Fantasy",
      archetype: "Investigation & Mystery",
      scale: "One-Shot (Single Session)",
      tone: "Heroic & High Stakes",
    };
    const prompt = buildAdventurePrompt(options);
    const staged = await generateAdventureStaged(prompt, options, {
      complete: createStagedMock(),
      structureStage: async () => ({
        skeleton: SKELETON,
        source: "model" as const,
        validBeforeRepair: true,
        retried: false,
        premiseText: true,
      }),
    });

    expect(staged).not.toBeNull();
    const output = staged!.output as GeneratorOutput;
    const scenario = output.adventureScenario as AdventureScenarioDocument;
    expect(scenario.lockedTruth.clockSpec).toMatchObject({
      mode: "time",
      unit: "stages",
      length: 3,
      unitLasts: "about two hours",
      hasTravelTimes: true,
    });
    expect(scenario.lockedTruth.routeSummary).toMatchObject({
      hasTravelTimes: true,
      unit: "stages",
      entryPlace: "Ash Pier",
      climaxPlace: "Tide Vault",
      fastestRouteCost: 1.5,
      assumesLocksOpen: true,
    });
    expect(scenario.lockedTruth.villainMotive).toContain(
      GM_CANARIES.villainMotive,
    );

    // 1. Layout & Copy/Vault Markdown
    const layout = getGeneratorDocumentLayout(output);
    const markdown = buildGeneratorMarkdown({
      title: output.title,
      summary: output.summary,
      labels: output.labels,
      content: layout.content,
      lore: layout.lore,
    });
    expect(markdown).toContain("## Initial Situation");
    expect(markdown).toContain("## Primary Objective & Pressure");
    expect(markdown).toContain("| Clock | Value |");
    expect(markdown).toContain("| From | To | Dir | Cost | Status |");
    expect(markdown).toContain("## Adventure Hooks");
    expect(markdown).toContain("## GM Briefing");
    expect(markdown).toContain(
      `**Villain Motive:** ${GM_CANARIES.villainMotive}`,
    );
    expect(markdown).toContain("  - **Secret:**");
    expect(markdown).toContain("  - **Leverage:**");
    expect(markdown).toContain("| Discovery | Found at | Opens |");
    expect(markdown).toContain(
      "| Brass Cipher | Lantern Gate, Ash Pier | Tide Vault |",
    );
    expect(markdown).not.toMatch(/\*\*Brass Cipher\*\*:[^\n]*Found at:/);

    // 2. .v1.json compilation from Markdown-only (and from AdventureScenarioDocument)
    const fromMarkdown = await compileAdventureToJsonV1({
      title: output.title,
      summary: output.summary,
      labels: output.labels,
      content: layout.content,
      lore: layout.lore,
    });
    expect(fromMarkdown.ok).toBe(true);
    if (!fromMarkdown.ok) return;

    const compiledClue = fromMarkdown.package.clues.find(
      (c) => c.leadTargetId !== undefined || c.placedLocationId !== undefined,
    );
    expect(compiledClue).toBeDefined();
    expect(fromMarkdown.package.rumours.length).toBeGreaterThanOrEqual(2);
    expect(
      JSON.stringify({
        title: fromMarkdown.package.title,
        description: fromMarkdown.package.description,
        premise: fromMarkdown.package.premise,
        rumours: fromMarkdown.package.rumours,
        clues: fromMarkdown.package.clues.map((c) => c.text),
        locations: fromMarkdown.package.locations.map((l) => ({
          name: l.name,
          summary: l.summary,
        })),
        actors: fromMarkdown.package.actors.map((a) => ({
          name: a.name,
          summary: a.summary,
        })),
      }),
    ).not.toContain(GM_CANARIES.villainMotive);

    const fromScenario = await compileAdventureToJsonV1({
      scenario: scenario as never,
    });
    expect(fromScenario.ok).toBe(true);
    if (fromScenario.ok) {
      const visibleStrings = JSON.stringify({
        title: fromScenario.package.title,
        premise: fromScenario.package.premise,
        rumours: fromScenario.package.rumours,
        clues: fromScenario.package.clues.map((c) => c.text),
        locations: fromScenario.package.locations.map((l) => l.summary),
        actors: fromScenario.package.actors.map((a) => a.summary),
      });
      assertNoCanaries(visibleStrings);
    }

    // 3. Solo Adventure Play selection
    const play = selectAdventureForPlay({
      title: output.title,
      summary: output.summary,
      content: output.content,
      lore: output.lore ?? "",
    });
    assertNoCanaries(JSON.stringify(play.playerVisible));
    expect(play.playerVisible.primaryObjective).not.toContain("| Clock |");
    expect(play.playerVisible.primaryObjective).not.toContain("| From |");
    expect(play.gmOnly.truth).toContain(GM_CANARIES.hiddenTruth);

    // 4. Canvas node hydration secrecy
    const canvas = generateAdventureGraphTopology(output as never);
    for (const node of canvas.nodes) {
      const hydrated = sanitizeHydratedContentAndLore(
        [node.data.description, node.data.summary, node.data.coldOpen]
          .filter(Boolean)
          .join("\n\n"),
        "",
        { hiddenTruth: scenario.lockedTruth.hiddenTruth },
      );
      expect(() =>
        assertPlayerContentLeakFree(hydrated.content, {
          node,
          sensitiveTerms: Object.values(GM_CANARIES),
          hiddenTruth: scenario.lockedTruth.hiddenTruth,
          villainMotive: scenario.lockedTruth.villainMotive,
          midpointTurn: scenario.lockedTruth.midpointTurn,
        }),
      ).not.toThrow();
      assertNoCanaries(hydrated.content);
    }

    // 5. Vault save secrecy
    const savePayload = buildGeneratorSavePayload(
      output,
      layout,
      undefined,
      "adventure-generator",
    );
    assertNoCanaries(savePayload.content);
    expect(savePayload.lore).toContain(GM_CANARIES.villainMotive);

    // 6. GuestExporter secrecy
    const transfer = buildAdventureCanvasTransfer(output, (out) =>
      generateAdventureGraphTopology(out as never),
    );
    const parsedCanvas = CanvasSchema.parse(transfer.canvas);
    const guestBundle = GuestExporter.export({
      entities: [],
      defaultVisibility: "visible",
      publishId: "pub-6420",
      vaultTitle: "Test",
      publisherVersion: "1.0.0",
      canvases: [{ ...parsedCanvas, playerVisible: true } as any],
    });
    const exportedSerialized = JSON.stringify(guestBundle.canvases[0]);
    assertNoCanaries(exportedSerialized);
    expect(exportedSerialized).not.toContain("villainMotive");
  });
});
