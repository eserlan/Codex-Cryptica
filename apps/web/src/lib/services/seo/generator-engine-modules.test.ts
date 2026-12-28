import { describe, expect, it, vi } from "vitest";
import { GeneratorEngineBase } from "./generator-engine-base";
import { GeneratorEngineCore } from "./generator-engine-core";
import { GeneratorEngineWorldbuilding } from "./generator-engine-worldbuilding";
import { GeneratorEngineSpecialized } from "./generator-engine-specialized";
import { generationAngleHistoryStore } from "./generation-input-history";
import { buildDungeonPrompt } from "generator-engine";

type RunModel = {
  runModel: (instruction: string, message: string) => Promise<string>;
};

function spyOnRunModel(engine: GeneratorEngineSpecialized) {
  return vi.spyOn(engine as unknown as RunModel, "runModel");
}

function adventureResponse(title: string) {
  return JSON.stringify({
    title,
    summary: "A courier carries evidence that could change the city.",
    throughline: "Find the courier before the factions do.",
    coldOpen:
      "Rain lashes the Copper Market as a courier vanishes into the alley.",
    initialSituation: "A courier has vanished near the old market.",
    primaryObjective: "Find the courier before sunset.",
    hiddenTruth: "The magistrate ordered the courier intercepted.",
    midpointTurn: "Rival agents seal the market gates.",
    keyLocations: [
      {
        name: "Copper Market",
        title: "Copper Market",
        text: "A crowded bazaar where the courier was last seen.",
        isEntry: true,
        connectsTo: ["South Archive", "Old Wharf"],
        description: "A crowded bazaar.",
        role: "Search site",
        relation: "The courier was last seen here.",
        leverage: "A stallholder saw the courier leave.",
        dilemma: "Question the stallholder or search the locked stalls.",
      },
      {
        name: "South Archive",
        title: "South Archive",
        text: "A cramped records room containing the gate ledger.",
        connectsTo: ["Old Wharf"],
        description: "A cramped records room.",
        role: "Evidence site",
        relation: "The gate ledger is hidden here.",
        leverage: "The ledger shows who sealed the market.",
        dilemma: "Copy the ledger or expose the archivist.",
      },
      {
        name: "Old Wharf",
        title: "Old Wharf",
        text: "A locked waterfront gatehouse.",
        connectsTo: [],
        description: "A locked waterfront gatehouse.",
        role: "Climax site",
        relation: "Rival agents gather here.",
        leverage: "The gate controls access to the market.",
        dilemma: "Open the gates or trap the agents inside.",
      },
    ],
    npcs: [
      {
        name: "Agatha Whitcombe",
        role: "Courier",
        relation: "She carries the ledger.",
        goal: "Stay hidden",
        secret: "She has the ledger.",
        leverage: "She knows who hired the rival crew.",
        dilemma: "Trust the party or flee with the evidence.",
      },
    ],
    threats: ["A rival crew is searching the market."],
    discoveries: [
      {
        title: "Coded note",
        text: "The courier left a coded note pointing to the sealed market gates.",
        foundAt: ["Copper Market"],
        opens: "Old Wharf",
        foreshadowsMidpoint: true,
      },
      {
        title: "Gate ledger",
        text: "A second record shows rival agents preparing to seal the gates.",
        foundAt: ["South Archive"],
        opens: "Old Wharf",
        foreshadowsMidpoint: true,
      },
    ],
    complications: ["The market closes at sunset."],
    escalationBeats: [
      {
        phase: "Act I",
        trigger: "The courier vanishes.",
        consequence: "The market gates begin closing.",
      },
      {
        phase: "Act II",
        trigger: "The ledger is found.",
        consequence: "Rival agents move on the wharf.",
      },
      {
        phase: "Act III",
        trigger: "The gates seal.",
        consequence: "The party must confront the agents.",
      },
    ],
    climaxSetPieces: [
      {
        title: "The Sealed Gate",
        location: "Old Wharf",
        situation: "Rival agents corner the courier at the gatehouse.",
        dynamicElements: "The flood gates rise with the tide.",
        stakes: "Who controls the sealed market.",
      },
    ],
    rewards: ["The magistrate offers a favour."],
    outcomes: ["The ledger reaches the magistrate."],
    hooks: ["A stranger asks about the missing courier."],
  });
}

