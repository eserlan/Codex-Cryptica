import { describe, expect, it } from "vitest";
import {
  finaleReasonLine,
  readFinaleReason,
  withFinaleReason,
} from "./adventure-finale-reason";
import type { Skeleton } from "./adventure-skeleton";

const skeleton = (onlyHere?: string) =>
  ({
    climax: { at: "n5", objectiveNeeds: "", ...(onlyHere ? { onlyHere } : {}) },
  }) as Skeleton;

describe("why the goal needs the finale", () => {
  it("reads the reason as a clause", () => {
    expect(readFinaleReason("Because the ward hears no other vow. ")).toBe(
      "the ward hears no other vow",
    );
  });

  it.each([
    undefined,
    3,
    "",
    " because ",
    "the ward is at n5",
    "x".repeat(241),
  ])("ignores an unusable reason: %p", (value) => {
    expect(readFinaleReason(value)).toBeUndefined();
  });

  it("adds the reason to the objective, with the place's name", () => {
    const s = skeleton("the ward hears no other vow");
    for (const primaryObjective of ["Secure a vow", "Secure a vow."])
      expect(withFinaleReason({ primaryObjective }, s, "Ember Vault")).toEqual({
        primaryObjective:
          "Secure a vow. This can only be completed at Ember Vault, because the ward hears no other vow.",
      });
    expect(finaleReasonLine(s, '"Ember Vault"')).toContain(
      'only be completed at "Ember Vault", because the ward',
    );
  });

  it("leaves everything alone without a reason or a named place", () => {
    const situation = { primaryObjective: "Secure a vow." };
    expect(withFinaleReason(situation, skeleton(), "Ember Vault")).toBe(
      situation,
    );
    expect(withFinaleReason(situation, skeleton("it is"), undefined)).toBe(
      situation,
    );
    expect(finaleReasonLine(skeleton(), "n5")).toBe("");
  });
});
