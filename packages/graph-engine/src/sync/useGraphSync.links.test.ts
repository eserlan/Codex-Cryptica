import cytoscape from "cytoscape";
import { describe, expect, it } from "vitest";
import { syncGraphElements } from "./useGraphSync";

const link = {
  group: "edges" as const,
  data: { id: "a-b", source: "a", target: "b", isPendingLayout: true },
  classes: "pending-layout",
};
const node = (id: string) => ({ group: "nodes" as const, data: { id } });

/** Adds a link to nodes already on screen and says whether it still waits. */
function addLink(waitingNode?: string) {
  const cy = cytoscape({
    headless: true,
    elements: [{ data: { id: "a" } }, { data: { id: "b" } }],
  });
  if (waitingNode) cy.$id(waitingNode).data("isPendingLayout", true);
  syncGraphElements(cy, {
    elements: [node("a"), node("b"), link] as never,
    vaultStatus: "idle",
    initialLoaded: true,
    isTemporalMetadataEqual: () => true,
  });
  const edge = cy.$id("a-b");
  return (
    Boolean(edge.data("isPendingLayout")) || edge.hasClass("pending-layout")
  );
}

describe("links added after their nodes", () => {
  it("shows a link between nodes on screen without waiting for a layout", () => {
    expect(addLink()).toBe(false);
  });

  it("keeps a link hidden while one of its nodes is", () => {
    expect(addLink("b")).toBe(true);
  });
});
