import { describe, expect, it } from "vitest";
import {
  FORM_FACTORS,
  TASKS,
  renderWalkthrough,
  tapCount,
  taskById,
  type WalkthroughResult,
} from "./walkthrough";

describe("tasks", () => {
  it("has the 11 tasks agreed in the navigation baseline, with unique ids", () => {
    expect(TASKS.map((t) => t.id)).toEqual([
      "T1",
      "T2",
      "T3a",
      "T3b",
      "T4",
      "T5",
      "T6",
      "T7",
      "T8",
      "T9",
      "T10",
    ]);
  });

  it("gives every task steps for both form factors", () => {
    for (const task of TASKS) {
      for (const form of Object.keys(
        FORM_FACTORS,
      ) as (keyof typeof FORM_FACTORS)[]) {
        expect(task.steps[form].length).toBeGreaterThan(0);
      }
    }
  });

  it("counts typing as one step, as agreed", () => {
    const search = taskById("T1").steps.phone;
    expect(tapCount(search)).toBe(3);
  });

  it("rejects an unknown task id with the allowed list", () => {
    expect(() => taskById("T99")).toThrow(/Unknown task: T99\. Allowed: T1,/);
  });

  it("shows the phone has no one-tap path to Create from the Table", () => {
    // Documents today's gap: the phone must go via the Graph first.
    expect(tapCount(taskById("T2").steps.phone)).toBeGreaterThan(
      tapCount(taskById("T2").steps.desktop),
    );
  });
});

describe("renderWalkthrough", () => {
  const base: WalkthroughResult = {
    task: "T4",
    formFactor: "phone",
    width: 360,
    aiOff: false,
    taps: 1,
    outcome: "done",
    evidence: "/map",
  };

  it("renders a row with the title, taps and outcome", () => {
    expect(renderWalkthrough([base])).toContain(
      "| T4 Open a map or the VTT | phone | on | 1 | done | /map |",
    );
  });

  it("marks a task that stopped on a missing control", () => {
    const table = renderWalkthrough([
      { ...base, outcome: "step-failed", taps: 1, evidence: "no Ask Cif" },
    ]);
    expect(table).toContain("| 1 (stopped) | step-failed |");
  });

  it("escapes pipes in evidence so the table stays intact", () => {
    expect(renderWalkthrough([{ ...base, evidence: "a|b" }])).toContain(
      "| a/b |",
    );
  });

  it("fails on a result for a task that does not exist", () => {
    expect(() => renderWalkthrough([{ ...base, task: "T0" }])).toThrow(
      /Unknown task/,
    );
  });
});
