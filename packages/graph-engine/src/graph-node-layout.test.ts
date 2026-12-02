import { describe, expect, it } from "vitest";
import { EntitySchema } from "schema";
import { createGraphNode, getSavedGraphLayout } from "./graph-node-layout";

describe("graph node placement", () => {
  const entity = (id: string, coordinates?: { x: number; y: number }) => ({
    ...EntitySchema.parse({ id, title: id, type: "npc" }),
    metadata: { coordinates },
  });
  const data = () => ({ id: "a", label: "A", type: "npc", weight: 0 });

  it("uses a fresh copy of finite coordinates, including zero", () => {
    const source = entity("a", { x: 0, y: -20 });
    const node = createGraphNode(source, data(), 0, 1, false);
    expect(node.position).toEqual({ x: 0, y: -20 });
    expect(node.position).not.toBe(source.metadata.coordinates);
    node.position!.x = 200;
    expect(source.metadata.coordinates?.x).toBe(0);
    expect(node.classes).toBeUndefined();
    expect(getSavedGraphLayout([source]).placedNodeIds).toEqual(new Set(["a"]));
  });

  it.each([undefined, { x: NaN, y: 1 }, { x: 1, y: Infinity }])(
    "seeds a hidden pending node when coordinates are invalid: %j",
    (coordinates) => {
      const source = entity("a", coordinates);
      const node = createGraphNode(source, data(), 0, 1, false);
      expect(node.position).toEqual({ x: 1200 * Math.sqrt(0.5), y: 0 });
      expect(node.classes).toBe("pending-layout");
      expect(node.data).toHaveProperty("isPendingLayout", true);
      expect(getSavedGraphLayout([source]).placedNodeIds.size).toBe(0);
    },
  );

  it("discards a collapsed saved layout and marks every endpoint unplaced", () => {
    const entities = Array.from({ length: 12 }, (_, i) =>
      entity(String(i), { x: i, y: i }),
    );
    const layout = getSavedGraphLayout(entities);
    expect(layout.discardSavedCoords).toBe(true);
    expect(layout.placedNodeIds.size).toBe(0);
    const node = createGraphNode(
      entities[0],
      data(),
      0,
      entities.length,
      layout.discardSavedCoords,
    );
    expect(node.classes).toBe("pending-layout");
    expect(node.position).not.toEqual(entities[0].metadata.coordinates);
  });

  it("keeps small straight layouts and large layouts with two-dimensional spread", () => {
    const small = [entity("a", { x: 1, y: 1 }), entity("b", { x: 2, y: 2 })];
    expect(getSavedGraphLayout(small).discardSavedCoords).toBe(false);
    const spread = Array.from({ length: 12 }, (_, i) =>
      entity(String(i), { x: Math.cos(i) * 100, y: Math.sin(i) * 100 }),
    );
    expect(getSavedGraphLayout(spread).placedNodeIds.size).toBe(12);
    expect(getSavedGraphLayout([]).placedNodeIds.size).toBe(0);
  });

  it("uses original input indexes and scales the spiral for large graphs", () => {
    const node = createGraphNode(entity("a"), data(), 4, 400, false);
    const angle = 4 * Math.PI * (3 - Math.sqrt(5));
    const radius = 2000 * Math.sqrt(4.5 / 400);
    expect(node.position?.x).toBeCloseTo(Math.cos(angle) * radius);
    expect(node.position?.y).toBeCloseTo(Math.sin(angle) * radius);
  });
});
