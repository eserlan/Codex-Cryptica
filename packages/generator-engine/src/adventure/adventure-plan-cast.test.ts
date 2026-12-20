import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { FIND_PURPOSE_PREFIX, findBeatNode } from "./adventure-find-target";
import {
  type AdventurePlan,
  buildAdventurePlan,
  validateAdventurePlan,
} from "./adventure-plan";
import {
  applyPlanToCast,
  castPeopleBlock,
  checkCastPeople,
  withFindPerson,
} from "./adventure-plan-cast";
import { locationNodes } from "./adventure-skeleton-graph";

const plan = (seed = 3): AdventurePlan =>
  buildAdventurePlan("campaign-arc", seeded(seed));

const placeNames = (p: AdventurePlan) =>
  new Map(locationNodes(p.skeleton).map((n) => [n.id, `Place ${n.id}`]));

/** A cast with one entry per person slot, named after the slot. */
const castFor = (p: AdventurePlan) => ({
  npcs: p.npcs.map((q) => ({
    name: `Person ${q.id}`,
    slot: q.id,
    operatesAt: "",
    opposes: "",
  })),
});

const role = (p: AdventurePlan, r: string) => p.npcs.find((q) => q.role === r)!;

describe("castPeopleBlock", () => {
  it("lists every faction and person with their role, faction and home slot", () => {
    const p = plan();
    p.factions[0] = { ...p.factions[0]!, brief: "the drowned choir" };
    const block = castPeopleBlock(p);
    expect(block).toContain(
      "f1 (the threat: the power behind the crisis): the drowned choir",
    );
    for (const q of p.npcs) {
      expect(block).toContain(`- ${q.id}: `);
      expect(block).toContain(`met at place slot ${q.home}`);
    }
    expect(block).toContain('Leave every "operatesAt" and "opposes" as ""');
  });

  it("names the conclusion an informant is the source of", () => {
    const p = plan();
    const holder = p.npcs.find((q) => q.holds)!;
    const clue = p.skeleton.clues.find((c) => c.id === holder.holds)!;
    expect(castPeopleBlock(p)).toContain(
      `the source of the clue there that shows ${clue.supports}`,
    );
  });
});

describe("applyPlanToCast", () => {
  it("writes each person's place and opponent from the plan", () => {
    const p = plan();
    const cast = applyPlanToCast(castFor(p), p, placeNames(p));
    const entry = (id: string) =>
      (cast.npcs as Record<string, string>[]).find((e) => e.slot === id)!;
    const antagonist = role(p, "antagonist");
    const ally = role(p, "ally");
    const rival = role(p, "rival");
    expect(entry(antagonist.id)).toMatchObject({
      operatesAt: `Place ${p.skeleton.climax.at}`,
      opposes: `Person ${ally.id}`,
    });
    expect(entry(ally.id).opposes).toBe(`Person ${antagonist.id}`);
    expect(entry(rival.id).opposes).toBe(`Person ${antagonist.id}`);
    for (const q of p.npcs)
      expect(entry(q.id).operatesAt).toBe(`Place ${q.home}`);
  });

  it("leaves an entry without a known slot as the model wrote it", () => {
    const p = plan();
    const stray = {
      name: "Stray",
      slot: "p99",
      operatesAt: "Somewhere",
      opposes: "X",
    };
    const cast = applyPlanToCast({ npcs: [stray] }, p, placeNames(p));
    expect(cast.npcs).toEqual([stray]);
  });
});

describe("checkCastPeople", () => {
  it("passes a cast with one entry per person", () => {
    const p = plan();
    expect(checkCastPeople(castFor(p), p)).toEqual([]);
  });

  it("finds a missing, doubled or invented person and a shared name", () => {
    const p = plan();
    const npcs = castFor(p).npcs;
    const cast = {
      npcs: [
        ...npcs.slice(1),
        { ...npcs[1]!, name: "Someone Else" },
        { name: "Nobody", slot: "" },
        { ...npcs[2]!, slot: "p42" },
      ],
    };
    const problems = checkCastPeople(cast, p);
    expect(problems).toContain(
      `person slot ${npcs[0]!.slot} (the antagonist) has no npcs entry; write one with "slot": "${npcs[0]!.slot}"`,
    );
    expect(problems).toContain(
      `person slot ${npcs[1]!.slot} is used 2 times; use it once`,
    );
    expect(problems.filter((x) => x.includes("invents a person"))).toHaveLength(
      2,
    );
    expect(problems).toContain(
      "two npcs entries share a name; give each person their own",
    );
  });
});

describe("withFindPerson", () => {
  /** A plan whose find place is a middle place nobody lives at. */
  function planWithEmptyFindPlace(): AdventurePlan {
    for (let seed = 1; seed < 200; seed++) {
      const p = plan(seed);
      const homes = new Set(p.npcs.map((q) => q.home));
      const empty = locationNodes(p.skeleton).find(
        (n) =>
          !homes.has(n.id) &&
          n.id !== p.skeleton.climax.at &&
          n.role !== "entry",
      );
      if (!empty) continue;
      return {
        ...p,
        skeleton: {
          ...p.skeleton,
          nodes: p.skeleton.nodes.map((n) =>
            n.id === empty.id
              ? { ...n, purpose: `${FIND_PURPOSE_PREFIX} ${n.purpose}` }
              : n,
          ),
        },
      };
    }
    throw new Error("no plan with an empty middle place");
  }

  it("moves an informant to the find place and keeps the plan sound", () => {
    const p = planWithEmptyFindPlace();
    const find = findBeatNode(p.skeleton)!;
    const moved = withFindPerson(p, 6);
    expect(
      moved.npcs.some((q) => q.home === find.id && q.role === "informant"),
    ).toBe(true);
    expect(validateAdventurePlan(moved, "campaign-arc")).toEqual([]);
  });

  it("adds an informant at the find place when the plan has none, while there is room", () => {
    const marked = planWithEmptyFindPlace();
    const find = findBeatNode(marked.skeleton)!;
    const bare = {
      ...marked,
      npcs: marked.npcs.filter((q) => q.role !== "informant"),
    };
    const added = withFindPerson(bare, 6);
    expect(added.npcs).toHaveLength(bare.npcs.length + 1);
    expect(added.npcs.at(-1)).toMatchObject({
      role: "informant",
      home: find.id,
    });
    expect(
      validateAdventurePlan(added, "campaign-arc").map((x) => x.code),
    ).not.toContain("npc-unreachable");
    // No room left for another person: nothing changes.
    expect(withFindPerson(bare, bare.npcs.length)).toBe(bare);
  });

  it("changes nothing without a find place or when someone already lives there", () => {
    const p = plan();
    expect(findBeatNode(p.skeleton)).toBeUndefined();
    expect(withFindPerson(p, 6)).toBe(p);
    const marked = planWithEmptyFindPlace();
    const moved = withFindPerson(marked, 6);
    expect(withFindPerson(moved, 6)).toBe(moved);
  });
});
