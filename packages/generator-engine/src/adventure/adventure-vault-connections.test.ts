import { describe, expect, it } from "vitest";
import type { AdventureEdge, AdventureNode } from "./adventure-graph-types";
import {
  buildVaultConnectionDedupeKey,
  mapAdventureEdgeToVaultConnection,
  planAdventureVaultConnections,
  type ExistingVaultEntityConnections,
} from "./index";

function makeNode(
  id: string,
  type: AdventureNode["type"],
  title: string,
  entityId?: string,
): AdventureNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: {
      title,
      type,
      ...(entityId ? { entityId } : {}),
    },
  };
}

describe("adventure-vault-connections", () => {
  it("maps every AdventureEdgeType with secrecy flags on holds_clue and requires", () => {
    expect(mapAdventureEdgeToVaultConnection("leads_to")).toEqual({
      type: "related_to",
      label: "leads to",
      hidden: false,
    });
    expect(mapAdventureEdgeToVaultConnection("requires", "Tide Key")).toEqual({
      type: "related_to",
      label: "requires: Tide Key",
      hidden: true,
    });
    expect(
      mapAdventureEdgeToVaultConnection("requires", "requires: Tide Key"),
    ).toEqual({
      type: "related_to",
      label: "requires: Tide Key",
      hidden: true,
    });
    expect(
      mapAdventureEdgeToVaultConnection("holds_clue", "Forged Ledger"),
    ).toEqual({
      type: "owns",
      label: "holds clue: Forged Ledger",
      hidden: true,
    });
    expect(mapAdventureEdgeToVaultConnection("opposes")).toEqual({
      type: "enemy",
      label: "opposes",
      hidden: false,
    });
    expect(mapAdventureEdgeToVaultConnection("threatens")).toEqual({
      type: "enemy",
      label: "threatens",
      hidden: false,
    });
    expect(mapAdventureEdgeToVaultConnection("fears")).toEqual({
      type: "related_to",
      label: "fears",
      hidden: false,
    });
    expect(mapAdventureEdgeToVaultConnection("resolves_to")).toEqual({
      type: "related_to",
      label: "resolves to",
      hidden: false,
    });
  });

  it("plans edges only between existing hydrated Vault entities and deduplicates idempotently", () => {
    const nodes: AdventureNode[] = [
      makeNode("n-loc", "location", "Lantern Pier", "ent-loc"),
      makeNode("n-clue", "clue", "Customs Ledger", "ent-clue"),
      makeNode("n-npc", "npc", "Warden Vale", "ent-npc"),
      makeNode("n-unhydrated", "npc", "Harbour Pilot"),
      makeNode("n-stale", "threat", "Drowned Baron", "ent-deleted"),
    ];

    const edges: AdventureEdge[] = [
      { id: "e1", source: "n-loc", target: "n-clue", type: "holds_clue" },
      {
        id: "e2",
        source: "n-clue",
        target: "n-loc",
        type: "requires",
        label: "Brass Key",
      },
      { id: "e3", source: "n-loc", target: "n-npc", type: "leads_to" },
      { id: "e3-dup", source: "n-loc", target: "n-npc", type: "leads_to" },
      { id: "e4", source: "n-loc", target: "n-unhydrated", type: "leads_to" },
      { id: "e5", source: "n-stale", target: "n-loc", type: "threatens" },
      { id: "e6", source: "n-loc", target: "n-loc", type: "leads_to" },
    ];

    const existingEntities: Record<string, ExistingVaultEntityConnections> = {
      "ent-loc": {
        id: "ent-loc",
        connections: [
          { target: "ent-npc", type: "RELATED_TO", label: " Leads To " },
        ],
      },
      "ent-clue": { id: "ent-clue", connections: [] },
      "ent-npc": { id: "ent-npc", connections: [] },
    };

    const planned = planAdventureVaultConnections(
      nodes,
      edges,
      existingEntities,
    );
    expect(planned).toHaveLength(2);
    expect(planned).toEqual([
      {
        action: "create",
        edgeId: "e1",
        edgeType: "holds_clue",
        sourceNodeId: "n-loc",
        targetNodeId: "n-clue",
        sourceEntityId: "ent-loc",
        targetEntityId: "ent-clue",
        type: "owns",
        label: "holds clue",
        hidden: true,
      },
      {
        action: "create",
        edgeId: "e2",
        edgeType: "requires",
        sourceNodeId: "n-clue",
        targetNodeId: "n-loc",
        sourceEntityId: "ent-clue",
        targetEntityId: "ent-loc",
        type: "related_to",
        label: "requires: Brass Key",
        hidden: true,
      },
    ]);

    const focused = planAdventureVaultConnections(
      nodes,
      edges,
      existingEntities,
      {
        focusNodeId: "n-npc",
      },
    );
    expect(focused).toEqual([]);

    expect(
      buildVaultConnectionDedupeKey("ent-npc", "RELATED_TO", " Leads To "),
    ).toBe("ent-npc::related_to::leads to");
  });

  it("leaves an existing GM-only link alone instead of hiding it from the GM", () => {
    const plan = planAdventureVaultConnections(
      [
        makeNode("n-loc", "location", "Lantern Pier", "ent-loc"),
        makeNode("n-clue", "clue", "Customs Ledger", "ent-clue"),
      ],
      [{ id: "e1", source: "n-loc", target: "n-clue", type: "holds_clue" }],
      {
        "ent-loc": {
          id: "ent-loc",
          connections: [
            {
              target: "ent-clue",
              type: "owns",
              label: "holds clue",
              gmOnly: true,
            },
          ],
        },
        "ent-clue": { id: "ent-clue", connections: [] },
      },
    );
    expect(plan).toEqual([]);
  });

  it("emits action 'hide' for existing unhidden spoiler connections and skips already-hidden ones", () => {
    const nodes: AdventureNode[] = [
      makeNode("n-loc", "location", "Lantern Pier", "ent-loc"),
      makeNode("n-clue", "clue", "Customs Ledger", "ent-clue"),
    ];
    const edges: AdventureEdge[] = [
      { id: "e1", source: "n-loc", target: "n-clue", type: "holds_clue" },
      { id: "e1-dup", source: "n-loc", target: "n-clue", type: "holds_clue" },
      {
        id: "e2",
        source: "n-clue",
        target: "n-loc",
        type: "requires",
        label: "Brass Key",
      },
    ];

    const unhiddenEntities: Record<string, ExistingVaultEntityConnections> = {
      "ent-loc": {
        id: "ent-loc",
        connections: [
          { target: "ent-clue", type: "owns", label: "holds clue" },
        ],
      },
      "ent-clue": {
        id: "ent-clue",
        connections: [
          {
            target: "ent-loc",
            type: "related_to",
            label: "requires: Brass Key",
            hidden: false,
          },
        ],
      },
    };

    const hideOps = planAdventureVaultConnections(
      nodes,
      edges,
      unhiddenEntities,
    );
    expect(hideOps).toEqual([
      {
        action: "hide",
        edgeId: "e1",
        edgeType: "holds_clue",
        sourceNodeId: "n-loc",
        targetNodeId: "n-clue",
        sourceEntityId: "ent-loc",
        targetEntityId: "ent-clue",
        type: "owns",
        label: "holds clue",
        hidden: true,
      },
      {
        action: "hide",
        edgeId: "e2",
        edgeType: "requires",
        sourceNodeId: "n-clue",
        targetNodeId: "n-loc",
        sourceEntityId: "ent-clue",
        targetEntityId: "ent-loc",
        type: "related_to",
        label: "requires: Brass Key",
        hidden: true,
      },
    ]);

    const alreadyHiddenEntities: Record<
      string,
      ExistingVaultEntityConnections
    > = {
      "ent-loc": {
        id: "ent-loc",
        connections: [
          {
            target: "ent-clue",
            type: "owns",
            label: "holds clue",
            hidden: true,
          },
        ],
      },
      "ent-clue": {
        id: "ent-clue",
        connections: [
          {
            target: "ent-loc",
            type: "related_to",
            label: "requires: Brass Key",
            hidden: true,
          },
        ],
      },
    };

    expect(
      planAdventureVaultConnections(nodes, edges, alreadyHiddenEntities),
    ).toEqual([]);
  });
});
