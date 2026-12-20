import { describe, expect, it } from "vitest";
import type { AdventureStructureStats } from "../packages/generator-engine/src/adventure-staged";
import {
  structureModeFrom,
  structureSettingsFrom,
  structureStageRows,
  withCallSettings,
} from "./adventure-eval-structure";

const stats = (
  patch: Partial<AdventureStructureStats> = {},
): AdventureStructureStats => ({
  source: "model",
  shape: "heist",
  validBeforeRepair: true,
  repairCount: 0,
  retried: false,
  premiseText: true,
  score: {
    shapeFit: true,
    choicePoints: 2,
    clockSlack: 0.4,
    sideTrips: 0,
    routesIntoClimax: 2,
  },
  ...patch,
});

/** A fake proxy that records request bodies and answers in order. */
function fakeProxy(answers: Array<string | Error>) {
  const bodies: Record<string, unknown>[] = [];
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    const next = answers.shift();
    if (next instanceof Error) {
      return new Response(JSON.stringify({ error: next.message }), {
        status: 500,
      });
    }
    return new Response(JSON.stringify({ content: next, modelKey: "m" }));
  }) as typeof fetch;
  return { bodies, fetcher };
}

describe("withCallSettings", () => {
  it("sends settings with that call only and keeps its reply", async () => {
    const { bodies, fetcher } = fakeProxy(["plan", "prose"]);
    const complete = withCallSettings("http://proxy", {}, fetcher);
    await complete("s", "m", { reasoningEffort: "medium" } as never);
    await complete("s", "m");
    expect(bodies[0]).toMatchObject({ reasoningEffort: "medium" });
    expect(bodies[1]).not.toHaveProperty("reasoningEffort");
    expect(complete.structureReplies).toEqual(["plan"]);
    expect(complete.calls).toBe(2);
  });

  it("records a failed structure call as an empty reply", async () => {
    const { fetcher } = fakeProxy([new Error("down")]);
    const complete = withCallSettings("http://proxy", {}, fetcher);
    await expect(
      complete("s", "m", { reasoningEffort: "low" } as never),
    ).rejects.toThrow();
    await Promise.resolve();
    expect(complete.structureReplies).toEqual([""]);
    expect(complete.failures).toBe(1);
  });
});

describe("structureStageRows", () => {
  it("reports the stage and the score", () => {
    const rows = structureStageRows([
      stats(),
      stats({
        source: "built",
        shape: "loop",
        validBeforeRepair: false,
        retried: true,
        premiseText: false,
        score: {
          shapeFit: true,
          choicePoints: 1,
          clockSlack: 0.6,
          sideTrips: 1,
          routesIntoClimax: 3,
        },
      }),
    ]);
    expect(rows).toMatchObject({
      "structure: code-built fallback": "50%",
      "structure: premise wording": "50%",
      "structure: declared shapes": "2",
      "score: shape fit": "100%",
      "score: choice points (mean)": "1.5",
      "score: clock slack % (mean)": "50.0",
      "score: side trips (mean)": "0.5",
      "score: routes into climax (mean)": "2.5",
      "variety: route counts seen": "2, 3",
      "variety: side-trip counts seen": "0, 1",
    });
  });

  it("reports one value when every run has the same counts (#6147)", () => {
    const rows = structureStageRows([stats(), stats()]);
    expect(rows["variety: route counts seen"]).toBe("2");
    expect(rows["variety: side-trip counts seen"]).toBe("0");
  });

  it("leaves out slack when no run has a route", () => {
    const rows = structureStageRows([
      stats({ score: { ...stats().score, clockSlack: null } }),
    ]);
    expect(rows["score: clock slack % (mean)"]).toBe("-");
  });

  it("has no rows when no run reached the structure stage", () => {
    expect(structureStageRows([])).toEqual({});
  });
});

describe("structureSettingsFrom", () => {
  it("keeps the engine default when neither flag is given", () => {
    expect(structureSettingsFrom(undefined, undefined)).toBeUndefined();
  });

  it("fills the missing half with the production setting", () => {
    expect(structureSettingsFrom(undefined, "high")).toEqual({
      reasoningEffort: "high",
      modelKeyOverride: "luna-fast",
    });
    expect(structureSettingsFrom("gemini-4-hydrogen", undefined)).toEqual({
      reasoningEffort: "low",
      modelKeyOverride: "gemini-4-hydrogen",
    });
  });
});

describe("structureModeFrom", () => {
  it("keeps the engine default when the flag is not given", () => {
    expect(structureModeFrom(undefined)).toBeUndefined();
  });

  it("accepts design and fill, and refuses anything else", () => {
    expect(structureModeFrom("fill")).toBe("fill");
    expect(structureModeFrom("design")).toBe("design");
    expect(() => structureModeFrom("build")).toThrow(
      "--structure-mode must be design or fill",
    );
  });
});

describe("structureStageRows in fill mode", () => {
  it("adds a row for plans built in code and worded by the model", () => {
    const rows = structureStageRows([
      stats({ source: "filled" }),
      stats({ source: "built", premiseText: false }),
    ]);
    expect(rows["structure: code plan, model wording"]).toBe("50%");
    expect(rows["structure: code-built fallback"]).toBe("50%");
  });

  it("shows 0% when the model designed every plan", () => {
    expect(
      structureStageRows([stats()])["structure: code plan, model wording"],
    ).toBe("0%");
  });
});
