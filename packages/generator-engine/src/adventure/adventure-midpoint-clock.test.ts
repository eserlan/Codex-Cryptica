import { describe, expect, it } from "vitest";
import { turnClockProblems, turnSpends } from "./adventure-midpoint-clock";

/** "The Waxen Crown Heist" (#6334). */
const OBJECTIVE =
  "Deliver the First Crown to Bellwether. The Waxfall has three visible stages remaining: at each dawn, another crown slumps.";
const TURN =
  "The fragment answers the distant royal crowns: all of them sag another stage at once.";

describe("a midpoint that spends the deadline (#6334)", () => {
  it.each([
    [TURN, "stages", 1],
    ["The Waxfall advances one stage.", "stages", 1],
    ["The fire jumps forward two hours.", "hours", 2],
    ["The defenders lose a day.", "days", 1],
    ["The defenders turn on the party.", "stages", 0],
    ["The party climbs onto a stage and speaks.", "stages", 0],
    ["One hour later the gates close.", "hours", 0],
  ])("reads the time %j takes", (turn, unit, spent) => {
    expect(turnSpends(turn, unit)).toBe(spent);
  });

  it("reports a turn that spends a countdown running on time", () => {
    expect(turnClockProblems(OBJECTIVE, TURN)).toHaveLength(1);
  });

  it("accepts other turns, and a count that only events move", () => {
    expect(turnClockProblems(OBJECTIVE, "The guilds change sides.")).toEqual(
      [],
    );
    expect(
      turnClockProblems(
        "The herd bolts after three stages, one for each broken promise.",
        TURN,
      ),
    ).toEqual([]);
  });
});
