import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { findBeatNode } from "./adventure-find-target";
import {
  type AdventurePlan,
  buildAdventurePlan,
  validateAdventurePlan,
} from "./adventure-plan";
import {
  applyPlanToCast,
  assetNames,
  castPeopleBlock,
  checkCastPeople,
  keyPeopleOf,
  placeStoryPeople,
  withFindPerson,
  withFixedNames,
  withKeyPeople,
} from "./adventure-plan-cast";
import { storyFactsBlock } from "./adventure-story-facts";
import { ADVENTURE_SCALE_PROFILES } from "./adventure-scale";
import { entryNode, locationNodes } from "./adventure-skeleton-graph";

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
  it.each([true, false])(
    "gives nobody a label the text could use as a name, villain or not (#6272)",
    (hasVillain) => {
      const block = castPeopleBlock(plan(), undefined, hasVillain);
      expect(block).toContain("so the GM knows who is meant");
      const listed = block.slice(0, block.indexOf('- A person\'s "agenda"'));
      expect(listed).toContain("a third side: wants the same prize");
      expect(listed).not.toMatch(/\brival|\binformant/i);
    },
  );

  it("lists every faction and person with their role, faction and home slot", () => {
    const p = plan();
    p.factions[0] = { ...p.factions[0]!, brief: "the drowned choir" };
    const block = castPeopleBlock(p);
    expect(block).toContain(
      "f1 (the threat: the power behind the crisis; loses if the party succeeds): the drowned choir",
    );
    expect(block).not.toContain("the power behind the crisis)");
    for (const q of p.npcs) {
      expect(block).toContain(`- ${q.id}: `);
      expect(block).toContain(`met at place slot ${q.home}`);
    }
    expect(block).toContain('Leave every "operatesAt" as ""');
  });

  it("steers f1 and p1 away from inventing a secret controller when hasPersonVillain is false (#6260)", () => {
    const p = plan();
    const block = castPeopleBlock(p, undefined, false);
    expect(block).toContain(
      "f1 (the threat: the danger or the group reacting to/profiting from it (do not invent a secret controller if Stage 1 left villain empty))",
    );
    expect(block).toContain(
      "the main opposing figure (do not make them a secret controller if Stage 1 left villain empty)",
    );
    expect(block).not.toContain("the power behind the crisis");
    expect(castPeopleBlock(p, undefined, true)).toContain(
      "the threat: the power behind the crisis; loses if the party succeeds",
    );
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
  it("writes each person's place from the plan and fills in the conflicts nobody named", () => {
    const p = plan();
    const cast = applyPlanToCast(castFor(p), p, placeNames(p));
    const entry = (id: string) =>
      (cast.npcs as Record<string, string>[]).find((e) => e.slot === id)!;
    const antagonist = role(p, "antagonist");
    const ally = role(p, "ally");
    expect(entry(antagonist.id)).toMatchObject({
      operatesAt: `Place ${p.skeleton.climax.at}`,
      opposes: `Person ${ally.id}`,
    });
    expect(entry(ally.id).opposes).toBe("");
    const opposed = p.npcs.filter((q) => entry(q.id).opposes);
    expect(opposed).toHaveLength(2);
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

describe("checkCastPeople with names the plan fixed (#6231)", () => {
  const base = plan();
  const antagonist = role(base, "antagonist");
  const ally = role(base, "ally");
  const rival = role(base, "rival");
  const named = (names: Record<string, string>): AdventurePlan => ({
    ...base,
    npcs: base.npcs.map((q) => (names[q.id] ? { ...q, name: names[q.id] } : q)),
  });
  const villainPlan = named({ [antagonist.id]: "Orson Venn" });
  const castNamed = (names: Record<string, string>) => ({
    npcs: castFor(base).npcs.map((e) => ({
      ...e,
      name: names[e.slot] ?? e.name,
    })),
  });
  const misplaced = (name: string, who: string, own: string, on: string) =>
    `"${name}" is ${who} and belongs on person slot ${own}, not ${on}; give ${on} another name`;

  it.each(["Orson Venn", "Sheriff Orson Venn"])(
    "passes %j on its own slot",
    (name) => {
      const cast = castNamed({ [antagonist.id]: name });
      expect(checkCastPeople(cast, villainPlan)).toEqual([]);
    },
  );

  it("reports a planned name on another slot", () => {
    const cast = castNamed({ [ally.id]: "Sheriff Orson Venn" });
    expect(checkCastPeople(cast, villainPlan)).toEqual([
      misplaced("Orson Venn", "the antagonist", antagonist.id, ally.id),
    ]);
  });

  it("leaves a planned name that appears nowhere to code", () => {
    expect(checkCastPeople(castFor(base), villainPlan)).toEqual([]);
  });

  it("reports both of two swapped names, with a key person's part", () => {
    const p = named({
      [antagonist.id]: "Orson Venn",
      [ally.id]: "Imani Rusk",
    });
    p.npcs = p.npcs.map((q) =>
      q.id === ally.id ? { ...q, part: "protect" as const } : q,
    );
    const cast = castNamed({
      [antagonist.id]: "Imani Rusk",
      [ally.id]: "Orson Venn",
    });
    expect(checkCastPeople(cast, p)).toEqual(
      expect.arrayContaining([
        misplaced("Orson Venn", "the antagonist", antagonist.id, ally.id),
        misplaced(
          "Imani Rusk",
          "the person the objective is about, whom the party must keep safe",
          ally.id,
          antagonist.id,
        ),
      ]),
    );
    expect(checkCastPeople(cast, p)).toHaveLength(2);
  });

  it("passes a group named after the villain beside the villain", () => {
    const cast = castNamed({
      [antagonist.id]: "Orson Venn",
      [ally.id]: "Orson Venn's Riders",
    });
    expect(checkCastPeople(cast, villainPlan).join("\n")).not.toContain(
      "belongs on person slot",
    );
  });

  it("reports the empty slot and the misplaced name together", () => {
    const cast = {
      npcs: castNamed({ [rival.id]: "Orson Venn" }).npcs.filter(
        (e) => e.slot !== antagonist.id,
      ),
    };
    expect(checkCastPeople(cast, villainPlan)).toEqual([
      `person slot ${antagonist.id} (the antagonist) has no npcs entry; write one with "slot": "${antagonist.id}"`,
      misplaced("Orson Venn", "the antagonist", antagonist.id, rival.id),
    ]);
  });

  it("leaves an item holder where the cast put them", () => {
    const names = assetNames(base, [
      { place: "Weir Mill", heldBy: "Oren Pell" },
    ]);
    const [slot] = [...names.people.keys()];
    const other = base.npcs.find((q) => q.id !== slot)!;
    const cast = castNamed({ [other.id]: "Oren Pell" });
    expect(checkCastPeople(cast, base)).toEqual([]);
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
        skeleton: { ...p.skeleton, findAt: empty.id },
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

describe("assetNames", () => {
  it("gives each item's place a place slot, the climax last, and its holder someone there", () => {
    const p = plan();
    const names = assetNames(p, [
      { place: "New Kessel", heldBy: "The Water Board" },
      { place: "the Root Vaults", heldBy: "the hydroponic growers" },
      { place: "New Kessel", heldBy: "the party" },
    ]);
    expect([...names.places.values()]).toEqual([
      "New Kessel",
      "the Root Vaults",
    ]);
    expect([...names.places.keys()]).not.toContain(p.skeleton.climax.at);
    expect([...names.people.values()].sort()).toEqual([
      "The Water Board",
      "the hydroponic growers",
    ]);
    // The party holds things but is never a person slot.
    expect([...names.people.values()]).not.toContain("the party");
  });

  it("names nothing for items without a place or holder", () => {
    const names = assetNames(plan(), [{ place: "", heldBy: "" }]);
    expect(names.places.size + names.people.size).toBe(0);
  });

  it("is told to the cast and written onto the slots", () => {
    const p = plan();
    const names = assetNames(p, [
      { place: "New Kessel", heldBy: "The Water Board" },
    ]);
    const [placeSlot] = [...names.places.keys()];
    const [personSlot] = [...names.people.keys()];
    expect(castPeopleBlock(p, names)).toContain(
      `place slot ${placeSlot} is "New Kessel"`,
    );
    expect(castPeopleBlock(p, names)).toContain(
      `person ${personSlot} is "The Water Board"`,
    );
    const cast = {
      keyLocations: [{ name: "Kessel Town", slot: placeSlot }],
      ...castFor(p),
    };
    const placed = withFixedNames(cast, "keyLocations", names.places);
    expect((placed.keyLocations as { name: string }[])[0]!.name).toBe(
      "New Kessel",
    );
    const people = applyPlanToCast(placed, p, placeNames(p), names.people);
    const entry = (people.npcs as { name: string; slot: string }[]).find(
      (e) => e.slot === personSlot,
    )!;
    expect(entry.name).toBe("The Water Board");
  });

  it("keeps a fixed name where the cast already put it", () => {
    const fixed = new Map([["n2", "New Kessel"]]);
    const cast = {
      keyLocations: [
        { name: "New Kessel", slot: "n1" },
        { name: "Old Dock", slot: "n2" },
      ],
    };
    expect(withFixedNames(cast, "keyLocations", fixed)).toEqual(cast);
  });
});

describe("key people the objective hangs on", () => {
  const ILYRA = { name: "Ilyra Fen", part: "protect" as const };
  const YSELD = { name: "Commander Yseld", part: "persuade" as const };

  it("reads at most three named people and drops what it can't use", () => {
    expect(
      keyPeopleOf({
        keyPeople: [
          ILYRA,
          { name: "the party", part: "protect" },
          { name: "", part: "protect" },
          { name: "Serev Durn", part: "defeat" },
          { name: "ilyra fen", part: "persuade" },
          YSELD,
          { name: "Third Person", part: "protect" },
          { name: "Fourth Person", part: "protect" },
        ],
      }),
    ).toEqual([ILYRA, YSELD, { name: "Third Person", part: "protect" }]);
    expect(keyPeopleOf({})).toEqual([]);
    expect(keyPeopleOf({ keyPeople: "Ilyra" })).toEqual([]);
  });

  it("always gives both a slot, in a plan that is still valid", () => {
    for (const scale of ["short-arc", "campaign-arc"] as const) {
      const { max } = ADVENTURE_SCALE_PROFILES[scale].npcs;
      for (let seed = 1; seed <= 40; seed++) {
        const before = buildAdventurePlan(scale, seeded(seed));
        const p = withKeyPeople(before, [ILYRA, YSELD], max);
        const at = (name: string) => p.npcs.find((q) => q.name === name)?.home;
        expect(at("Ilyra Fen")).toBe(entryNode(p.skeleton)!.id);
        expect(at("Commander Yseld")).toBe(p.skeleton.climax.at);
        expect(validateAdventurePlan(p, scale)).toEqual([]);
      }
    }
  });

  it("meets someone to persuade at the start when they belong there (#6282)", () => {
    const JOELLE = {
      name: "Joelle Ibarra",
      part: "persuade",
      meet: "start",
    };
    const [joelle] = keyPeopleOf({ keyPeople: [JOELLE] });
    expect(joelle).toEqual({
      name: "Joelle Ibarra",
      part: "persuade",
      atStart: true,
    });
    for (const scale of ["one-shot", "short-arc", "campaign-arc"] as const) {
      const { max } = ADVENTURE_SCALE_PROFILES[scale].npcs;
      for (let seed = 1; seed <= 40; seed++) {
        const p = withKeyPeople(
          buildAdventurePlan(scale, seeded(seed)),
          [joelle!],
          max,
        );
        expect(p.npcs.find((q) => q.name === "Joelle Ibarra")!.home).toBe(
          entryNode(p.skeleton)!.id,
        );
        expect(validateAdventurePlan(p, scale)).toEqual([]);
        expect(castPeopleBlock(p)).toContain(
          "the party meets them here at the start",
        );
      }
    }
  });

  it("keeps someone to persuade at the climax for any other answer (#6282)", () => {
    for (const meet of ["climax", "", undefined, "the start of the story", 1]) {
      const people = keyPeopleOf({ keyPeople: [{ ...YSELD, meet }] });
      expect(people).toEqual([YSELD]);
      const p = withKeyPeople(plan(), people, 6);
      expect(p.npcs.find((q) => q.name === YSELD.name)!.home).toBe(
        p.skeleton.climax.at,
      );
      expect(castPeopleBlock(p)).not.toContain(
        "the party meets them here at the start",
      );
    }
  });

  it("meets someone to protect where the objective's target is found", () => {
    const p = plan();
    const place = locationNodes(p.skeleton).find(
      (n) => n.role !== "entry" && n.id !== p.skeleton.climax.at,
    )!;
    const marked = {
      ...p,
      skeleton: { ...p.skeleton, findAt: place.id },
    };
    const q = withKeyPeople(marked, [ILYRA], 6);
    expect(q.npcs.find((n) => n.name)!.home).toBe(place.id);
  });

  it("moves a reused informant to the required home and drops a clue from its old home", () => {
    const before = plan();
    const informant = before.npcs.findLast((npc) => npc.role === "informant")!;
    const clue = before.skeleton.clues.find(
      (item) => item.id === informant.holds,
    );
    expect(clue).toBeDefined();

    const after = withKeyPeople(before, [YSELD], before.npcs.length);
    const assigned = after.npcs.find((npc) => npc.name === YSELD.name)!;

    expect(assigned.id).toBe(informant.id);
    expect(assigned.home).toBe(before.skeleton.climax.at);
    expect(assigned).not.toHaveProperty("holds");
    expect(validateAdventurePlan(after, "campaign-arc")).toEqual([]);
  });

  it("tells the cast who they are and keeps them off an item holder's slot", () => {
    const p = withKeyPeople(plan(), [ILYRA, YSELD], 6);
    const names = assetNames(p, [{ place: "The Vault", heldBy: "Bruni" }]);
    expect([...names.people.values()]).toEqual(
      expect.arrayContaining(["Ilyra Fen", "Commander Yseld", "Bruni"]),
    );
    const block = castPeopleBlock(p, names);
    expect(block).toContain("whom the party must keep safe");
    expect(block).toContain("whose decision the objective hangs on");
    expect(block).toContain('is "Commander Yseld"');
  });

  it("leaves the plan alone when the objective hangs on nobody", () => {
    const p = plan();
    expect(withKeyPeople(p, [], 6)).toBe(p);
  });
});

describe("placeStoryPeople", () => {
  // The clinic adventure: found at the finale, after a midpoint that used her proof.
  const CLINIC = {
    primaryObjective:
      "Find Imani Rusk and persuade her to authorize an independent broadcast.",
    villain: "Soren Pell",
    keyPeople: [
      { name: "Imani Rusk", part: "persuade" },
      { name: "Soren Pell", part: "persuade" },
    ],
  };
  const named = (p: AdventurePlan, name: string) =>
    p.npcs.filter((q) => q.name === name);

  it("meets someone to find and persuade before the climax, and the villain at it", () => {
    for (const scale of ["one-shot", "short-arc", "campaign-arc"] as const) {
      const { max } = ADVENTURE_SCALE_PROFILES[scale].npcs;
      for (let seed = 1; seed <= 40; seed++) {
        const p = placeStoryPeople(
          buildAdventurePlan(scale, seeded(seed)),
          CLINIC,
          max,
        );
        expect(validateAdventurePlan(p, scale)).toEqual([]);
        const [imani, ...others] = named(p, "Imani Rusk");
        expect(others).toEqual([]);
        expect(imani!.home).toBe(findBeatNode(p.skeleton)!.id);
        // Never one of the villain's people, whoever's slot they took over.
        expect(p.factions.find((f) => f.id === imani!.faction)!.stance).toBe(
          "patron",
        );
        expect(named(p, "Soren Pell")).toEqual([
          expect.objectContaining({
            role: "antagonist",
            home: p.skeleton.climax.at,
          }),
        ]);
      }
    }
  });

  it("changes nothing when the situation names nobody and there is nobody to find", () => {
    const p = plan();
    const out = placeStoryPeople(
      p,
      { primaryObjective: "Hold the bridge.", villain: "the party" },
      6,
    );
    expect(out).toEqual(p);
  });

  it("gives the later stages who is met where, with the cast's names", () => {
    const p = placeStoryPeople(plan(), CLINIC, 6);
    const places = placeNames(p);
    const people = new Map(p.npcs.map((q) => [q.id, q.name ?? q.id]));
    const facts = storyFactsBlock(p, places, people);
    const find = places.get(findBeatNode(p.skeleton)!.id);
    const final = places.get(p.skeleton.climax.at);
    expect(facts).toContain(
      `finds "Imani Rusk" at "${find}", not at "${final}"`,
    );
    expect(facts).toMatch(
      /First met in person in the final scene.*"Soren Pell"/,
    );
    expect(storyFactsBlock(p, places, new Map())).toBe("");
  });

  it("marks the person found as the objective's target", () => {
    const p = placeStoryPeople(plan(), CLINIC, 6);
    const cast = applyPlanToCast(castFor(p), p, placeNames(p));
    const targets = (cast.npcs as Record<string, unknown>[]).filter(
      (e) => e.holdsTarget,
    );
    expect(targets.map((e) => e.slot)).toEqual([named(p, "Imani Rusk")[0]!.id]);
  });
});

describe("agendas within a faction (#6242)", () => {
  it("asks each person for their own stake in the faction's aim", () => {
    const block = castPeopleBlock(plan());
    expect(block).toContain("No two people share an agenda");
    expect(block).not.toContain("is their faction's aim, in their own terms");
  });
});
