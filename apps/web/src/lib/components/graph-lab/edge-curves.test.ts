import { buildLabGraph, type LabLink } from "graph-lab-engine";
import { describe, expect, it } from "vitest";
import { EdgeCurves } from "./edge-curves";

const nodes = ["a", "b"].map((id) => ({ id, label: id, type: "note" }));
const link = (type: string): LabLink => ({ source: "a", target: "b", type });
const across = Float32Array.of(0, 0, 100, 0);

function curvesOf(links: LabLink[], shield: boolean, xy = across) {
  const curves = new EdgeCurves(buildLabGraph(nodes, links), shield);
  curves.update(xy, Float32Array.of(10, 20));
  return [...curves.values];
}

describe("EdgeCurves", () => {
  it("runs straight between the borders of two circles", () => {
    expect(curvesOf([link("ally")], false)).toEqual([10, 0, 45, 0, 80, 0]);
  });

  it("stops at the flat top and the point of a shield", () => {
    const [, startY, , , , endY] = curvesOf(
      [link("ally")],
      true,
      Float32Array.of(0, 0, 0, 100),
    );
    // Downwards from the first to its point, upwards from the second to its top.
    expect(startY).toBeCloseTo(9.8);
    expect(endY).toBeGreaterThan(80);
    expect(endY).toBeLessThan(90);
  });

  it("bends lines that share both ends apart, still border to border", () => {
    const values = curvesOf([link("ally"), link("enemy")], false);
    expect(Math.sign(values[3])).toBe(-Math.sign(values[9]));
    for (const at of [0, 6]) {
      expect(Math.hypot(values[at], values[at + 1])).toBeCloseTo(10);
      expect(Math.hypot(values[at + 4] - 100, values[at + 5])).toBeCloseTo(20);
    }
  });

  it("copes with two nodes in the same place", () => {
    const values = curvesOf([link("ally")], true, new Float32Array(4));
    expect(values.every(Number.isFinite)).toBe(true);
  });
});
