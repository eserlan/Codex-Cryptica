import { describe, expect, it } from "vitest";
import { buildAdventurePrompt } from "../src";
import { session } from "./reducer-fixtures";

const base = {
  session: session(),
  phase: "action" as const,
  playerAction: "Look around",
  anchors: [],
  relevant: [],
};

describe("ESSER rules context in the GM prompt", () => {
  it("is added only when supplied, leaving other prompts unchanged", () => {
    const plain = buildAdventurePrompt(base);
    const same = buildAdventurePrompt({ ...base, esserContext: undefined });
    expect(same.behavior).toBe(plain.behavior);
    expect(same.serialized).toBe(plain.serialized);
    expect(plain.behavior).not.toMatch(/ESSER/);
  });

  it("includes the supplied context before the closing schema line", () => {
    const prompt = buildAdventurePrompt({
      ...base,
      esserContext: "ESSER v2.0 rules. Player character Mara.",
    });
    expect(prompt.behavior).toContain(
      "ESSER v2.0 rules. Player character Mara.",
    );
    expect(prompt.behavior.indexOf("ESSER v2.0")).toBeLessThan(
      prompt.behavior.indexOf("Return only the requested structured schema."),
    );
  });

  it("carries the app's structured result into the resolution turn", () => {
    const prompt = buildAdventurePrompt({
      ...base,
      phase: "roll-resolution",
      rollResolution: {
        kind: "numeric",
        value: 7,
        label: "Slip past: 5 vs 7, Turned",
        esser: {
          mode: "opposed",
          label: "Slip past",
          attribute: "Agility",
          skill: "Untrained",
          roll: 4,
          bonus: 1,
          total: 5,
          outcome: "turned",
          outcomeLabel: "Turned",
          strikeRisk: true,
          mayInflictStrike: false,
        },
      },
    });
    expect(prompt.serialized).toContain('"strikeRisk":true');
    expect(prompt.serialized).toContain("Turned");
  });
});
