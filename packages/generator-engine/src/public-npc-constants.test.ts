import { describe, expect, it } from "vitest";
import {
  isArtworkCue,
  PORTRAIT_EXPRESSION_CUES,
  sanitizePublicGeneratorCues,
} from "@codex/adventure-artwork-engine";
import {
  buildNpcVisualCuesInstruction,
  npcConfig,
  npcThemeConfig,
} from "./public-npc-constants";

function collectNpcCuratedOptions(): string[] {
  const all = new Set<string>([
    ...npcConfig.races,
    ...npcConfig.roles,
    ...npcConfig.backgrounds,
  ]);
  for (const list of Object.values(npcThemeConfig.ancestries)) {
    for (const item of list) all.add(item);
  }
  for (const list of Object.values(npcThemeConfig.roles)) {
    for (const item of list) all.add(item);
  }
  for (const list of Object.values(npcThemeConfig.backgrounds)) {
    for (const item of list) all.add(item);
  }
  return [...all];
}

describe("public-npc-constants open artwork cue normalization (#5977)", () => {
  it("normalizes every curated race, role, and background option into a valid kebab-case cue", () => {
    const options = collectNpcCuratedOptions();
    expect(options.length).toBeGreaterThan(20);
    for (const option of options) {
      const cues = sanitizePublicGeneratorCues({
        curatedFields: [option],
      });
      expect(cues, `Option "${option}" failed normalization`).toHaveLength(1);
      expect(isArtworkCue(cues[0]!)).toBe(true);
    }
  });

  it("maps tricky punctuation/slash options to clean canonical cues", () => {
    expect(
      sanitizePublicGeneratorCues({
        curatedFields: [
          "Human (United Earth)",
          "Comp/Con Handler",
          "Manipulator / Infiltrator",
          "Cybernetic Collective Escapee",
        ],
      }),
    ).toEqual([
      "human",
      "comp-con-handler",
      "infiltrator",
      "cybernetic-collective-escapee",
    ]);
  });

  it("instructs features and setting to reflect active role rather than past background trade props or workspaces", () => {
    for (const isHumanOnly of [false, true]) {
      const instruction = buildNpcVisualCuesInstruction(isHumanOnly);
      const parsed = JSON.parse(instruction) as Record<string, string[]>;
      expect(Object.keys(parsed)).toEqual([
        "primary",
        "demographics",
        "features",
        "setting",
        "mood",
        "time",
      ]);
      expect(parsed.features[0]).toContain("active role");
      expect(parsed.features[0]).toContain("not past background trade props");
      expect(parsed.features[0]).toContain("leather-apron");
      expect(parsed.setting[0]).toContain("active role");
      expect(parsed.setting[0]).toContain("not past background workspaces");
      expect(parsed.setting[0]).toContain("forge");
    }
  });

  it("asks for one expression from the studio's list and keeps secrets out of the bearing (#6365)", () => {
    const { mood } = JSON.parse(buildNpcVisualCuesInstruction(false)) as {
      mood: string[];
    };
    for (const cue of PORTRAIT_EXPRESSION_CUES) expect(mood[0]).toContain(cue);
    expect(mood[0]).toContain(
      "exactly one expression that shows their alignment",
    );
    expect(mood[0]).toContain("never hint at a GM secret");
  });

  it("draws different poses for each character and names three distinct ones of each kind (#6371)", () => {
    const moodFor = (values: number[]) => {
      let i = 0;
      const { mood } = JSON.parse(
        buildNpcVisualCuesInstruction(
          false,
          () => values[i++ % values.length]!,
        ),
      ) as { mood: string[] };
      return mood[0]!;
    };
    const choices = (text: string) =>
      [...text.matchAll(/best: ([^.]+)\./g)].map((match) =>
        match[1]!.split(", "),
      );
    // 0 and just under 1 are the ends of the range a random source returns.
    for (const values of [[0], [0.999999], [0.2, 0.7, 0.4]]) {
      const lists = choices(moodFor(values));
      expect(lists).toHaveLength(2);
      for (const list of lists) {
        expect(new Set(list).size).toBe(3);
        expect(list).not.toContain("undefined");
      }
    }
    expect(choices(moodFor([0]))).not.toEqual(choices(moodFor([0.999999])));
    expect(moodFor([0])).toContain("never a repeated movement");
  });
});
