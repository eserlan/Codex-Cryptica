import { describe, expect, it } from "vitest";
import {
  isArtworkCue,
  sanitizePublicGeneratorCues,
} from "@codex/adventure-artwork-engine";
import { npcConfig, npcThemeConfig } from "./public-npc-constants";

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
});
