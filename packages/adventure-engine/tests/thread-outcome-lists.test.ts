import { describe, expect, it } from "vitest";
import { pushUniqueBounded } from "../src/thread-outcome-lists";

describe("bounded outcome lists", () => {
  it("appends distinct non-empty entries in order without changing the input", () => {
    const existing = ["fact-1"];
    expect(
      pushUniqueBounded(existing, ["", "fact-1", " fact-2 ", "fact-3"], 3),
    ).toEqual(["fact-1", " fact-2 ", "fact-3"]);
    expect(existing).toEqual(["fact-1"]);
  });

  it("keeps existing entries when already at or above the limit", () => {
    const existing = ["a", "a", "b"];
    const result = pushUniqueBounded(existing, ["c"], 2);
    expect(result).toEqual(existing);
    expect(result).not.toBe(existing);
    expect(pushUniqueBounded([], ["a"], 0)).toEqual([]);
  });
});
