import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  finaleDecidersLine,
  unnamedDeciderProblems,
  unseenDeciderHint,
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

  const PLACE = "The Salt Court";
  const problems = (parts: object, cast: object = {}, p = plan) =>
    unseenDeciderProblems(bargain, parts as never, cast as never, PLACE, p);

  it("asks for their name and place, and for nobody met at the start", () => {
    const line = finaleDecidersLine(bargain, plan, PLACE);
    expect(line).toContain('must name "Sella Orsenn" and "The Salt Court"');
    const early = planFor({
      ...bargain,
      keyPeople: [{ ...SELLA, meet: "start" }],
    });
    expect(finaleDecidersLine(bargain, early, PLACE)).toBe("");
    expect(finaleDecidersLine(bargain, undefined, PLACE)).toBe("");
    expect(problems(consequences("A fire."), {}, early)).toEqual([]);
  });

  it("flags them when the party cannot learn who they are and where (#6348)", () => {
    for (const parts of [
      consequences("A fire starts."),
      // A name in passing, as in the shared adventure.
      consequences("The bell breaks. Sella Orsenn's order is still missing."),
      consequences("A fire.", "A letter from Orsenn asks for laws."),
      consequences("A fire.", "All roads end at the Salt Court."),
      // Part of another word is not her name.
      consequences("A fire.", "The Sellar floods below the Salt Court."),
    ]) {
      expect(problems(parts)).toEqual([
        expect.stringContaining('hangs on "Sella Orsenn" at "The Salt Court"'),
      ]);
    }
    const quiet = consequences("A fire starts.");
    expect(unseenDeciderHint(bargain, quiet, {}, PLACE, plan)).toContain(
      "resolution failure",
    );
  });

  it("accepts a discovery, or someone met earlier, that says both", () => {
    const told = "Sella Orsenn alone can lift the ban, at the Salt Court.";
    const clue = consequences("A fire.", told);
    expect(problems(clue)).toEqual([]);
    expect(unseenDeciderHint(bargain, clue, {}, PLACE, plan)).toBe("");
    const quiet = consequences("A fire starts.");
    const npcAt = (operatesAt: string) => ({
      npcs: [{ name: "Tam", operatesAt, leverage: told }],
    });
    expect(problems(quiet, npcAt("Ferry Steps"))).toEqual([]);
    // Someone at the final place tells them too late.
    expect(problems(quiet, npcAt("The Salt Court"))).toHaveLength(1);
    const placeCalled = (name: string) => ({
      keyLocations: [{ name, leverage: told }],
    });
    expect(problems(quiet, placeCalled("Ferry Steps"))).toEqual([]);
    expect(problems(quiet, placeCalled(PLACE))).toHaveLength(1);
  });

  it("covers the villain only when the objective names them", () => {
    const hermit = {
      villain: "Bram Wetherick",
      keyPeople: [],
      primaryObjective: "Persuade Bram Wetherick to stand Noll down.",
    };
    const p = planFor(hermit);
    const check = (situation: object) =>
      unseenDeciderProblems(
        situation as never,
        consequences("A fire starts."),
        {},
        PLACE,
        p,
      );
    expect(check(hermit)).toEqual([
      expect.stringContaining('hangs on "Bram Wetherick"'),
    ]);
    expect(check({ ...hermit, primaryObjective: "Save the town." })).toEqual(
      [],
    );
  });
});

describe("an ending that hangs on nobody in particular (#6411)", () => {
  const problems = (primaryObjective: string, keyPeople: unknown[] = []) =>
    unnamedDeciderProblems({ primaryObjective, keyPeople });

  it.each([
    "Ring the bell after a villager publicly offers a true apology to someone they have wronged.",
    "Persuade one of the elders to open the gate.",
    "End the curse by having someone in the crowd confess before dawn.",
  ])("asks for a name: %s", (objective) =>
    expect(problems(objective)[0]).toContain("nobody in particular"),
  );

  it.each([
    "Persuade Sella Orsenn to apologise before the third bell.",
    "Bring the bell to the market before another villager is lost.",
    "Stop the flood before someone drowns.",
  ])("leaves alone: %s", (objective) =>
    expect(problems(objective)).toEqual([]),
  );

  it("accepts the wording once a key person is named", () =>
    expect(
      problems("Have a villager apologise at the market.", [SELLA]),
    ).toEqual([]));
});
