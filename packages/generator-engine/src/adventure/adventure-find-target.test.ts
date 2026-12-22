import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { buildSkeleton } from "./adventure-shapes";
import {
  checkFindBeatCast,
  ensureFindBeat,
  findBeatNode,
  objectiveFinds,
  objectiveNeedsFind,
} from "./adventure-find-target";
import { buildVariedSkeleton } from "./adventure-graph-builder";
import { climaxApproaches } from "./adventure-skeleton-graph";
import { sideTrips } from "./adventure-skeleton-quality";
import { runStructureStage } from "./adventure-structure-stage";
import {
  castStructureBlock,
  checkCastSlots,
  slotNames,
} from "./adventure-structure-slots";

const skeleton = () =>
  buildSkeleton("loop", "short-arc", seeded(1), { locations: 4 });
const profile = resolveAdventureScaleProfile("short-arc");
const HEIR = { primaryObjective: "Find the escaped heir and break the rite." };
const HEIST = { primaryObjective: "Break the rite before the third night." };

describe("objectiveNeedsFind", () => {
  it("is true when the objective names a target to find, rescue or recover", () => {
    expect(objectiveNeedsFind(HEIR)).toBe(true);
    expect(objectiveNeedsFind({ primaryObjective: "Rescue the envoy." })).toBe(
      true,
    );
  });

  it("reads each objective as the table below says", () => {
    const table: Array<[string, boolean]> = [
      ["Find the escaped heir and break the rite.", true],
      ["Recover the stolen crown before the coronation.", true],
      ["Track down the smuggler who sold the map.", true],
      ["Catch up with the caravan before the pass closes.", true],
      ["Hold the bridge until dawn.", false],
      ["Burn the granary; the findings can wait.", false],
      ["Keep the festival safe for three nights.", false],
    ];
    for (const [objective, expected] of table) {
      expect([
        objective,
        objectiveNeedsFind({ primaryObjective: objective }),
      ]).toEqual([objective, expected]);
    }
  });

  it("is false when there is nothing to locate first", () => {
    expect(objectiveNeedsFind(HEIST)).toBe(false);
    expect(objectiveNeedsFind({})).toBe(false);
  });
});

describe("objectiveFinds", () => {
  const finds = (primaryObjective: string, name: string) =>
    objectiveFinds({ primaryObjective }, name);

  it("is true only for the person the find verb asks for", () => {
    const both = "Find Imani Rusk and persuade her to testify.";
    expect(finds(both, "Imani Rusk")).toBe(true);
    expect(finds("Rescue Commander Yseld before dawn.", "Yseld")).toBe(true);
    const ledger = "Find the ledger and persuade Queen Mira to read it.";
    expect(finds(ledger, "Queen Mira")).toBe(false);
    expect(finds("Find the commander's orders.", "Commander Yseld")).toBe(
      false,
    );
    expect(finds("Persuade Mira Sen.", "Mira Sen")).toBe(false);
    expect(objectiveFinds({}, "Mira Sen")).toBe(false);
  });

  it("is true when coordinated verbs share the person", () => {
    for (const objective of [
      "Find and persuade Imani Rusk to testify.",
      "Locate, free and protect Imani Rusk.",
      "Find, then persuade Imani Rusk.",
      "Track down, and then bring back Imani Rusk.",
    ]) {
      expect([objective, finds(objective, "Imani Rusk")]).toEqual([
        objective,
        true,
      ]);
    }
  });

  it("is false for a person who is only persuaded", () => {
    for (const objective of [
      "Find the ledger and persuade Imani Rusk.",
      "Find and burn the ledger, then persuade Imani Rusk.",
      "Persuade and protect Imani Rusk.",
    ]) {
      expect([objective, finds(objective, "Imani Rusk")]).toEqual([
        objective,
        false,
      ]);
    }
  });
});

describe("ensureFindBeat", () => {
  it("picks a place before the climax, never the climax", () => {
    const s = ensureFindBeat(skeleton());
    expect(findBeatNode(s)).toBeDefined();
    expect(s.findAt).not.toBe(s.climax.at);
  });

  it("keeps a place already picked, and replaces the climax or an unknown one", () => {
    const s = { ...skeleton(), findAt: "n2" };
    expect(ensureFindBeat(s)).toBe(s);
    for (const findAt of [s.climax.at, "n99"]) {
      const out = ensureFindBeat({ ...s, findAt });
      expect(findBeatNode(out)).toBeDefined();
      expect(out.findAt).not.toBe(findAt);
    }
  });

  it("is on the quickest way in when a place is, and never an optional side trip", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = ensureFindBeat(
        buildVariedSkeleton("campaign-arc", seeded(seed)),
      );
      expect(sideTrips(s)).not.toContain(s.findAt);
      const { fastest } = climaxApproaches(s);
      if (fastest !== s.nodes[0]!.id) expect(s.findAt).toBe(fastest);
    }
  });
});

describe("the find beat in the stages", () => {
  const mark = () => ensureFindBeat(skeleton());

  it("marks the beat on the plan when the objective needs it", async () => {
    const out = await runStructureStage({
      complete: async () => "not json",
      system: "",
      briefing: "",
      contextPrefix: "",
      situation: HEIR,
      profile,
      rng: seeded(1),
    });
    expect(out.source).toBe("built");
    expect(findBeatNode(out.skeleton)).toBeDefined();
  });

  it("leaves other objectives unmarked", async () => {
    const out = await runStructureStage({
      complete: async () => "not json",
      system: "",
      briefing: "",
      contextPrefix: "",
      situation: HEIST,
      profile,
      rng: seeded(1),
    });
    expect(findBeatNode(out.skeleton)).toBeUndefined();
  });

  it("tells the cast where the target is, and flags a cast that leaves it out", () => {
    const s = mark();
    const find = findBeatNode(s)!;
    expect(castStructureBlock(s)).toContain(`found at ${find.id}`);
    const keyLocations = s.nodes
      .filter((n) => n.kind === "location")
      .map((n) => ({ slot: n.id, name: `Place ${n.id}` }));
    const without = {
      keyLocations,
      npcs: [{ name: "Ilyra", operatesAt: "Place elsewhere" }],
    };
    const problems = checkCastSlots(without, s);
    expect(problems.join("\n")).toContain(
      `"holdsTarget": true and "operatesAt": "Place ${find.id}"`,
    );
    const withResidentOnly = {
      keyLocations,
      npcs: [{ name: "Innkeeper", operatesAt: `Place ${find.id}` }],
    };
    expect(checkCastSlots(withResidentOnly, s).join("\n")).toContain(
      `"holdsTarget": true`,
    );
    const withHeir = {
      keyLocations,
      npcs: [
        { name: "Innkeeper", operatesAt: `Place ${find.id}` },
        { name: "Ilyra", operatesAt: `Place ${find.id}`, holdsTarget: true },
      ],
    };
    expect(checkCastSlots(withHeir, s)).toEqual([]);
    expect(checkFindBeatCast(withHeir, s, slotNames(withHeir))).toEqual([]);
    // Named target identity also satisfies the check when passed explicitly.
    expect(
      checkFindBeatCast(
        withResidentOnly,
        s,
        slotNames(withResidentOnly),
        "Innkeeper",
      ),
    ).toEqual([]);
  });

  it("asks nothing of the cast when no place is marked", () => {
    const s = skeleton();
    const keyLocations = s.nodes
      .filter((n) => n.kind === "location")
      .map((n) => ({ slot: n.id, name: `Place ${n.id}` }));
    expect(checkCastSlots({ keyLocations, npcs: [] }, s)).toEqual([]);
  });
});
