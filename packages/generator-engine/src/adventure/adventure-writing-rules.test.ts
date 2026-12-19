import { describe, expect, it } from "vitest";
import { countTerms, overusedTerms } from "./adventure-writing-rules";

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
