import { describe, expect, it } from "vitest";
import { singularUnit, travelCostLabel } from "../src";

describe("shared travel cost wording", () => {
  it.each([
    [0.25, "hours", "a quarter of an hour"],
    [0.5, "stages", "half a stage"],
    [0.75, "watches", "three quarters of a watch"],
    [1, "passes", "1 pass"],
    [2, "days", "2 days"],
    [1, "pulses", "1 pulse"],
  ])("formats %s %s", (cost, unit, expected) => {
    expect(travelCostLabel(cost, unit)).toBe(expected);
  });

  it("does not strip a terminal double s or alter non-fractional costs", () => {
    expect(singularUnit("glass")).toBe("glass");
    expect(travelCostLabel(1.5, "watches")).toBe("1.5 watches");
  });
});