const PLACE_NAMES = [
  "Copper Market",
  "South Archive",
  "Old Wharf",
  "Tide Vault",
  "Bell Yard",
  "Salt Dock",
  "Rook Stair",
  "Hollow Chapel",
];

/**
 * A model that follows the one-pass prompt's LOCKED STRUCTURE (#6099): read
 * the slots, clue places, locked routes and climax from the message and write
 * them into the canned reply.
 */
function followSkeleton(reply: string, message: string): string {
  const slots = [...message.matchAll(/^- (n\d+) \(\w+, act \d\)/gm)].map(
    (m) => m[1]!,
  );
  if (slots.length === 0) return reply;
  const name = (id: string) => PLACE_NAMES[slots.indexOf(id)]!;
  const base = JSON.parse(reply);
  const first = base.keyLocations[0];
  base.keyLocations = slots.map((id, i) => ({
    ...first,
    name: name(id),
    title: name(id),
    slot: id,
    isEntry: i === 0,
    connectsTo: [],
    dilemma: i < 2 ? first.dilemma : "",
  }));
  const gated = [
    ...message.matchAll(/^- (n\d+) to (n\d+): .*locked until clue (c\d+)/gm),
  ];
  base.structure = {
    discoveries: [...message.matchAll(/^- (k\d+): .*Clues: (.*)\.$/gm)].map(
      (m) => {
        const clues = [...m[2]!.matchAll(/(c\d+) at (n\d+)/g)];
        const key = gated.find((g) => clues.some((c) => c[1] === g[3]));
        return {
          conclusion: m[1],
          foundAt: [...new Set(clues.map((c) => name(c[2]!)))],
          opens: key ? name(key[2]!) : "",
        };
      },
    ),
  };
  // The prompt asks the text to name where a clue is found and what it opens.
  base.discoveries = base.structure.discoveries.map(
    (d: { conclusion: string; foundAt: string[]; opens: string }, i: number) =>
      `- **Torn Manifest ${i + 1}**: It shows who moved the cargo. Found at: ${d.foundAt.join("; ")}.${d.opens ? ` Opens: ${d.opens}.` : ""}`,
  );
  const climax = /The climax happens at (n\d+)/.exec(message)?.[1];
  if (climax) base.climaxSetPieces[0].location = name(climax);
  return JSON.stringify(base);
}

function dungeonResponse(title: string, omitHistory = false) {
  const { resolved } = buildDungeonPrompt({
    themeId: "fantasy",
    scale: "Small Lair (1-2 Sectors)",
  });
  const response = {
    title,
    summary: "A sealed complex hides a contested source of power.",
    throughline: "Two factions race to claim the complex.",
    history: resolved.history,
    currentState: resolved.currentStateDetail,
    signatureFeature: resolved.signatureFeature,
    factionSituation: resolved.factionSituation,
    secret: resolved.secret,
    hazards: resolved.hazards,
    treasures: resolved.treasures,
    hooks: resolved.hooks,
    sectors: resolved.sectors.map((sector, index) => ({
      name: `Test Sector ${index + 1}`,
      description: `A chamber containing ${sector.stockDetail}.`,
      stockType: sector.stockType,
      stockDetail: sector.stockDetail,
    })),
    factions: resolved.factions.map((faction) => ({
      ...faction,
      territorySectorIds: [],
    })),
  };
  if (omitHistory) delete (response as Partial<typeof response>).history;
  return JSON.stringify(response);
}

const clientManager = { getModel: vi.fn() };

