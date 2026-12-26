import { describe, expect, it } from "vitest";
import { seeded } from "../business-test-helpers";
import {
  finaleCompanyLine,
  leftBehindProblems,
} from "./adventure-finale-company";
import { fundingLine, fundingProblems } from "./adventure-funding";
import { retoldTurnLine, withRetoldTurn } from "./adventure-midpoint-retold";
import { midpointAct, midpointPlaces } from "./adventure-journey";
import { type AdventurePlan, buildAdventurePlan } from "./adventure-plan";
import { placeStoryPeople } from "./adventure-plan-cast";
import { buildRandomSkeleton } from "./adventure-shapes";

/** "The Recipe Beneath the Static" (#6414). */
const situation = {
  primaryObjective:
    "Secure a compact signed by Sera Ilyan and Bex Rami that funds residents' food access.",
  villain: "Rovan Kest",
  midpointTurn:
    "Sera serves a memory-meal and the café's screens show a fragment.",
  keyPeople: [
    { name: "Sera Ilyan", part: "persuade", meet: "start" },
    { name: "Bex Rami", part: "persuade", meet: "climax" },
  ],
};
const PLACE = "Meridian Staging Ground";

describe("the midpoint turn is told once (#6414)", () => {
  const ACTS = 3;
  const skeleton = Array.from({ length: 30 }, (_, i) =>
    buildRandomSkeleton("short-arc", seeded(i + 1)),
  )
    .map((s) => ({ ...s, midpointAt: midpointPlaces(s, ACTS)[0] }))
    .find((s) => midpointAct(s, ACTS))!;
  const names = new Map(skeleton.nodes.map((n) => [n.id, `Hall ${n.id}`]));
  const place = names.get(skeleton.midpointAt!)!;
  const retell = (midpointTurn: unknown) =>
    withRetoldTurn(situation, { midpointTurn }, skeleton, names, ACTS)
      .midpointTurn;

  it("asks for the turn at its act's place, and uses that telling", () => {
    expect(retoldTurnLine(skeleton, names, ACTS)).toContain(`"${place}"`);
    const turn = `At ${place}, Sera shows the fragment on a test rig, and no meal is served.`;
    expect(retell(turn)).toBe(turn);
  });

  it.each([
    ["missing", undefined],
    ["set nowhere", "Sera shows the fragment on a test rig."],
    ["only the place", place],
    [
      "opening a road the map lacks",
      `At ${place}, the rig opens a hidden path to the tower.`,
    ],
  ])("keeps the first telling when the new one is %s", (_, turn) => {
    expect(retell(turn)).toBe(situation.midpointTurn);
  });

  it("asks for nothing when no act has the turn", () => {
    const none = { ...skeleton, midpointAt: undefined };
    expect(retoldTurnLine(none, names, ACTS)).toBe("");
  });
});

describe("people the ending needs get to it (#6414)", () => {
  const plan: AdventurePlan = placeStoryPeople(
    buildAdventurePlan("short-arc", seeded(3)),
    situation,
    6,
  );
  const left = (trigger: string) =>
    leftBehindProblems({ escalationBeats: [{ trigger }] }, plan, PLACE);

  it("asks about whoever starts elsewhere, not whoever waits there", () => {
    expect(finaleCompanyLine(plan, PLACE)).toContain("Sera Ilyan");
    expect(finaleCompanyLine(plan, PLACE)).not.toContain("Bex Rami");
    const problems = left("At the gallery, Sera agrees to the terms.");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("Sera Ilyan");
  });

  it.each([
    "Sera comes with the crew to the staging ground.",
    "The crew escorts Bex and Sera to the console.",
  ])("accepts %j", (line) => expect(left(line)).toEqual([]));

  it("leaves somebody to rescue to the objective", () => {
    const rescue = placeStoryPeople(
      buildAdventurePlan("short-arc", seeded(3)),
      {
        ...situation,
        keyPeople: [{ name: "Riven Saye", part: "protect", meet: "start" }],
      },
      6,
    );
    expect(finaleCompanyLine(rescue, PLACE)).toBe("");
  });

  it("is silent without a plan", () => {
    expect(finaleCompanyLine(undefined, PLACE)).toBe("");
    expect(leftBehindProblems({}, undefined, PLACE)).toEqual([]);
  });
});

describe("an objective that needs money has somebody who can pay (#6414)", () => {
  const cast = (leverage: string, name = "Ivo Dast") => ({
    npcs: [{ name, leverage }],
  });

  it("reports a cast where people only want to be paid, or only the villain can pay", () => {
    expect(fundingLine(situation)).toContain("can provide it");
    expect(
      fundingProblems(situation, cast("His crew wants a paid guarantee.")),
    ).toHaveLength(1);
    expect(
      fundingProblems(situation, cast("He can fund it all.", "Rovan Kest")),
    ).toHaveLength(1);
  });

  it("accepts somebody who can pay at a price", () => {
    expect(
      fundingProblems(
        situation,
        cast("She can pay for a year of meals, if the port keeps its berth."),
      ),
    ).toEqual([]);
  });

  it("is silent when the objective needs no money", () => {
    const other = { primaryObjective: "Return the bell to the shrine." };
    expect(fundingLine(other)).toBe("");
    expect(fundingProblems(other, cast(""))).toEqual([]);
  });
});
