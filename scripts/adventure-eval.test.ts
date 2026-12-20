import { describe, expect, it } from "vitest";
import type { ProxyComplete } from "./adventure-ab";
import {
  evalCases,
  markdownReport,
  pool,
  runLive,
  runLocal,
  stoppedAtRow,
  summariseRuns,
  type EvalRun,
} from "./adventure-eval";

describe("the runner", () => {
  it("builds the same controlled cases at every scale", () => {
    const cases = evalCases(["one-shot", "campaign"], 12);
    expect(cases).toHaveLength(24);
    expect(cases[0]!.options.scale).toContain("One-Shot");
    expect(cases[12]!.options.scale).toContain("Campaign");
    // The set cycles, with distinct ids so each run has its own seed.
    expect(cases[10]!.options.seed).toBe(cases[0]!.options.seed);
    expect(new Set(cases.map((c) => c.id)).size).toBe(24);
  });

  it("resolves a case the same way twice offline", () => {
    const [c] = evalCases(["short"], 1);
    expect(runLocal(c!).content).toBe(runLocal(c!).content);
    expect(runLocal(c!).metrics!.locations).toBeGreaterThan(0);
  });

  const failingProxy = (): ProxyComplete => {
    const complete = (async () => {
      complete.failures++;
      throw new Error("down");
    }) as unknown as ProxyComplete;
    complete.calls = 0;
    complete.failures = 0;
    complete.models = [];
    return complete;
  };

  it("reports a proxy failure as an error, not a fallback", async () => {
    const [c] = evalCases(["one-shot"], 1);
    const run = await runLive(c!, failingProxy, null);
    expect(run.error).toContain("proxy failed");
    expect(run.fellBack).toBe(false);
  });

  it("leaves errored runs out of the measures", () => {
    const [c] = evalCases(["one-shot"], 1);
    const ok = runLocal(c!);
    const bad: EvalRun = { ...ok, metrics: null, error: "down" };
    expect(summariseRuns([ok, bad])).toMatchObject({
      "adventures measured": "1",
      "errors (excluded)": "1",
    });
    expect(markdownReport([ok, bad])).toContain("| Measure | one-shot |");
  });

  it("says where fallen-back runs stopped, most common first", () => {
    const [c] = evalCases(["one-shot"], 1);
    const ok = runLocal(c!);
    const back = (stoppedAt?: string): EvalRun => ({
      ...ok,
      fellBack: true,
      stoppedAt,
    });
    expect(
      stoppedAtRow([ok, back("cast"), back("situation"), back("cast"), back()]),
    ).toBe("cast 2, situation 1, unknown 1");
    expect(stoppedAtRow([ok])).toBe("-");
  });

  it("uses the average of the middle values for even medians", () => {
    const [c] = evalCases(["one-shot"], 4);
    const runs = [1, 2, 3, 4].map((calls) => ({ ...runLocal(c!), calls }));
    expect(summariseRuns(runs)["median AI calls"]).toBe("2.5");
  });

  it("bounds workers to the item count and accepts no items", async () => {
    let active = 0;
    let peak = 0;
    const results = await pool([1, 2], 4_294_967_296, async (item) => {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      return item;
    });
    expect(results).toEqual([1, 2]);
    expect(peak).toBeLessThanOrEqual(2);
    expect(await pool([], 4_294_967_296, async (item) => item)).toEqual([]);
  });
});
