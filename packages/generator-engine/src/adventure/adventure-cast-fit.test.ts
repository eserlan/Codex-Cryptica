import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  doubledPeopleProblems,
  leftOutPlaceProblems,
  withFixedPlaces,
  withoutExtraPeople,
} from "./adventure-cast-fit";
import { type AdventurePlan, buildAdventurePlan } from "./adventure-plan";
import { castPeopleBlock } from "./adventure-plan-cast";
import { ADVENTURE_SCALE_PROFILES } from "./adventure-scale";

const MAX = ADVENTURE_SCALE_PROFILES["campaign-arc"].npcs.max;
const plan = (): AdventurePlan => buildAdventurePlan("campaign-arc", seeded(3));
const people = (p: AdventurePlan) =>
  p.npcs.map((q) => ({ slot: q.id, name: `Person ${q.id}` }));
const factions = (p: AdventurePlan) =>
  p.factions.map((f) => ({ slot: f.id, name: `Faction ${f.id}` }));

describe("withoutExtraPeople (#6253)", () => {
  it("drops factions written as people when everyone planned is there", () => {
    const p = plan();
    const cast = { npcs: [...factions(p), ...people(p)] };
    expect(withoutExtraPeople(cast, p, MAX).npcs).toEqual(people(p));
  });

  it("keeps one entry for a doubled person, the one with the planned name", () => {
    const p = plan();
    p.npcs[0] = { ...p.npcs[0]!, name: "Ysolde Nacre" };
    const [first, ...rest] = people(p);
    const right = { ...first!, name: "Ysolde Nacre" };
    const cast = { npcs: [first, right, ...rest] };
    expect(withoutExtraPeople(cast, p, MAX).npcs).toEqual([right, ...rest]);
    expect(doubledPeopleProblems(cast, p)).toEqual([]);
  });

  it("drops extras from a cast over the limit, leaving the gap to be reported", () => {
    const p = plan();
    const present = people(p).slice(1);
    const extras = [1, 2, 3].map((n) => ({ slot: `x${n}`, name: `X ${n}` }));
    const cast = { npcs: [...present, ...extras] };
    expect(cast.npcs.length).toBeGreaterThan(MAX);
    expect(withoutExtraPeople(cast, p, MAX).npcs).toEqual(present);
  });

  it("leaves a cast within the limit alone when someone planned is missing", () => {
    const p = plan();
    const cast = { npcs: people(p).map(({ name }) => ({ name })) };
    expect(withoutExtraPeople(cast, p, MAX)).toBe(cast);
  });

  it("tells the cast stage that factions get no entry", () => {
    expect(castPeopleBlock(plan())).toContain(
      "never write an npcs entry for one",
    );
  });
});

describe("withFixedPlaces (#6254)", () => {
  const card = (slot: string, name: string) => ({
    slot,
    name,
    description: `About ${name}.`,
  });
  const bySlot = (cast: Record<string, unknown>) =>
    Object.fromEntries(
      (cast.keyLocations as ReturnType<typeof card>[]).map((c) => [
        c.slot,
        c.name,
      ]),
    );

  it("keeps a fixed name on the wrong slot and gives the missing one the free slot", () => {
    const fixed = new Map([
      ["n1", "Flooded Undercroft"],
      ["n2", "Outer Gate"],
    ]);
    const cast = {
      keyLocations: [card("n1", "Outer Gate"), card("n2", "Silt Refectory")],
    };
    const placed = withFixedPlaces(cast, fixed);
    expect((placed.keyLocations as unknown[])[0]).toEqual(
      card("n1", "Outer Gate"),
    );
    expect(bySlot(placed).n2).toBe("Flooded Undercroft");
    expect(leftOutPlaceProblems(cast, fixed)).toEqual([
      '"Flooded Undercroft" has no keyLocations card; make slot n2 that place, with its name and a description to match',
    ]);
  });

  it("follows a longer chain of moved names", () => {
    const fixed = new Map([
      ["n1", "Undercroft"],
      ["n2", "Outer Gate"],
      ["n3", "Bell Tower"],
    ]);
    const cast = {
      keyLocations: [
        card("n1", "Outer Gate"),
        card("n2", "Bell Tower"),
        card("n3", "Silt Refectory"),
      ],
    };
    expect(bySlot(withFixedPlaces(cast, fixed))).toEqual({
      n1: "Outer Gate",
      n2: "Bell Tower",
      n3: "Undercroft",
    });
  });

  it("changes nothing and asks for nothing when two names are only swapped", () => {
    const fixed = new Map([
      ["n1", "Undercroft"],
      ["n2", "Outer Gate"],
    ]);
    const cast = {
      keyLocations: [card("n1", "Outer Gate"), card("n2", "Undercroft")],
    };
    expect(withFixedPlaces(cast, fixed)).toEqual(cast);
    expect(leftOutPlaceProblems(cast, fixed)).toEqual([]);
  });

  it("writes the exact name over a looser one on its own slot", () => {
    const cast = { keyLocations: [card("n1", "The Old Assay Office")] };
    const fixed = new Map([["n1", "Assay Office"]]);
    expect(bySlot(withFixedPlaces(cast, fixed)).n1).toBe("Assay Office");
    expect(leftOutPlaceProblems(cast, fixed)).toEqual([]);
  });

  it("leaves a longer name alone when another card has the exact one", () => {
    const cast = {
      keyLocations: [
        card("n1", "Dunmore Spring Ranch"),
        card("n2", "The Dunmore Spring"),
      ],
    };
    const fixed = new Map([["n1", "The Dunmore Spring"]]);
    expect(withFixedPlaces(cast, fixed)).toEqual(cast);
  });

  it("gives two left-out places a slot each when both lead to the same one", () => {
    const fixed = new Map([
      ["n1", "Undercroft"],
      ["n2", "Outer Gate"],
      ["n3", "Bell Tower"],
    ]);
    const cast = {
      keyLocations: [
        card("n1", "Bell Tower"),
        card("n2", "Bell Tower Annex"),
        card("n3", "Silt Refectory"),
        card("n4", "Reed Causeway"),
      ],
    };
    expect(bySlot(withFixedPlaces(cast, fixed))).toEqual({
      n1: "Bell Tower",
      n2: "Bell Tower Annex",
      n3: "Undercroft",
      n4: "Outer Gate",
    });
    expect(leftOutPlaceProblems(cast, fixed)).toHaveLength(2);
  });

  it("ends when a name sits on two slots", () => {
    const fixed = new Map([
      ["n1", "Undercroft"],
      ["n2", "Outer Gate"],
    ]);
    const cast = {
      keyLocations: [card("n1", "Outer Gate"), card("n2", "Outer Gate")],
    };
    expect(leftOutPlaceProblems(cast, fixed)).toHaveLength(1);
  });
});
