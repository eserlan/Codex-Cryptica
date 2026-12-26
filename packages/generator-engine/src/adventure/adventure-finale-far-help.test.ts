import { describe, expect, it } from "vitest";
import {
  farHelpHint,
  farHelpLine,
  farHelpProblems,
} from "./adventure-finale-far-help";

/** "The Seat for the Unseen" (#6460). */
const cast = {
  npcs: [
    { name: "Myung Kade", operatesAt: "Neonward Arcade Food Court" },
    { name: "Rika Morrow", operatesAt: "Neonward Arcade Rooftop Relay" },
    { name: "Kito Rhee", operatesAt: "Lensworks Annex" },
  ],
};
const ACTS = [
  "Neonward Arcade Food Court",
  "Glasshouse Assembly",
  "Glasshouse Assembly",
  "Neonward Arcade Rooftop Relay",
];
const scene = (situation: string) => ({ climaxSetPieces: [{ situation }] });
const inScene = (situation: string) =>
  farHelpProblems(scene(situation), cast, ACTS);

describe("the ending needs nobody the acts leave out (#6460)", () => {
  it("tells the writer who no act visits, or nothing when all are met", () => {
    const line = farHelpLine(cast, ACTS);
    expect(line).toContain('"Kito Rhee" at "Lensworks Annex"');
    expect(line).not.toContain("Myung Kade");
    expect(line).not.toContain("Rika Morrow");
    expect(farHelpLine(cast, [...ACTS, "Lensworks Annex"])).toBe("");
  });

  it.each([
    "Myung must choose to release the source key, Kito must explain the consent rules, and enough trusted users must agree.",
    "The party must protect Yejin, persuade Myung to release the key, have Kito explain the consent rules, and get users to agree.",
    "The source key, Kito’s explanation, and their consent must all come together here.",
  ])("reports %j", (line) => {
    const problems = inScene(line);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('needs "Kito Rhee"');
    expect(problems[0]).toContain('"Lensworks Annex"');
  });

  it("reads the last act, but not the ones before it", () => {
    const need = { trigger: "At the relay, Kito must explain the rules." };
    const calm = { trigger: "At the relay, the wind rises." };
    const problems = (...escalationBeats: object[]) =>
      farHelpProblems({ escalationBeats }, cast, ACTS);
    expect(problems(calm, need)).toHaveLength(1);
    expect(problems(need, calm)).toEqual([]);
  });

  it.each([
    "Myung must release the source key before the blackout ends.",
    "Kito waves from the far roof as the wind rises.",
    "The party must read out the rules, though Kito can explain them faster.",
    "Someone must explain the rules: Kito, if he came, or Myung.",
    "Rika must decide whether to stand down.",
  ])("accepts %j", (line) => expect(inScene(line)).toEqual([]));

  it("is silent without fixed places, a cast or an ending", () => {
    const need = scene("Kito must explain the consent rules.");
    expect(farHelpLine(cast, [])).toBe("");
    expect(farHelpProblems(need, cast, [])).toEqual([]);
    expect(farHelpProblems(need, {}, ACTS)).toEqual([]);
    expect(farHelpProblems({}, cast, ACTS)).toEqual([]);
  });

  it("passes only what is left to the final check", () => {
    expect(
      farHelpHint(scene("Kito must explain the rules."), cast, ACTS),
    ).toContain("Kito Rhee");
    expect(farHelpHint(scene("The wind rises."), cast, ACTS)).toBe("");
  });
});
