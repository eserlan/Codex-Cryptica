import { describe, expect, it } from "vitest";
import {
  linkEmergentThreadToScenario,
  setFocusedEmergentThread,
  updateEmergentThreadStatus,
} from "../src/emergent-thread-controls";
import { thread } from "./emergent-thread-fixtures";
import { scenario, session } from "./reducer-fixtures";

describe("emergent thread controls", () => {
  it("sets and clears focus without mutating the session, rejecting missing IDs", () => {
    const s = { ...session(), emergentThreads: [thread()] };
    const focused = setFocusedEmergentThread(s, "thread-water");
    expect(focused.focusedEmergentThreadId).toBe("thread-water");
    expect(s.focusedEmergentThreadId).toBeUndefined();
    expect(
      setFocusedEmergentThread(focused, null).focusedEmergentThreadId,
    ).toBeNull();
    expect(setFocusedEmergentThread(s, "missing")).toBe(s);
    const empty = session();
    expect(setFocusedEmergentThread(empty, "missing")).toBe(empty);
  });

  it.each(["resolved", "abandoned", "cold"] as const)(
    "clears focus when the followed thread becomes %s",
    (status) => {
      const s = {
        ...session(),
        emergentThreads: [thread(), thread({ id: "other" })],
        focusedEmergentThreadId: "thread-water",
      };
      const updated = updateEmergentThreadStatus(s, "thread-water", status);
      expect(updated.focusedEmergentThreadId).toBeNull();
      expect(updated.emergentThreads![0]!.status).toBe(status);
      expect(updated.emergentThreads![1]).toBe(s.emergentThreads[1]);
      expect(s.emergentThreads[0]!.status).toBe("open");
    },
  );

  it("preserves focus when reopening or closing another thread and rejects missing threads", () => {
    const s = {
      ...session(),
      emergentThreads: [thread()],
      focusedEmergentThreadId: "other",
    };
    expect(
      updateEmergentThreadStatus(s, "thread-water", "cold")
        .focusedEmergentThreadId,
    ).toBe("other");
    expect(
      updateEmergentThreadStatus(s, "thread-water", "open")
        .focusedEmergentThreadId,
    ).toBe("other");
    expect(updateEmergentThreadStatus(s, "missing", "cold")).toBe(s);
  });

  it("links a thread to an existing scenario without changing the authored scenario", () => {
    const s = session();
    s.emergentThreads = [thread()];
    s.scenarioCollection = {
      version: 1,
      focusedScenarioId: null,
      items: [scenario()],
    };
    const linked = linkEmergentThreadToScenario(
      s,
      "thread-water",
      "scenario-1",
    );
    expect(linked.emergentThreads![0]!.linkedScenarioId).toBe("scenario-1");
    expect(linked.scenarioCollection).toBe(s.scenarioCollection);
    expect(s.emergentThreads[0]!.linkedScenarioId).toBeUndefined();
    expect(linkEmergentThreadToScenario(s, "missing", "scenario-1")).toBe(s);
    expect(linkEmergentThreadToScenario(s, "thread-water", "missing")).toBe(s);
    const empty = session();
    expect(linkEmergentThreadToScenario(empty, "missing", "missing")).toBe(
      empty,
    );
  });
});
