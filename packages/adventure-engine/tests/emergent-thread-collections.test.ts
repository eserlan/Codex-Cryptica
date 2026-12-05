import { describe, expect, it } from "vitest";
import {
  countOverlap,
  pushBoundedUnique,
} from "../src/emergent-thread-collections";

describe("emergent thread collections", () => {
  it("appends trimmed unique values in order without changing the input", () => {
    const original = ["water"];
    expect(
      pushBoundedUnique(
        original,
        [undefined, " ", "water", " seal ", "gate"],
        3,
      ),
    ).toEqual(["water", "seal", "gate"]);
    expect(original).toEqual(["water"]);
  });

  it("stops at capacity and preserves already oversized collections", () => {
    expect(pushBoundedUnique(["water"], ["seal"], 1)).toEqual(["water"]);
    expect(pushBoundedUnique(["water", "seal"], ["gate"], 1)).toEqual([
      "water",
      "seal",
    ]);
    expect(pushBoundedUnique([], ["water"], 0)).toEqual([]);
  });

  it("counts occurrences from the first list against distinct values in the second", () => {
    expect(countOverlap(["water", "water", "seal"], ["water", "water"])).toBe(
      2,
    );
    expect(countOverlap(["water"], ["bell"])).toBe(0);
    expect(countOverlap([], ["water"])).toBe(0);
  });
});
