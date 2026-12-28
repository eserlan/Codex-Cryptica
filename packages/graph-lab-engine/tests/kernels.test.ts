import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BloodKernel,
  NO_PIN,
  TypeScriptKernel,
  buildLabGraph,
  sampleGraph,
  type LabGraph,
  type LayoutKernel,
} from "../src";

const wasm = new WebAssembly.Module(
  readFileSync(join(import.meta.dirname, "../wasm/layout.wasm")),
);

const kernels: [string, (graph: LabGraph) => LayoutKernel][] = [
  ["TypeScript", (graph) => new TypeScriptKernel(graph)],
  ["Blood", (graph) => new BloodKernel(wasm, graph)],
];

const node = (id: string, x: number, y: number) => ({
  id,
  label: id,
  type: "note",
  position: { x, y },
});

const distance = (xy: Float32Array) => Math.hypot(xy[2] - xy[0], xy[3] - xy[1]);

describe("layout kernels", () => {
  it.each([1, 2, 300, 1600])(
    "Blood and TypeScript give identical positions for %i nodes",
    (count) => {
      const graph = sampleGraph(count, ["note"]);
      const blood = new BloodKernel(wasm, graph);
      const typescript = new TypeScriptKernel(graph);
      for (let i = 0; i < 40; i++) {
        blood.tick(1 - i / 50, i % 2 ? NO_PIN : 0);
        typescript.tick(1 - i / 50, i % 2 ? NO_PIN : 0);
      }
      expect(typescript.xy.every(Number.isFinite)).toBe(true);
      expect(typescript.xy).not.toEqual(new TypeScriptKernel(graph).xy);
      expect(Buffer.from(blood.xy.slice().buffer)).toEqual(
        Buffer.from(typescript.xy.slice().buffer),
      );
    },
  );

  it.each(kernels)("%s pushes unlinked nodes apart", (_, create) => {
    const kernel = create(
      buildLabGraph([node("a", 0, 0), node("b", 10, 0)], []),
    );
    for (let i = 0; i < 20; i++) kernel.tick(1, NO_PIN);
    expect(distance(kernel.xy)).toBeGreaterThan(50);
  });

  it.each(kernels)("%s pulls distant linked nodes together", (_, create) => {
    const kernel = create(
      buildLabGraph(
        [node("a", -2000, 0), node("b", 2000, 0)],
        [{ source: "a", target: "b", type: "ally" }],
      ),
    );
    for (let i = 0; i < 100; i++) kernel.tick(1, NO_PIN);
    expect(distance(kernel.xy)).toBeLessThan(1000);
  });

  it.each(kernels)("%s leaves the pinned node where it is", (_, create) => {
    const kernel = create(
      buildLabGraph([node("a", 5, 5), node("b", 10, 5)], []),
    );
    kernel.tick(1, 0);
    expect([kernel.xy[0], kernel.xy[1]]).toEqual([5, 5]);
    expect(kernel.xy[2]).toBeGreaterThan(10);
  });

  it.each(kernels)("%s survives nodes on the same spot", (_, create) => {
    const graph = buildLabGraph(
      Array.from({ length: 200 }, (_, i) => node(`n${i}`, 0, 0)),
      [],
    );
    // Bypass the nudge that normally keeps them apart.
    graph.start.fill(7);
    const kernel = create(graph);
    for (let i = 0; i < 5; i++) kernel.tick(1, NO_PIN);
    expect(kernel.xy.every(Number.isFinite)).toBe(true);
  });

  it.each(kernels)("%s accepts an empty graph", (_, create) => {
    expect(() => create(buildLabGraph([], [])).tick(1, NO_PIN)).not.toThrow();
  });
});