describe("generator engine modules", () => {
  it("keeps shared preview transport available from the base module", async () => {
    const engine = new GeneratorEngineBase(clientManager as never);
    const preview = vi.fn();
    await expect(
      engine.generateWithPreview(async () => "ready", preview),
    ).resolves.toBe("ready");
    expect(preview).not.toHaveBeenCalled();
  });

  it("provides core generators through its focused module", async () => {
    const engine = new GeneratorEngineCore(clientManager as never);
    expect(engine.generateName()).toEqual(expect.any(String));
    await expect(engine.generateNPC({ useAI: false })).resolves.toHaveProperty(
      "title",
    );
  });

  it("provides worldbuilding generators through its focused module", async () => {
    const engine = new GeneratorEngineWorldbuilding(clientManager as never);
    await expect(
      engine.generateNames({ useAI: false }),
    ).resolves.toHaveProperty("title");
  });

  it("provides specialized generators through its focused module", async () => {
    const engine = new GeneratorEngineSpecialized(clientManager as never);
    await expect(
      engine.generatePlotTwist({ useAI: false }),
    ).resolves.toHaveProperty("title");
  });

  describe.each([
    {
      name: "dungeon",
      generate: (engine: GeneratorEngineSpecialized) =>
        engine.generateDungeon({
          themeId: "fantasy",
          scale: "Small Lair (1-2 Sectors)",
          useAI: true,
          // These cases cover the one-pass baseline route.
          staged: false,
        }),
      answer: (reply: string, _message: string) => reply,
      clean: dungeonResponse("The Quiet Archive"),
      incomplete: dungeonResponse("The First Archive", true),
      cleanTitle: "The Quiet Archive",
      firstTitle: "The First Archive",
    },
  ])(
    "$name repair behavior",
    ({ generate, answer, clean, incomplete, cleanTitle, firstTitle }) => {
      it("does not retry a clean first response", async () => {
        const engine = new GeneratorEngineSpecialized(clientManager as never);
        const runModel = spyOnRunModel(engine).mockImplementation(
          async (_instruction, message) => answer(clean, message),
        );

        const output = await generate(engine);

        expect(runModel).toHaveBeenCalledTimes(1);
        expect(output.title).toBe(cleanTitle);
      });

      it("uses a repair that resolves the first response's problems", async () => {
        const engine = new GeneratorEngineSpecialized(clientManager as never);
        const runModel = spyOnRunModel(engine)
          .mockImplementationOnce(async (_i, message) =>
            answer(incomplete, message),
          )
          .mockImplementationOnce(async (_i, message) =>
            answer(clean, message),
          );

        const output = await generate(engine);

        expect(runModel).toHaveBeenCalledTimes(2);
        expect(output.title).toBe(cleanTitle);
      });

      it("preserves the usable first output when the repair is rejected", async () => {
        const engine = new GeneratorEngineSpecialized(clientManager as never);
        const runModel = spyOnRunModel(engine)
          .mockImplementationOnce(async (_i, message) =>
            answer(incomplete, message),
          )
          .mockResolvedValueOnce("not valid JSON");

        const output = await generate(engine);

        expect(runModel).toHaveBeenCalledTimes(2);
        expect(output.title).toBe(firstTitle);
      });
    },
  );

  describe("one-pass adventure graph invariant enforcement", () => {
    function structuredAdventure(title: string, connected: boolean) {
      const base = JSON.parse(adventureResponse(title));
      base.keyLocations = [
        {
          name: "Copper Market",
          title: "Copper Market",
          text: "A crowded bazaar.",
          isEntry: true,
          connectsTo: connected ? ["Sunken Vault", "Old Pier"] : [],
          description: "A crowded bazaar.",
          dilemma: "Question stallholders or search alleys.",
        },
        {
          name: "Sunken Vault",
          title: "Sunken Vault",
          text: "A flooded archive.",
          connectsTo: ["Old Pier"],
          description: "Flooded archive.",
          dilemma: "Flood the seal or preserve the ink.",
        },
        {
          name: "Old Pier",
          title: "Old Pier",
          text: "A narrow pier at the sealed harbour gate.",
          connectsTo: [],
          description: "A narrow pier at the sealed harbour gate.",
          dilemma: "Cut the moorings or hold the gate.",
        },
      ];
      base.discoveries = [
        {
          title: "Market Ledger",
          text: "The ledger identifies the vault route.",
          foundAt: ["Copper Market"],
          opens: "Sunken Vault",
          foreshadowsMidpoint: true,
        },
        {
          title: "Flood Chart",
          text: "The chart reveals the route to the pier.",
          foundAt: ["Sunken Vault"],
          opens: "Old Pier",
          foreshadowsMidpoint: true,
        },
      ];
      base.climaxSetPieces[0].location = "Old Pier";
      return JSON.stringify(base);
    }

    it("retries when a one-pass response has unreachable locations and uses a valid repair", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const runModel = spyOnRunModel(engine)
        .mockResolvedValueOnce(structuredAdventure("Broken One-Pass", false))
        .mockResolvedValueOnce(structuredAdventure("Repaired One-Pass", true));

      const output = await engine.generateAdventure({
        useAI: true,
        staged: false,
      });

      expect(runModel).toHaveBeenCalledTimes(2);
      expect(runModel.mock.calls[1]?.[1]).toContain("Sunken Vault");
      expect(output.title).toBe("Repaired One-Pass");
      expect(output.aiFallback).toBeUndefined();
    });

    it("falls back to the valid local foundation when both one-pass attempts fail graph invariants", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const runModel = spyOnRunModel(engine).mockResolvedValue(
        structuredAdventure("Still Broken One-Pass", false),
      );

      const output = await engine.generateAdventure({
        useAI: true,
        staged: false,
      });

      expect(runModel).toHaveBeenCalledTimes(2);
      expect(output.aiFallback).toBe(true);
      expect(output.title).not.toBe("Still Broken One-Pass");
    });
  });

  describe("staged dungeon generation", () => {
    function stageReply(message: string) {
      const plan = [
        ...new Set([...message.matchAll(/sector-\d+/g)].map((m) => m[0])),
      ];
      if (message.includes("Coherence review")) return { issues: [] };
      if (message.includes("Stage 1 of 3")) {
        return {
          title: "The Bellfound Depths",
          summary: "s",
          throughline: "t",
          history: "h",
          currentState: "c",
          signatureFeature: "sf",
          secret: "x",
          sectorBriefs: plan.map((id) => ({ id, brief: "b" })),
        };
      }
      if (message.includes("Stage 2 of 3")) {
        return {
          sectors: plan.map((id, i) => ({
            id,
            name: `Hollow ${i + 1}`,
            description: "d",
            stockDetail: `idol ${i + 1}`,
          })),
          hazards: ["steam", "a tilted floor"],
          treasures: ["signet", "a maker's mark"],
          hooks: ["bounty", "a missing salvage crew"],
        };
      }
      const faction = (name: string, id: string, goal: string) => ({
        name,
        identity: "i",
        virtue: "Patient",
        vice: "Greedy",
        goal,
        drive: "x",
        obstacle: "steam blocks the way",
        origin: "o",
        belief: "b",
        territorySectorIds: [id],
        presence: [{ sectorId: id, detail: `${name} camp here` }],
        strength: "gear",
        leader: { name: `${name} Lead`, description: "d" },
        notable: { name: `${name} Second`, description: "d" },
        relationship: "stalls",
      });
      return {
        factionSituation: "Both want it.",
        factions: [
          faction("Lantern Wrights", plan[0], "Cap the steam"),
          faction("Weir Wardens", plan[1], "Seal the signet away"),
        ],
      };
    }

    const options = {
      themeId: "fantasy",
      scale: "Small Lair (1-2 Sectors)",
      useAI: true,
    };

    it("builds the delve in stages by default and reports each step", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const runModel = spyOnRunModel(engine).mockImplementation(
        async (_instruction, message) => JSON.stringify(stageReply(message)),
      );
      const onProgress = vi.fn();

      const output = await engine.generateDungeon({ ...options, onProgress });

      // Three stages plus the coherence review.
      expect(runModel).toHaveBeenCalledTimes(4);
      expect(output.title).toBe("The Bellfound Depths");
      expect(
        onProgress.mock.calls
          .at(-1)?.[0]
          .map((s: { status: string }) => s.status),
      ).toEqual(["done", "done", "done", "done"]);
    });

    it("logs staged dungeon counts without generated review text", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const contentSentinel = "PRIVATE_REVIEW_ISSUE_SENTINEL";
      const runModel = spyOnRunModel(engine).mockImplementation(
        async (_instruction, message) => {
          if (message.includes("Coherence review")) {
            return JSON.stringify({ issues: [contentSentinel] });
          }
          if (message.includes("Review these coherence issues")) {
            return "{}";
          }
          return JSON.stringify(stageReply(message));
        },
      );
      const logger = vi.spyOn(console, "debug").mockImplementation(() => {});

      await engine.generateDungeon(options);

      expect(runModel).toHaveBeenCalled();
      expect(logger).toHaveBeenCalledWith(
        "[Generator] staged dungeon run",
        expect.objectContaining({
          outcome: "staged",
          reviewIssueCount: 1,
          remainingIssueCount: 1,
        }),
      );
      expect(JSON.stringify(logger.mock.calls)).not.toContain(contentSentinel);
      logger.mockRestore();
    });

    it("falls back to the one-pass route when a stage cannot be used", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const runModel = spyOnRunModel(engine).mockResolvedValue(
        dungeonResponse("The Quiet Archive"),
      );

      const output = await engine.generateDungeon(options);

      // Two failed foundation attempts, then the clean one-pass response.
      expect(runModel).toHaveBeenCalledTimes(3);
      expect(output.title).toBe("The Quiet Archive");
    });

    it("stops without output when aborted", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const controller = new AbortController();
      const runModel = spyOnRunModel(engine).mockImplementation(async () => {
        controller.abort();
        return "{}";
      });

      await expect(
        engine.generateDungeon({ ...options, signal: controller.signal }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(runModel).toHaveBeenCalledTimes(1);
    });
  });

  describe("staged adventure generation", () => {
    const SLOTS: Record<string, string> = {
      "Copper Market": "n1",
      "Salt Stair": "n2",
      "Bell Wharf": "n3",
      "Iron Vault": "n4",
    };
    const location = (
      name: string,
      extra: {
        act?: number;
        connectsTo?: string[];
        dilemma?: string;
        isEntry?: boolean;
      } = {},
    ) => ({
      name,
      slot: SLOTS[name],
      act: extra.act ?? 1,
      isEntry: extra.isEntry ?? false,
      connectsTo: extra.connectsTo ?? [],
      gatedBy: "",
      description: "Lamplit stone.",
      hazard: "Slick cobblestones above the canal.",
      role: "r",
      relation: "rel",
      leverage: "l",
      dilemma: extra.dilemma ?? "",
    });
    const npc = (name: string, operatesAt: string, opposes: string) => ({
      name,
      operatesAt,
      opposes,
      role: "Fence",
      agenda: `Agenda of ${name}`,
      tactic: "Bribes dock watchmen.",
      relation: "rel",
      goal: "Get paid",
      secret: "s",
      leverage: "l",
      dilemma: "",
    });
    const item = (title: string) => ({
      title,
      text: `${title} before sunset.`,
      involves: ["Agatha Whitcombe"],
    });

    /** The structure the model designs: clues for each conclusion at different places. */
    function skeleton(isCampaign: boolean) {
      const places = isCampaign ? 4 : 3;
      const conclusions = isCampaign ? 3 : 2;
      const per = isCampaign ? 3 : 2;
      const clues = Array.from({ length: conclusions }, (_, k) =>
        Array.from({ length: per }, (_, j) => ({
          id: `c${k * per + j + 1}`,
          at: `n${((k + j) % (places - 1)) + 1}`,
          supports: `k${k + 1}`,
          foreshadowsMidpoint: j === 0 && k < 2,
        })),
      ).flat();
      return {
        shape: "clue-web",
        nodes: Array.from({ length: places }, (_, i) => ({
          id: `n${i + 1}`,
          kind: "location",
          role: i === 0 ? "entry" : i === places - 1 ? "objective" : "waypoint",
          purpose: "A place",
          act: i === places - 1 ? (isCampaign ? 4 : 3) : 1 + (i % 2),
        })),
        links: isCampaign
          ? [
              { from: "n1", to: "n2", cost: 1 },
              { from: "n1", to: "n3", cost: 2 },
              { from: "n2", to: "n3", cost: 1 },
              { from: "n2", to: "n4", cost: 2 },
              { from: "n3", to: "n4", cost: 3 },
            ]
          : [
              { from: "n1", to: "n2", cost: 1 },
              { from: "n2", to: "n3", cost: 2 },
              { from: "n1", to: "n3", cost: 3 },
            ],
        clock: { unit: "days", length: 12 },
        conclusions: Array.from({ length: conclusions }, (_, k) => ({
          id: `k${k + 1}`,
          statement: `Conclusion ${k + 1}`,
        })),
        clues,
        midpoint: { trigger: { kind: "conclusion", ref: "k1" } },
        climax: { at: `n${places}`, objectiveNeeds: "the ledger" },
      };
    }

    function stageReply(message: string) {
      if (message.includes("FINAL CHECK: adventure consistency")) {
        return {
          checks: Object.fromEntries(
            [
              "antagonist",
              "causality",
              "resolution",
              "timeline",
              "agency",
              "repetition",
              "continuity",
              "redundancy",
            ].map((id) => [id, { ok: true, problem: "" }]),
          ),
          revisions: [],
        };
      }
      if (message.includes("STAGE 1 OF 3")) {
        return {
          title: "The Copper Ledger",
          summary: "A courier carries a ledger.",
          throughline: "A fence hid the ledger before sunset.",
          coldOpen: "Lanterns flare at Copper Market as bells sound.",
          initialSituation: "The ledger is at the Copper Market.",
          primaryObjective: "Recover the ledger before sunset.",
          hiddenTruth: "Iko Brand sold the route to both sides.",
          midpointTurn: "The harbor gates lock early.",
          villain: "",
          assets: [
            { name: "Ledger", status: "essential", place: "Copper Market" },
          ],
        };
      }
      const isCampaign = /Scale: Campaign Arc\b/.test(message);
      if (message.includes("STRUCTURE STAGE")) return skeleton(isCampaign);
      if (message.includes("STAGE 2 OF 3")) {
        if (isCampaign) {
          return {
            keyLocations: [
              location("Copper Market", {
                act: 1,
                isEntry: true,
                dilemma: "Question the stallholder or search the stalls.",
                connectsTo: ["Salt Stair", "Bell Wharf"],
              }),
              location("Salt Stair", {
                act: 2,
                connectsTo: ["Bell Wharf", "Iron Vault"],
              }),
              location("Bell Wharf", { act: 3, connectsTo: ["Iron Vault"] }),
              location("Iron Vault", { act: 4, connectsTo: [] }),
            ],
            npcs: [
              npc("Agatha Whitcombe", "Copper Market", "Iko Brand"),
              npc("Iko Brand", "Salt Stair", "Tamsin Rook"),
              npc("Tamsin Rook", "Bell Wharf", "Corvus Pike"),
              npc("Corvus Pike", "Iron Vault", "Sera Holt"),
              npc("Sera Holt", "Copper Market", "Agatha Whitcombe"),
            ],
          };
        }
        return {
          keyLocations: [
            location("Copper Market", {
              act: 1,
              isEntry: true,
              dilemma: "Question the stallholder or search the stalls.",
              connectsTo: ["Salt Stair", "Bell Wharf"],
            }),
            location("Salt Stair", { act: 2, connectsTo: ["Bell Wharf"] }),
            location("Bell Wharf", { act: 3, connectsTo: [] }),
          ],
          npcs: [
            npc("Agatha Whitcombe", "Copper Market", "Iko Brand"),
            npc("Iko Brand", "Salt Stair", "Tamsin Rook"),
            npc("Tamsin Rook", "Bell Wharf", "Agatha Whitcombe"),
          ],
        };
      }
      const targetSite = isCampaign ? "Iron Vault" : "Bell Wharf";
      const plan = skeleton(isCampaign);
      const nameOf = (id: string) =>
        Object.entries(SLOTS).find(([, slot]) => slot === id)![0];
      const discoveries = plan.conclusions.map((k, i) => ({
        ...item(`Discovery ${i + 1}`),
        conclusion: k.id,
        foundAt: [
          ...new Set(
            plan.clues
              .filter((c) => c.supports === k.id)
              .map((c) => nameOf(c.at)),
          ),
        ],
        opens: targetSite,
      }));
      return {
        threats: [
          item("Rival Crew"),
          item("Watch Sweep"),
          ...(isCampaign ? [item("Harbour Seal")] : []),
        ],
        discoveries,
        escalationBeats: [
          {
            phase: "Act I",
            trigger: "Bell rings",
            consequence: "Gates close.",
            involves: ["Agatha Whitcombe"],
          },
          {
            phase: "Act II",
            trigger: "Patrol sweep",
            consequence: "Docks lock.",
            involves: ["Iko Brand"],
          },
          {
            phase: "Act III",
            trigger: "Tide turns",
            consequence: "Vault floods.",
            involves: ["Tamsin Rook"],
          },
          ...(isCampaign
            ? [
                {
                  phase: "Act IV",
                  trigger: "Signal flare",
                  consequence: "Showdown begins.",
                  involves: ["Agatha Whitcombe"],
                },
              ]
            : []),
        ],
        climaxSetPieces: [
          {
            title: "Crucible Showdown",
            location: targetSite,
            situation: "Rivals converge at the threshold.",
            dynamicElements: "Flooding stairs.",
            stakes: "Control of the ledger.",
            involves: ["Agatha Whitcombe", targetSite],
          },
          ...(isCampaign
            ? [
                {
                  title: "Wharf Ambush",
                  location: "Bell Wharf",
                  situation: "Guards seal the dock.",
                  dynamicElements: "Burning barges.",
                  stakes: "Escape route.",
                  involves: ["Tamsin Rook", "Bell Wharf"],
                },
              ]
            : []),
        ],
        complications: [
          item("Closing Bell"),
          item("Watch Patrol"),
          ...(isCampaign ? [item("Tide Surge")] : []),
        ],
        rewards: [
          {
            title: "Favour",
            text: "The magistrate owes you.",
            involves: ["Agatha Whitcombe"],
          },
          {
            title: "Pardon",
            text: "Safe passage guaranteed.",
            involves: ["Iko Brand"],
          },
          ...(isCampaign
            ? [
                {
                  title: "Charter",
                  text: "Dock rights.",
                  involves: ["Tamsin Rook"],
                },
              ]
            : []),
        ],
        outcomes: [
          item("Ledger Exposed"),
          item("Ledger Burned"),
          item("Council Split"),
          ...(isCampaign ? [item("Harbour Rebuilt")] : []),
        ],
        hooks: [
          {
            title: "Plea",
            text: "Agatha begs.",
            involves: ["Agatha Whitcombe"],
          },
          {
            title: "Bounty",
            text: "A reward is posted.",
            involves: ["Iko Brand"],
          },
          ...(isCampaign
            ? [
                {
                  title: "Debt",
                  text: "A favour comes due.",
                  involves: ["Tamsin Rook"],
                },
              ]
            : []),
        ],
      };
    }

    it("builds the adventure in three stages by default and reports each step", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const runModel = spyOnRunModel(engine).mockImplementation(
        async (_instruction, message) => JSON.stringify(stageReply(message)),
      );
      const onProgress = vi.fn();

      const output = await engine.generateAdventure({
        useAI: true,
        scale: "One-Shot (Single Session)",
        onProgress,
      });
      expect(runModel.mock.calls.length).toBeGreaterThanOrEqual(5);
      expect(output.title).toBe("The Copper Ledger");
      expect(
        onProgress.mock.calls
          .at(-1)?.[0]
          .map((s: { status: string }) => s.status),
      ).toEqual(["done", "done", "done", "done", "done"]);
    });

    it("logs staged adventure counts without generated text", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      spyOnRunModel(engine).mockImplementation(async (_instruction, message) =>
        JSON.stringify(stageReply(message)),
      );
      const logger = vi.spyOn(console, "debug").mockImplementation(() => {});

      await engine.generateAdventure({
        useAI: true,
        scale: "One-Shot (Single Session)",
      });

      expect(logger).toHaveBeenCalledWith(
        "[Generator] staged adventure run",
        expect.objectContaining({
          outcome: "staged",
          aiCalls: expect.any(Number),
        }),
      );
      expect(logger.mock.calls[0]?.[1].aiCalls).toBeGreaterThanOrEqual(5);
      expect(JSON.stringify(logger.mock.calls)).not.toContain("Copper");
      logger.mockRestore();
    });

    it("falls back to the one-pass route when a stage cannot be used", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const runModel = spyOnRunModel(engine).mockImplementation(
        async (_instruction, message) =>
          followSkeleton(adventureResponse("The Missing Courier"), message),
      );

      const output = await engine.generateAdventure({
        useAI: true,
        scale: "One-Shot (Single Session)",
      });

      // The situation passes, the structure falls back to a built skeleton, the
      // cast fails twice, then the one-pass fallback runs.
      expect(runModel.mock.calls.length).toBeGreaterThanOrEqual(6);
      expect(output.title).toBe("The Missing Courier");
      expect(output.content).toContain("| Discovery | Found at | Opens |");
      expect(output.content).toContain("| Torn Manifest 1 |");
      expect(output.content).not.toMatch(
        /\*\*Torn Manifest 1\*\*:[^\n]*Found at:/,
      );
    });

    it("uses a new story idea each time, and only remembers one that became an adventure", async () => {
      const record = vi.spyOn(generationAngleHistoryStore, "record");
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const runModel = spyOnRunModel(engine).mockImplementation(
        async (_instruction, message) => JSON.stringify(stageReply(message)),
      );
      const options = { useAI: true, scale: "One-Shot (Single Session)" };
      for (let i = 0; i < 3; i++) await engine.generateAdventure(options);
      const keys = record.mock.calls.map(([, key]) => key);
      expect(keys).toHaveLength(3);
      expect(keys.every(Boolean)).toBe(true);
      expect(new Set(keys).size).toBe(3);
      expect(
        generationAngleHistoryStore.recent("adventure").slice(0, 3),
      ).toEqual([...keys].reverse());

      const controller = new AbortController();
      runModel.mockImplementation(async () => {
        controller.abort();
        return "{}";
      });
      await expect(
        engine.generateAdventure({ ...options, signal: controller.signal }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(record).toHaveBeenCalledTimes(3);
      record.mockRestore();
    });

    it("stops without output when aborted", async () => {
      const engine = new GeneratorEngineSpecialized(clientManager as never);
      const controller = new AbortController();
      const runModel = spyOnRunModel(engine).mockImplementation(async () => {
        controller.abort();
        return "{}";
      });

      await expect(
        engine.generateAdventure({ useAI: true, signal: controller.signal }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(runModel).toHaveBeenCalledTimes(1);
    });
  });
});
