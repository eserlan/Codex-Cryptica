import { describe, expectTypeOf, it } from "vitest";
import type { GraphEdge, GraphElement, GraphNode } from "./graph-elements";
import type {
  GraphEdge as PublicEdge,
  GraphElement as PublicElement,
  GraphNode as PublicNode,
} from "./transformer";

describe("graph element contracts", () => {
  it("preserves the public transformer types", () => {
    expectTypeOf<PublicNode>().toEqualTypeOf<GraphNode>();
    expectTypeOf<PublicEdge>().toEqualTypeOf<GraphEdge>();
    expectTypeOf<PublicElement>().toEqualTypeOf<GraphElement>();
  });

  it("distinguishes nodes from edges through their group", () => {
    expectTypeOf<
      Extract<GraphElement, { group: "nodes" }>
    >().toEqualTypeOf<GraphNode>();
    expectTypeOf<
      Extract<GraphElement, { group: "edges" }>
    >().toEqualTypeOf<GraphEdge>();
    expectTypeOf<GraphNode>().not.toEqualTypeOf<GraphEdge>();
  });
});
