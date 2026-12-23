import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  finaleDecidersLine,
  unseenDeciderProblems,
  withEarlyBargainer,
} from "./adventure-key-people";
import { type AdventurePlan, buildAdventurePlan } from "./adventure-plan";
import { keyPeopleOf, placeStoryPeople } from "./adventure-plan-cast";
import { entryNode } from "./adventure-skeleton-graph";

const SELLA = { name: "Sella Orsenn", part: "persuade", meet: "climax" };
const JORREN = {
  name: "Warden Jorren Wyrmholt",
  part: "persuade",
  meet: "climax",
};
const bargain = {
  primaryObjective: "Secure a settlement accepted by both sides.",
  coldOpen: "Riders lower their spears at strangers in blue wool.",
  initialSituation: "Jorren’s riders have closed the road.",
  keyPeople: [SELLA, JORREN],
};
const planFor = (situation: Record<string, unknown>, seed = 3): AdventurePlan =>
  placeStoryPeople(buildAdventurePlan("short-arc", seeded(seed)), situation, 6);
const homeOf = (p: AdventurePlan, name: string) =>
  p.npcs.find((n) => n.name === name)?.home;
const starters = (situation: Record<string, unknown>) =>
  keyPeopleOf(situation)
    .filter((p) => p.atStart)
    .map((p) => p.name);

describe("withEarlyBargainer (#6315)", () => {
  it("starts with the side the opening shows, and leaves the other", () => {
    const out = withEarlyBargainer(bargain);
    expect(starters(out)).toEqual([JORREN.name]);
    for (let seed = 1; seed <= 20; seed++) {
      const p = planFor(out, seed);
      expect(homeOf(p, JORREN.name)).toBe(entryNode(p.skeleton)!.id);
      expect(homeOf(p, SELLA.name)).toBe(p.skeleton.climax.at);
    }
    expect(bargain.keyPeople[1]!.meet).toBe("climax");
  });

  it("starts with the first when the opening shows neither", () => {
    expect(
      starters(withEarlyBargainer({ ...bargain, initialSituation: "" })),
    ).toEqual([SELLA.name]);
  });

  it("changes nothing for one person, or when one is already met early", () => {
    for (const keyPeople of [
      [],
      [SELLA],
      [SELLA, { ...JORREN, part: "protect" }],
      [SELLA, { ...JORREN, meet: "start" }],
    ]) {
      const situation = { ...bargain, keyPeople };
      expect(withEarlyBargainer(situation)).toBe(situation);
    }
  });
});

describe("someone who waits at the finale is known before it (#6315)", () => {
  const plan = planFor({ ...bargain, keyPeople: [SELLA] });
  const beat = (trigger: string) => ({ trigger, consequence: "It worsens." });
  const consequences = (first: string, discovery = "A torn map.") => ({
    escalationBeats: [beat(first), beat("Sella Orsenn hears the terms.")],
    discoveries: [{ title: "Clue", text: discovery }],
  });

  it("asks for them by name, and for nobody who is met at the start", () => {
    expect(finaleDecidersLine(plan)).toContain('"Sella Orsenn"');
    const early = planFor({
      ...bargain,
      keyPeople: [{ ...SELLA, meet: "start" }],
    });
    expect(finaleDecidersLine(early)).toBe("");
    expect(finaleDecidersLine(undefined)).toBe("");
    expect(unseenDeciderProblems({}, consequences("A fire."), early)).toEqual(
      [],
    );
  });

  it("flags them when only the last act names them", () => {
    expect(
      unseenDeciderProblems({}, consequences("A fire starts."), plan),
    ).toEqual([expect.stringContaining('hangs on "Sella Orsenn"')]);
    // Part of another word is not her name.
    expect(
      unseenDeciderProblems({}, consequences("The Sellar floods."), plan),
    ).toHaveLength(1);
  });

  it("accepts an earlier act, a discovery or the midpoint naming them", () => {
    const quiet = consequences("A fire starts.");
    for (const [situation, parts] of [
      [{}, consequences("An envoy brings Sella’s demand.")],
      [{}, consequences("A fire.", "A letter from “Orsenn” asks for laws.")],
      [{ midpointTurn: "Sella's people cross the road." }, quiet],
    ] as const) {
      expect(unseenDeciderProblems(situation, parts, plan)).toEqual([]);
    }
  });
});
