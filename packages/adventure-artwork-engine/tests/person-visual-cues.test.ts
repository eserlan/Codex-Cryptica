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

  it("does not treat unknown compound environment labels or multi-word descriptors as person attributes", () => {
    expect(
      projectPersonVisualCues({
        structuredCues: [
          "old road",
          "wizard's apprentice",
          "silver hair",
          "old mill",
          "Mira Vale",
        ],
      }),
    ).toMatchObject({
      primaryCues: [],
      demographicCues: [],
    });
  });
});

it("distinguishes unmapped structured person labels from open kebab-case descriptors", () => {
  expect(
    projectPersonVisualCues({
      structuredCues: ["human", "smuggler", "clockwork-smith"],
    }).primaryCues,
  ).toEqual(["human", "smuggler", "clockwork-smith"]);
  expect(hasUnmappedPersonCue(["human", "smuggler", "clockwork-smith"])).toBe(
    false,
  );
  expect(hasUnmappedPersonCue(["half-elf", "female guard", "forest"])).toBe(
    false,
  );
  expect(hasUnmappedPersonCue(["", " "])).toBe(false);
  expect(hasUnmappedPersonCue(["mystery artisan"])).toBe(true);
  expect(
    hasUnmappedPersonCue([
      "table-card",
      "wizard's apprentice",
      "mystery artisan",
    ]),
  ).toBe(true);
});

it("resolves runtime aliases in projectPersonVisualCues and hasUnmappedPersonCue (#5991)", () => {
  const aliases = {
    warrior: "fighter",
    "town-watchman": "guard",
    "bad-meta": "table-card",
  };
  expect(
    projectPersonVisualCues({
      structuredCues: ["Warrior"],
      aliases,
    }).primaryCues,
  ).toEqual(["fighter"]);

  expect(
    projectPersonVisualCues({
      labels: ["Town Watchman"],
      aliases,
    }).primaryCues,
  ).toEqual(["guard"]);

  expect(
    projectPersonVisualCues({
      facts: ["A warrior awaits at the gate."],
      aliases,
    }).primaryCues,
  ).toEqual(["fighter"]);

  expect(hasUnmappedPersonCue(["Town Watchman"], aliases)).toBe(false);
  expect(hasUnmappedPersonCue(["bad-meta"], aliases)).toBe(true);
});

it("keeps explicit featureCues, settingCues, moodCues, and timeCues out of primaryCues", () => {
  expect(
    projectPersonVisualCues({
      structuredCues: ["nomad", "male", "adult"],
      featureCues: ["oil-stained", "scarred"],
      settingCues: ["culvert", "alley"],
      moodCues: ["tense"],
      timeCues: ["night"],
    }),
  ).toEqual({
    primaryCues: ["nomad"],
    demographicCues: ["male", "adult"],
    featureCues: ["oil-stained", "scarred"],
    settingCues: ["culvert", "alley"],
    moodCues: ["tense"],
    timeCues: ["night"],
  });
});

it("treats an unknown multi-word phrase as unmapped, not as a person's role", () => {
  // The shared normaliser keeps such phrases for places; here they may be names.
  expect(
    projectPersonVisualCues({
      structuredCues: ["Mira Vale", "silver hair", "ledger-keeper"],
    }).primaryCues,
  ).toEqual(["ledger-keeper"]);
  expect(hasUnmappedPersonCue(["Mira Vale"])).toBe(true);
  expect(hasUnmappedPersonCue(["ledger-keeper"])).toBe(false);
});
