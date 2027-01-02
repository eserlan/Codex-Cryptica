import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import { planActPlaces } from "./adventure-journey";
import { buildRandomSkeleton } from "./adventure-shapes";
import {
  actPeopleLine,
  actPlaceProblems,
  actPlacesLine,
  castActsLine,
  withActPlaces,
} from "./adventure-act-places";

const NAMES = new Map([
  ["a", "Mill Yard"],
  ["b", "The Charcoal Camp"],
  ["c", "Mothglass Grove"],
]);
const PLACES = [...NAMES.values()];
const acts = (...triggers: unknown[]) => ({
  escalationBeats: triggers.map((trigger) => ({ trigger, consequence: "x" })),
});

describe("actPeopleLine (#6350)", () => {
  it("names who is at each act's place, and says when nobody is", () => {
    const cast = {
      npcs: [
        { name: "Joryn Pell", operatesAt: "Mill Yard" },
        { name: "Una Marsh", operatesAt: "mill yard" },
        { name: "Tam Hollis", operatesAt: "Mothglass Grove" },
        { name: "Bree Colt", operatesAt: "A side trip" },
      ],
    };
    // Two acts at one place list it once.
    const line = actPeopleLine(cast, [...PLACES, "Mothglass Grove"]);
    expect(line).toContain(
      'at "Mill Yard": "Joryn Pell", "Una Marsh"; at "The Charcoal Camp": nobody from the cast; at "Mothglass Grove": "Tam Hollis". ',
    );
    expect(line).not.toContain("Bree Colt");
    expect(actPeopleLine(cast, [])).toBe("");
  });
});

describe("an act whose trigger is only its title (#6350)", () => {
  it("keeps a trigger, naming the act's place", () => {
    const beat = {
      phase: "Act I: The Petition",
      trigger: "Act I: The Petition.",
      consequence: "x",
    };
    const fixed = withActPlaces({ escalationBeats: [beat] }, PLACES, NAMES);
    expect(fixed.escalationBeats).toEqual([
      { ...beat, trigger: "At Mill Yard." },
    ]);
  });
});

describe("acts held to their places (#6343)", () => {
  it("tells the writer where each act happens, or nothing without a plan", () => {
    expect(actPlacesLine(PLACES)).toContain(
      'act 1 at "Mill Yard", act 2 at "The Charcoal Camp", act 3 at "Mothglass Grove"',
    );
    expect(actPlacesLine([])).toBe("");
  });

  it("flags only a scene set at another place", () => {
    expect(
      actPlaceProblems(
        acts(
          "The wheel stops.",
          "At Mothglass Grove, the roots stir.",
          "From Mill Yard the party reaches Mothglass Grove.",
        ),
        PLACES,
        NAMES,
      ),
    ).toEqual([
      expect.stringContaining(
        'escalationBeats[1] is set at "Mothglass Grove", but that act happens at "The Charcoal Camp"',
      ),
    ]);
  });

  it("flags a scene that only mentions its own place", () => {
    const d = acts(
      "At Mill Yard, it rains.",
      "At Mill Yard, after leaving The Charcoal Camp, the party rests.",
      "At the Mothglass Grove, news comes from Mill Yard.",
    );
    expect(actPlaceProblems(d, PLACES, NAMES)).toEqual([
      expect.stringContaining('escalationBeats[1] is set at "Mill Yard"'),
    ]);
  });

  it("lets the first of two acts at one place stay where the party was", () => {
    const shared = ["Mill Yard", "The Charcoal Camp", "The Charcoal Camp"];
    expect(actPlacesLine(shared)).toContain(
      'act 1 at "Mill Yard", act 2 at "The Charcoal Camp" or "Mill Yard", act 3 at "The Charcoal Camp"',
    );
    const at = (...ids: string[]) => acts(...ids.map((id) => `At ${id}, x.`));
    expect(
      actPlaceProblems(
        at("Mill Yard", "Mill Yard", "The Charcoal Camp"),
        shared,
        NAMES,
      ),
    ).toEqual([]);
    expect(
      actPlaceProblems(
        at("Mill Yard", "The Charcoal Camp", "Mill Yard"),
        shared,
        NAMES,
      ),
    ).toHaveLength(1);
  });

  it("adds a missing place and leaves everything else alone", () => {
    const d = acts("The wheel stops.", "At Mill Yard, it rains.", "", "Extra.");
    expect(
      (
        withActPlaces(d, PLACES, NAMES).escalationBeats as { trigger: string }[]
      ).map((b) => b.trigger),
    ).toEqual([
      "At Mill Yard: The wheel stops.",
      "At Mill Yard, it rains.",
      "",
      "Extra.",
    ]);
    expect(withActPlaces(d, [], NAMES)).toBe(d);
  });

  it("removes a word on skipping the opening place, and no other", () => {
    const beat = (consequence: string) => ({
      escalationBeats: [{ trigger: "At Mill Yard, it rains.", consequence }],
    });
    const after = (consequence: string) =>
      (
        withActPlaces(beat(consequence), PLACES, NAMES).escalationBeats as {
          consequence: string;
        }[]
      )[0]!.consequence;
    expect(
      after("The bell falls. If they never go to Mill Yard, the chips stay."),
    ).toBe("The bell falls.");
    const other =
      "It ends. If they never go to The Charcoal Camp, Ulla leaves.";
    expect(after(other)).toBe(other);
    // Never leaves an act without its consequence.
    const only = "If they never go to Mill Yard, the chips stay.";
    expect(after(only)).toBe(only);
  });

  it("tells the cast the acts' places by slot, or nothing without a journey", () => {
    const s = buildRandomSkeleton("one-shot", seeded(7919));
    const places = planActPlaces(s, 3)!;
    const line = castActsLine(s, 3);
    expect(line).toContain([...new Set(places)].join(", "));
    expect(line).toContain("never only at a later place");
    expect(castActsLine({ ...s, links: [] }, 3)).toBe("");
  });
});
