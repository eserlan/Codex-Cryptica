import { describe, expect, it } from "vitest";
import { selectPursuedEmergentThread } from "../src/emergent-thread-selection";
import { outcome, thread, turn } from "./emergent-thread-fixtures";
import { session } from "./reducer-fixtures";

describe("pursued emergent thread selection", () => {
  it("restores the focused open case and otherwise uses the latest recent case", () => {
    const first = thread();
    const latest = thread({ id: "latest" });
    const s = {
      ...session(),
      turns: [turn()],
      emergentThreads: [first, latest],
    };
    expect(selectPursuedEmergentThread(s)).toBe(latest);
    expect(
      selectPursuedEmergentThread({ ...s, focusedEmergentThreadId: first.id }),
    ).toBe(first);
    expect(
      selectPursuedEmergentThread({ ...s, focusedEmergentThreadId: "missing" }),
    ).toBe(latest);
    expect(selectPursuedEmergentThread(session())).toBeUndefined();
    expect(
      selectPursuedEmergentThread({
        ...s,
        emergentThreads: [thread({ status: "cold" })],
      }),
    ).toBeUndefined();
  });

  it("requires two matching topics for an action and falls back to explicit focus", () => {
    const existing = thread();
    const s = { ...session(), emergentThreads: [existing] };
    expect(selectPursuedEmergentThread(s, "Inspect the water compact")).toBe(
      existing,
    );
    expect(selectPursuedEmergentThread(s, "Inspect water")).toBeUndefined();
    expect(
      selectPursuedEmergentThread(
        { ...s, focusedEmergentThreadId: existing.id },
        "Inspect an unrelated ledger",
      ),
    ).toBe(existing);
  });

  it.each([
    "Explore the water compact",
    "Walk away from the water compact",
    "Ignore the water compact",
  ])("respects a free-play pivot despite focus: %s", (action) => {
    const s = {
      ...session(),
      emergentThreads: [thread()],
      focusedEmergentThreadId: "thread-water",
    };
    expect(selectPursuedEmergentThread(s, action)).toBeUndefined();
  });

  it("does not restore stale or pre-resolution threads unless they are explicitly focused", () => {
    const existing = thread();
    const s = {
      ...session(),
      emergentThreads: [existing],
      turns: [
        turn(),
        turn({ id: "turn-2", sequence: 2 }),
        turn({ id: "turn-3", sequence: 3 }),
      ],
    };
    expect(selectPursuedEmergentThread(s)).toBeUndefined();
    s.turns = s.turns.slice(0, 2);
    expect(selectPursuedEmergentThread(s)).toBe(existing);
    s.emergentThreads.push(
      thread({ id: "resolved", status: "resolved", outcome: outcome() }),
    );
    expect(selectPursuedEmergentThread(s)).toBeUndefined();
    expect(
      selectPursuedEmergentThread({
        ...s,
        focusedEmergentThreadId: existing.id,
      }),
    ).toBe(existing);
    expect(
      selectPursuedEmergentThread({
        ...session(),
        emergentThreads: [thread({ updatedAtTurnId: "legacy" })],
      })?.id,
    ).toBe(existing.id);
  });
});
