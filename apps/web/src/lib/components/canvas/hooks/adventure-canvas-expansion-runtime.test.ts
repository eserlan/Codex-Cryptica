import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/svelte";
import { findNextHorizonAct } from "./adventure-canvas-expansion-runtime";

const node = (
  id: string,
  type: string,
  act: number,
  detailState: string,
): Node =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    data: { title: id, type, act, detailState },
  }) as Node;

describe("findNextHorizonAct (#6063)", () => {
  it("finds a climax-only Horizon act and anchors it to a live Flow node", () => {
    const nodes = [
      node("loc-1", "location", 1, "detailed"),
      node("loc-3", "location", 3, "detailed"),
    ];
    expect(
      findNextHorizonAct(nodes, [{ act: 3, detailState: "horizon" }]),
    ).toEqual({
      act: 3,
      anchorNodeId: "loc-3",
    });
  });

  it("falls back to the first live Flow node when the climax act has no Flow nodes", () => {
    const nodes = [node("loc-1", "location", 1, "detailed")];
    expect(
      findNextHorizonAct(nodes, [{ act: 4, detailState: "horizon" }]),
    ).toEqual({
      act: 4,
      anchorNodeId: "loc-1",
    });
  });

  it("prefers an earlier Horizon climax act over a later Flow Horizon node", () => {
    const nodes = [
      node("loc-1", "location", 1, "detailed"),
      node("loc-3", "location", 3, "horizon"),
    ];
    expect(
      findNextHorizonAct(nodes, [{ act: 2, detailState: "horizon" }]),
    ).toEqual({
      act: 2,
      anchorNodeId: "loc-1",
    });
  });

  it("returns null when all Flow nodes and climax set pieces are detailed", () => {
    const nodes = [node("loc-1", "location", 1, "detailed")];
    expect(
      findNextHorizonAct(nodes, [{ act: 3, detailState: "detailed" }]),
    ).toBeNull();
  });
});
