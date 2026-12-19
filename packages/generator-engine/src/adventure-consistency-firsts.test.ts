import { describe, expect, it } from "vitest";
import { consistencyTask } from "./adventure-consistency";
import {
  firstClaimClashes,
  firstClaimHint,
} from "./adventure-consistency-firsts";

const situation = {
  coldOpen:
    "The market erupts: the paving buckles and an eruption of steam follows.",
  midpointTurn: "The first eruption cracks the pass.",
};
const consequences = {
  escalationBeats: [
    { trigger: "The party reaches the keep.", consequence: "Riders close in." },
  ],
};

describe("midpoint and first-event consistency (#6099)", () => {
  it("asks the review to catch a midpoint that is already known or shown", () => {
    const task = consistencyTask({ situation: {}, cast: {}, consequences: {} });
    expect(task).toContain("midpoint reveal is something a faction");
    expect(task).toContain("already knows or has shown");
    expect(task).toContain('calls something "first"');
  });

  it("asks the review to keep the hidden truth in one place", () => {
    const task = consistencyTask({ situation: {}, cast: {}, consequences: {} });
    expect(task).toContain("hidden truth is stated in full once");
  });

  it("flags a first event the cold open already shows", () => {
    expect(firstClaimClashes(situation, consequences)).toEqual([
      { phrase: "first eruption", field: "midpointTurn" },
    ]);
    const task = consistencyTask({ situation, cast: {}, consequences });
    expect(task).toContain('"first eruption" in midpointTurn');
  });

  it("flags nothing when the first event is new, or there is no cold open", () => {
    expect(
      firstClaimClashes(
        {
          coldOpen: "A bell rings.",
          midpointTurn: "The first eruption cracks the pass.",
        },
        consequences,
      ),
    ).toEqual([]);
    expect(
      firstClaimClashes({ midpointTurn: "The first eruption." }, {}),
    ).toEqual([]);
    expect(firstClaimHint({ coldOpen: "A bell rings." }, consequences)).toBe(
      "",
    );
  });
});
