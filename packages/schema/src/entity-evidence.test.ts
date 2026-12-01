import { describe, expect, it } from "vitest";
import { extractGuardedProseClauses } from "./entity-evidence";

describe("extractGuardedProseClauses", () => {
  it.each([
    ["A wizard without a beard.", ["A wizard"]],
    ["A merchant near a guard.", ["A merchant"]],
    [
      "One who was a guard. A wizard now.",
      ["One who was a guard", "A wizard now"],
    ],
    ["His brother is a wizard.", []],
    ["Rumours say she is a wizard.", []],
    ["A wizard?", []],
    ["She is not a wizard.", ["She is"]],
    ["A warrior who fought a wolf.", ["A warrior who"]],
  ])("projects affirmative subject evidence from %s", (text, expected) => {
    expect(extractGuardedProseClauses(text)).toEqual(expected);
  });
});
