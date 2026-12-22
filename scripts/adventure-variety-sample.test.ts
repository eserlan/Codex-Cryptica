import { describe, expect, it } from "bun:test";
import {
  type Premise,
  mentions,
  recurringByGenre,
  recurringNames,
  report,
} from "./adventure-variety-sample";

const premise = (genre: string, text: string): Premise => ({
  genre,
  tone: "Grim",
  situation: {
    title: "A Title",
    summary: text,
    assets: [{ name: "Lantern", status: "essential" }],
  },
});

const SAMPLE = [
  premise("Western", "They ask Orson Rusk about the forged claims."),
  premise("Western", "Then Ada Rusk sells one claim."),
  premise("Western", "A bell rings, and Hester Rusk runs."),
  premise("Pirate", "The whale steers the ship."),
];

describe("adventure variety sample", () => {
  it("finds the words most of a genre's premises share", () => {
    const western = recurringByGenre(SAMPLE).get("Western")!;
    // Plural and singular are one word, and a premise counts once.
    expect(western).toContainEqual({ term: "claim", count: 2, of: 3 });
    expect(western.map((r) => r.term)).not.toContain("forged");
    expect(western.map((r) => r.term)).not.toContain("essential");
  });

  it("finds names that recur, and counts bells and ledgers", () => {
    expect(recurringNames(SAMPLE)).toEqual([{ term: "Rusk", count: 3, of: 4 }]);
    expect(mentions(SAMPLE, "bell")).toBe(1);
    expect(mentions(SAMPLE, "ledger")).toBe(0);
  });

  it("reports nothing recurring for a single premise or none", () => {
    expect(recurringByGenre(SAMPLE).get("Pirate")).toEqual([]);
    expect(report([])).toContain("0 premises");
  });
});
