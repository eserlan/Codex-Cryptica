import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { resolveAdventureScaleProfile } from "./adventure-scale";
import { buildSkeleton } from "./adventure-shapes";
import {
  checkFindBeatCast,
  ensureFindBeat,
  findBeatNode,
  objectiveNeedsFind,
} from "./adventure-find-target";
import {
  structureMessage,
  runStructureStage,
} from "./adventure-structure-stage";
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

describe("ensureFindBeat", () => {
  it("marks a place before the climax, never the climax", () => {
    const s = ensureFindBeat(skeleton());
    const node = findBeatNode(s);
    expect(node).toBeDefined();
    expect(node!.id).not.toBe(s.climax.at);
    expect(node!.purpose.startsWith("Find:")).toBe(true);
  });

  it("keeps a place the model already marked", () => {
    const s = skeleton();
    s.nodes[1]!.purpose = "Find: the heir is caught up with here";
    expect(ensureFindBeat(s)).toBe(s);
  });
});

describe("the find beat in the stages", () => {
  const mark = () => ensureFindBeat(skeleton());

  it("asks the structure stage for the beat only when the objective needs it", () => {
    const ask = (situation: Record<string, unknown>) =>
      structureMessage("", "", situation, profile, "loop", 4);
    expect(ask(HEIR)).toContain('start that place\'s "purpose" with "Find:"');
    expect(ask(HEIST)).not.toContain("Find:");
  });

  it("marks the beat on a skeleton the model gave without one", async () => {
    const model = skeleton();
    const out = await runStructureStage({
      complete: async () => JSON.stringify(model),
      system: "",
      briefing: "",
      contextPrefix: "",
      situation: HEIR,
      profile,
      locations: 4,
      rng: seeded(1),
    });
    expect(findBeatNode(out.skeleton)).toBeDefined();
  });

  it("marks the beat on the code-built fallback too", async () => {
    const out = await runStructureStage({
      complete: async () => "not json",
      system: "",
      briefing: "",
      contextPrefix: "",
      situation: HEIR,
      profile,
      locations: 4,
      rng: seeded(1),
    });
    expect(out.source).toBe("built");
    expect(findBeatNode(out.skeleton)).toBeDefined();
  });

  it("leaves other objectives unmarked", async () => {
    const out = await runStructureStage({
      complete: async () => JSON.stringify(skeleton()),
      system: "",
      briefing: "",
      contextPrefix: "",
      situation: HEIST,
      profile,
      locations: 4,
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
    expect(problems.join("\n")).toContain(`operatesAt" is "Place ${find.id}"`);
    const withHeir = {
      keyLocations,
      npcs: [{ name: "Ilyra", operatesAt: `Place ${find.id}` }],
    };
    expect(checkCastSlots(withHeir, s)).toEqual([]);
    expect(checkFindBeatCast(withHeir, s, slotNames(withHeir))).toEqual([]);
  });

  it("asks nothing of the cast when no place is marked", () => {
    const s = skeleton();
    const keyLocations = s.nodes
      .filter((n) => n.kind === "location")
      .map((n) => ({ slot: n.id, name: `Place ${n.id}` }));
    expect(checkCastSlots({ keyLocations, npcs: [] }, s)).toEqual([]);
  });
});
