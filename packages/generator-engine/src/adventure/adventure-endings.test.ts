import { describe, expect, it } from "vitest";
import { endingProblems, endingsBlock } from "./adventure-endings";

const magpie = {
  summary:
    "A nest is woven from the memories of the people of Bellwether Reach.",
  assets: [{ name: "Magpie Nest", place: "Bellwether Reach" }],
  endings: {
    threatRule:
      "Donated memories hold the village down; unwinding the nest lets it up.",
    success:
      "Nella comes home, but the drowned village rises into the homes above it.",
    timeRunsOut:
      "Bellwether Reach rises into the homes above it and destroys them.",
    villainWins: "The village stays under the water.",
  },
};
const withEndings = (endings: Record<string, string>) => ({
  ...magpie,
  assets: [],
  endings: { ...magpie.endings, ...endings },
});

describe("how the adventure ends (#6408)", () => {
  it("reports success that brings the disaster the clock threatens", () => {
    const problems = endingProblems(magpie, "");
    expect(problems.join("\n")).toContain("rises into the homes above it");
    expect(problems).toHaveLength(2);
  });

  it.each([
    "The village does not rise into the homes above it, but Nella forgets her mother.",
    "Nella comes home before the village rises into the homes above it.",
    "The nest unwinds and Vellin loses his hold on the village.",
  ])("accepts: %s", (success) =>
    expect(endingProblems(withEndings({ success }), "")).toEqual([]),
  );

  it("asks for a spot when an item is placed at a whole community", () => {
    const where = (place: string, userText = "") =>
      endingProblems(
        {
          ...withEndings({ success: "All is well." }),
          assets: [{ name: "Nest", place }],
        },
        userText,
      );
    expect(where("Bellwether Reach")[0]).toContain("whole community");
    expect(where("Rookery Loft")).toEqual([]);
    // The user's own place names are never questioned.
    expect(where("Bellwether Reach", "a nest in Bellwether Reach")).toEqual([]);
  });

  it("asks for missing endings, but not a villain's when there is none", () => {
    expect(endingProblems({}, "")).toEqual([
      'fill in "endings": threatRule, success, timeRunsOut',
    ]);
    expect(
      endingProblems(
        withEndings({ success: "All is well.", villainWins: "" }),
        "",
      ),
    ).toEqual([]);
  });

  it("gives later stages the endings as fixed facts, or nothing", () => {
    expect(endingsBlock(magpie)).toContain(
      "- What moves the threat: Donated memories hold the village down",
    );
    expect(endingsBlock(withEndings({ villainWins: "" }))).not.toContain(
      "villain gets",
    );
    expect(endingsBlock({})).toBe("");
  });
});
