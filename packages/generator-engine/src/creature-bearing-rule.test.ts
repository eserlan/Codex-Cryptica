import { describe, expect, it } from "vitest";
import { classifyMonsterCue } from "@codex/adventure-artwork-engine";
import {
  CREATURE_POSE_WORDS,
  CREATURE_TEMPERAMENT_CUES,
} from "@codex/adventure-artwork-engine/cues";
import { creatureBearingRule } from "./creature-bearing-rule";
import { buildCreaturePrompt } from "./public-creature";

const offered = (rule: string) =>
  CREATURE_POSE_WORDS.filter((word) =>
    rule.split("suits it best: ")[1]!.split(";")[0]!.split(", ").includes(word),
  );

describe("creatureBearingRule", () => {
  it("is part of the creature prompt and keeps secrets out", () => {
    const { userMessage } = buildCreaturePrompt({}, "", () => 0);
    expect(userMessage).toContain("exactly one temperament");
    expect(userMessage).toContain("Never hint at secret 'lore'");
  });

  it("offers three different poses, and not the same three every time", () => {
    const first = offered(creatureBearingRule(() => 0));
    const second = offered(creatureBearingRule(() => 0.99));
    expect(new Set(first).size).toBe(3);
    expect(new Set(second).size).toBe(3);
    expect(first).not.toEqual(second);
  });

  it("only offers cues the artwork matcher treats as preferences", () => {
    for (const cue of [
      ...CREATURE_TEMPERAMENT_CUES,
      ...CREATURE_POSE_WORDS.map((word) => `${word}-near-water`),
    ]) {
      expect(classifyMonsterCue(cue), cue).toBe("preferred");
    }
  });
});
