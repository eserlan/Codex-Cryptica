import { describe, expect, it } from "vitest";
import {
  ADVENTURE_CONTENT_RULES,
  nearDuplicateEntries,
  STAGE3_CONTENT_RULES,
  wordOverlap,
} from "./adventure-content-rules";

const FLOOD =
  "Floodwater swamps the lower millrace and drowns the lantern path to the sluice gates.";

describe("adventure content rules (#6080)", () => {
  it("lists every rule in the one-pass block", () => {
    for (const rule of STAGE3_CONTENT_RULES) {
      expect(ADVENTURE_CONTENT_RULES).toContain(`   - ${rule}.`);
    }
  });

  it("scores a reworded copy as a high overlap", () => {
    expect(
      wordOverlap(
        FLOOD,
        "The floodwaters swamp the lower millrace and drown the lantern path to the sluice gates.",
      ),
    ).toBeGreaterThanOrEqual(0.6);
  });

  it("scores different events as a low overlap", () => {
    expect(
      wordOverlap(
        FLOOD,
        "Ferry folk refuse every crossing until someone pays their missing wages in silver.",
      ),
    ).toBeLessThan(0.2);
  });

  it("returns 0 when either text is too short to judge", () => {
    expect(wordOverlap("Guild broken.", "Guild broken.")).toBe(0);
  });

  it("reports each later repeat once, against its first match", () => {
    const found = nearDuplicateEntries([
      { label: "a", text: FLOOD },
      { label: "b", text: FLOOD },
      { label: "c", text: FLOOD },
      {
        label: "d",
        text: "Ferry folk refuse every crossing until someone pays their missing wages in silver.",
      },
    ]);
    expect(found).toEqual([
      { label: "b", repeats: "a" },
      { label: "c", repeats: "a" },
    ]);
  });

  it("finds nothing in a list of different events", () => {
    expect(
      nearDuplicateEntries([
        { label: "a", text: FLOOD },
        {
          label: "b",
          text: "Ferry folk refuse every crossing until someone pays their missing wages in silver.",
        },
      ]),
    ).toEqual([]);
  });
});
