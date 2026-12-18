import { describe, expect, it } from "vitest";
import type {
  AdventureHydrationKind,
  AdventureNode,
} from "./adventure-graph-types";
import {
  collectNodeHydrationContext,
  hydrateAdventureNodeDraft,
  inferAdventureHydrationKind,
  resolveAdventureNodeDefaultVisibility,
} from "./index";

function mkNode(
  type: AdventureNode["type"],
  data: Partial<AdventureNode["data"]> = {},
): AdventureNode {
  return {
    id: `node-${type}`,
    type,
    position: { x: 0, y: 0 },
    data: {
      title: "Sealed Ledger",
      ...data,
      type,
      detailState: "detailed",
      act: 1,
    },
  };
}

describe("hydration kind compatibility", () => {
  it("keeps a clue note/item and hidden when a character override is set on the node", () => {
    const clue = mkNode("clue", {
      hydrationKindOverride: "character" as AdventureHydrationKind,
    });
    expect(["item", "note"]).toContain(inferAdventureHydrationKind(clue));
    expect(resolveAdventureNodeDefaultVisibility("clue", "character")).toBe(
      "hidden",
    );
  });

  it("ignores incompatible explicit overrides in inference and direct hydration", async () => {
    const clue = mkNode("clue");
    expect(inferAdventureHydrationKind(clue, "faction")).not.toBe("faction");

    const context = collectNodeHydrationContext({
      node: clue,
      nodes: [clue],
      edges: [],
      genre: "Classic Fantasy",
    });
    const draft = await hydrateAdventureNodeDraft(context, {
      hydrationKindOverride: "character",
    });
    expect(draft.hydrationKind).not.toBe("character");
    expect(draft.visibility).toBe("hidden");
  });

  it("still honours compatible overrides", () => {
    expect(inferAdventureHydrationKind(mkNode("npc"), "faction")).toBe(
      "faction",
    );
    expect(resolveAdventureNodeDefaultVisibility("threat", "creature")).toBe(
      "hidden",
    );
    expect(resolveAdventureNodeDefaultVisibility("npc", "character")).toBe(
      "visible",
    );
  });
});
