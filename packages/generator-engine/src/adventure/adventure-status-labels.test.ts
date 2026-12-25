import { describe, expect, it } from "vitest";
import { withoutStatusLabels } from "./adventure-status-labels";

const SITUATION = {
  assets: [{ name: "The First Crown", status: "essential" }],
};

describe("withoutStatusLabels (#6334)", () => {
  it("drops the label in front of an asset's name, at any depth", () => {
    expect(
      withoutStatusLabels(
        {
          climaxSetPieces: [
            { situation: "The party must deliver the Essential First Crown." },
          ],
          count: 1,
        },
        SITUATION,
      ),
    ).toEqual({
      climaxSetPieces: [
        { situation: "The party must deliver the First Crown." },
      ],
      count: 1,
    });
  });

  it("leaves ordinary words, other things and plots without assets alone", () => {
    const part = {
      a: "It is essential. The essential First Crown matters.",
      b: "The Essential Oils shop.",
    };
    expect(withoutStatusLabels(part, SITUATION)).toEqual(part);
    const labelled = { a: "The Essential First Crown." };
    expect(withoutStatusLabels(labelled, { assets: [] })).toEqual(labelled);
  });
});
