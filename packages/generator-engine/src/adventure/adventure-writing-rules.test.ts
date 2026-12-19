import { describe, expect, it } from "vitest";
import {
  countTerms,
  overusedTerms,
  overusedTermsProblem,
  repeatedPhrases,
} from "./adventure-writing-rules";

describe("overusedTerms", () => {
  it("counts lower-case words across nested text, plurals together", () => {
    const text = {
      a: "A breach opens. Two breaches widen.",
      b: ["Seal the breach.", { c: "The breach's edge; another breach." }],
    };
    expect(overusedTerms(text)).toEqual([{ term: "breach", count: 5 }]);
    expect(overusedTerms(text, 5)).toEqual([]);
  });

  it("ignores names, short words and common connectives", () => {
    const text = Array(6)
      .fill("Neris Bellkeeper and the party wait while the bell rings there.")
      .join(" ");
    expect(overusedTerms(text)).toEqual([{ term: "rings", count: 6 }]);
  });

  it("counts only the given terms", () => {
    expect(
      countTerms("The breach and two breaches; Breach Hall.", ["breach"]),
    ).toBe(2);
  });
});

describe("overusedTermsProblem", () => {
  it("names each overused word with its count", () => {
    expect(overusedTermsProblem("the breach ".repeat(5))).toBe(
      'these words are used too often: "breach" (5). Vary or cut them so each appears at most 4 times',
    );
  });

  it("is null when no word is overused, and ignores common verbs", () => {
    expect(overusedTermsProblem("the breach ".repeat(4))).toBeNull();
    expect(overusedTermsProblem("it happens ".repeat(9))).toBeNull();
  });
});

describe("repeatedPhrases", () => {
  it("lists a phrase stated in three separate fields, once", () => {
    const parts = {
      a: "The cursed bell draws drowned creatures.",
      b: ["Beware: the cursed bell draws drowned creatures at night."],
      c: { d: "Again the cursed bell draws drowned creatures ashore." },
    };
    expect(repeatedPhrases(parts)).toEqual([
      { phrase: "bell draws drowned creatures", fields: 3 },
    ]);
  });

  it("ignores phrases in fewer fields and phrases of common words", () => {
    expect(
      repeatedPhrases({
        a: "The cursed bell draws drowned creatures. The cursed bell draws drowned creatures.",
        b: "The cursed bell draws drowned creatures.",
      }),
    ).toEqual([]);
    expect(
      repeatedPhrases([
        "and then the party",
        "and then the party",
        "and then the party",
      ]),
    ).toEqual([]);
  });
});
