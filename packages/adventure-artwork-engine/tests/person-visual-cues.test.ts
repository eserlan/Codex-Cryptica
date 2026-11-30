import { describe, expect, it } from "vitest";
import {
  hasUnmappedPersonCue,
  projectPersonVisualCues,
} from "../src/person-visual-cues";

describe("visible subject descriptors", () => {
  it.each([
    ["A blacksmith who killed a wizard.", ["smith"]],
    ["A guard, not an orc.", ["guard"]],
    ["An elven ranger.", ["elf", "ranger"]],
    ["A guard and an orc.", ["guard"]],
    ["The wizard's servant.", []],
    ["An orc-wizard, a dwarf-friend.", ["orc", "wizard"]],
    ["A dwarf friend of an elf.", ["dwarf"]],
    ["Not an orc, but a guard.", []],
    ["An herbalist awaits the wizard.", ["healer"]],
    ["A tavern keeper.", ["innkeeper"]],
  ])("extracts only the subject from %s", (text, expected) => {
    expect(projectPersonVisualCues({ facts: [text] }).primaryCues).toEqual(
      expected,
    );
  });

  it("does not treat unknown compound environment labels as person attributes", () => {
    expect(
      projectPersonVisualCues({
        structuredCues: ["old road", "wizard's apprentice"],
      }),
    ).toMatchObject({
      primaryCues: [],
      demographicCues: [],
    });
  });
});

it("distinguishes unmapped structured person labels from known compound descriptors", () => {
  expect(hasUnmappedPersonCue(["human", "smuggler"])).toBe(true);
  expect(hasUnmappedPersonCue(["half-elf", "female guard", "forest"])).toBe(
    false,
  );
  expect(hasUnmappedPersonCue(["", " "])).toBe(false);
  expect(hasUnmappedPersonCue(["clockwork-smith"])).toBe(true);
});
