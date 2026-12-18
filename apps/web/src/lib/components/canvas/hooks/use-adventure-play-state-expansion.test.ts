/** @vitest-environment jsdom */
/**
 * Cross-layer contract (#6028 Part B): node play state, outcome notes and Vault
 * links set on Act I survive an Act II Horizon expansion through the real
 * generator-engine (local expansion + topology re-layout), not mocks.
 */
import { describe, expect, it, vi } from "vitest";
import type { Canvas } from "@codex/canvas-engine";
import { generateAdventureLocal } from "generator-engine/public-adventure";
import {
  expandAdventureHorizonTarget,
  generateAdventureGraphTopology,
  renderAdventureScenarioToOutput,
  type AdventureExpandResult,
} from "generator-engine/adventure";
import type { AdventureNode } from "generator-engine/adventure/adventure-graph-types";
import {
  canvasEdgeToFlowEdge,
  canvasNodeToFlowNode,
} from "../canvas-workspace-helpers";
import { useAdventureCanvasExpansion } from "./use-adventure-canvas-expansion.svelte";
import { useAdventurePlayState } from "./use-adventure-play-state.svelte";

/** Real expansion whose result drops play state, like an AI rewrite could. */
async function expandDroppingPlayState(
  ...args: Parameters<typeof expandAdventureHorizonTarget>
): Promise<AdventureExpandResult> {
  const result = await expandAdventureHorizonTarget(...args);
  const document = structuredClone(result.document);
  document.graph.nodes = document.graph.nodes.map(
    ({ playState: _p, outcomeNote: _o, ...rest }) => rest,
  );
  return {
    ...result,
    document,
    output: renderAdventureScenarioToOutput(document),
  };
}

function setup(
  saveResult: boolean | undefined = undefined,
  expandHorizon?: typeof expandDroppingPlayState,
) {
  const output = generateAdventureLocal({
    genre: "Classic Fantasy",
    scale: "Short Arc (2-3 Sessions)",
    prepMode: "horizon",
  });
  const topology = generateAdventureGraphTopology(output as never);
  const canvas: Canvas = {
    id: "adv-canvas-ps",
    name: output.title,
    slug: "adv-canvas-ps",
    nodes: topology.nodes as unknown as Canvas["nodes"],
    edges: topology.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: e.type ?? "leads_to",
      label: e.label,
    })),
    metadata: {
      kind: "adventure",
      adventureScenario: output.adventureScenario,
    },
  };
  const saveCanvas = vi.fn().mockResolvedValue(saveResult);
  const vault = {
    isGuest: false,
    activeVaultId: "vault-a",
    canvases: { [canvas.id!]: canvas } as Record<string, Canvas>,
    saveCanvas,
  };
  const canvasRegistry = {
    canvases: { [canvas.id!]: canvas } as Record<string, Canvas>,
  };
  const logic = {
    nodes: canvas.nodes.map(canvasNodeToFlowNode),
    edges: canvas.edges.map(canvasEdgeToFlowEdge),
  };
  const getCanvas = () => vault.canvases[canvas.id!];
  return {
    vault,
    logic,
    saveCanvas,
    playState: useAdventurePlayState({
      vault,
      canvasRegistry,
      logic,
      getCanvas,
      notify: vi.fn(),
    }),
    expansion: useAdventureCanvasExpansion({
      vault,
      canvasRegistry,
      logic,
      getCanvas,
      clock: { now: () => 1 },
      ...(expandHorizon ? { expandHorizon } : {}),
    }),
  };
}

const dataOf = (node: { data?: unknown }) =>
  (node.data ?? {}) as AdventureNode["data"];

describe("Adventure Canvas play state across Horizon expansion", () => {
  it.each([
    ["the real local expansion", undefined],
    ["an expansion result that drops play state", expandDroppingPlayState],
  ])(
    "keeps Act I play state, outcome notes and Vault links after expanding an Act II node via %s",
    async (_label, expandHorizon) => {
      const { logic, playState, expansion, vault } = setup(
        undefined,
        expandHorizon,
      );

      const actOne = logic.nodes.filter(
        (n) => dataOf(n).act === 1 && dataOf(n).detailState !== "horizon",
      );
      expect(actOne.length).toBeGreaterThanOrEqual(2);
      const [burnedNode, resolvedNode] = actOne;

      await playState.setNodePlayState(burnedNode.id, "burned");
      await playState.setNodeOutcomeNote(burnedNode.id, "Party torched it");
      await playState.setNodePlayState(resolvedNode.id, "resolved");
      // Simulate an earlier Vault hydration link on the resolved node.
      logic.nodes = logic.nodes.map((n) =>
        n.id === resolvedNode.id
          ? { ...n, data: { ...n.data, entityId: "entity-linked-1" } }
          : n,
      );

      const horizon = logic.nodes.find(
        (n) => dataOf(n).detailState === "horizon" && dataOf(n).act === 2,
      )!;
      expect(horizon).toBeTruthy();
      await playState.setNodePlayState(horizon.id, "active");
      await playState.setNodeOutcomeNote(horizon.id, "Heading there next");
      const ok = await expansion.expandNode(
        {
          id: horizon.id,
          type: horizon.type as AdventureNode["type"],
          position: horizon.position,
          data: dataOf(horizon),
        },
        "",
        false,
      );
      expect(ok).toBe(true);
      expect(
        dataOf(logic.nodes.find((n) => n.id === horizon.id)!).detailState,
      ).not.toBe("horizon");

      const burnedAfter = dataOf(
        logic.nodes.find((n) => n.id === burnedNode.id)!,
      );
      const resolvedAfter = dataOf(
        logic.nodes.find((n) => n.id === resolvedNode.id)!,
      );
      expect(burnedAfter.playState).toBe("burned");
      expect(burnedAfter.outcomeNote).toBe("Party torched it");
      expect(resolvedAfter.playState).toBe("resolved");
      expect(resolvedAfter.entityId).toBe("entity-linked-1");
      const expandedAfter = dataOf(
        logic.nodes.find((n) => n.id === horizon.id)!,
      );
      expect(expandedAfter.playState).toBe("active");
      expect(expandedAfter.outcomeNote).toBe("Heading there next");

      // Persisted canvas keeps the same state.
      const saved = vault.canvases["adv-canvas-ps"].nodes.find(
        (n) => n.id === burnedNode.id,
      ) as unknown as AdventureNode;
      expect(saved.data.playState).toBe("burned");
      expect(saved.data.outcomeNote).toBe("Party torched it");
    },
  );

  it("leaves play state untouched when the expanded canvas fails to save", async () => {
    const failing = setup(false);
    const target = failing.logic.nodes.find(
      (n) => dataOf(n).act === 1 && dataOf(n).detailState !== "horizon",
    )!;
    // Set directly: every save fails in this fixture.
    failing.logic.nodes = failing.logic.nodes.map((n) =>
      n.id === target.id
        ? { ...n, data: { ...n.data, playState: "active" } }
        : n,
    );
    const horizon = failing.logic.nodes.find(
      (n) => dataOf(n).detailState === "horizon",
    )!;
    const ok = await failing.expansion.expandNode(
      {
        id: horizon.id,
        type: horizon.type as AdventureNode["type"],
        position: horizon.position,
        data: dataOf(horizon),
      },
      "",
      false,
    );
    expect(ok).toBe(false);
    expect(failing.expansion.expansionError).toBeTruthy();
    expect(
      dataOf(failing.logic.nodes.find((n) => n.id === target.id)!).playState,
    ).toBe("active");
  });
});
