import { describe, expect, it } from "vitest";
import { extractScenarioFromMarkdown } from "./extract-from-markdown";

// The shape generator-engine's renderer writes (#6081): a read-aloud cold
// open, then the GM's note in its own labelled paragraph.
const situation = (body: string) => ({
  title: "Vault of the Glass Choir",
  content: `## Initial Situation\n\n${body}\n\n## Primary Objective & Pressure\n\nSilence the organ.`,
});

describe("extractScenarioFromMarkdown situation", () => {
  it("splits the read-aloud cold open from the GM note", () => {
    const doc = extractScenarioFromMarkdown(
      situation(
        "**Cold Open:** Frost cracks across the nave.\n\n**GM Note:** Cantor Vael flooded it to hide the fork.",
      ),
    );
    expect(doc?.lockedTruth.coldOpen).toBe("Frost cracks across the nave.");
    expect(doc?.lockedTruth.initialSituation).toBe(
      "Cantor Vael flooded it to hide the fork.",
    );
  });

  it("falls back to the cold open when there is no GM note", () => {
    const doc = extractScenarioFromMarkdown(
      situation("**Cold Open:** Frost cracks across the nave."),
    );
    expect(doc?.lockedTruth.initialSituation).toBe(
      "Frost cracks across the nave.",
    );
  });
});
