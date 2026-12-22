import { describe, expect, it } from "vitest";
import { validateAdventureGraph } from "./adventure-graph-validator";
import { analyzeScenarioGraph } from "./adventure-scenario-analyzer";
import type {
  AdventureCanvasDocument,
  AdventureEdgeType,
} from "./adventure-graph-types";
import type {
  AdventureScenarioGraph,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";

interface EdgeDef {
  id: string;
  from: string;
  to: string;
  type: AdventureEdgeType;
}

function buildBoth(
  nodes: Array<{
    id: string;
    kind: AdventureScenarioNode["kind"];
    title: string;
    isEntry?: boolean;
    gatedBy?: string;
  }>,
  edges: EdgeDef[],
): { canvas: AdventureCanvasDocument; scenario: AdventureScenarioGraph } {
  const now = "2026-12-21T00:00:00.000Z";
  const canvas: AdventureCanvasDocument = {
    id: "contract-canvas",
    title: "Contract Test",
    summary: "Cross-validator contract test",
    genre: "fantasy",
    createdAt: now,
    updatedAt: now,
    nodes: nodes.map((n, i) => ({
      id: n.id,
      type: n.kind,
      position: { x: i * 100, y: 0 },
      data: {
        title: n.title,
        type: n.kind,
        summary: n.title,
        ...(n.gatedBy ? { gatedBy: n.gatedBy } : {}),
      },
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.from,
      target: e.to,
      type: e.type,
    })),
  };
  const scenario: AdventureScenarioGraph = {
    nodes: nodes.map((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      act: 1,
      tier: n.isEntry ? "entry" : "core",
      detailState: "detailed",
      ...(n.isEntry ? { isEntry: true } : {}),
      ...(n.gatedBy ? { gatedBy: n.gatedBy } : {}),
    })),
    edges: edges.map((e) => ({
      from: e.from,
      to: e.to,
      type: e.type,
    })),
  };
  return { canvas, scenario };
}

describe("graph validator contract (#6128)", () => {
  it("gives matching softlock verdicts for a key-behind-lock cycle", () => {
    const { canvas, scenario } = buildBoth(
      [
        { id: "sit", kind: "situation", title: "Start" },
        { id: "vault", kind: "location", title: "Vault", isEntry: true },
        { id: "key", kind: "clue", title: "Vault Key" },
        { id: "end", kind: "outcome", title: "Win" },
      ],
      [
        { id: "e1", from: "sit", to: "vault", type: "leads_to" },
        { id: "e2", from: "vault", to: "key", type: "holds_clue" },
        { id: "e3", from: "vault", to: "key", type: "requires" },
        { id: "e4", from: "vault", to: "end", type: "resolves_to" },
      ],
    );
    const canvasSoftlocks = validateAdventureGraph(canvas).filter((w) =>
      w.id.startsWith("warn-key-behind-lock-"),
    );
    const scenarioAnalysis = analyzeScenarioGraph(scenario, undefined, {
      requireOppositionWeb: false,
    });
    expect(canvasSoftlocks).toHaveLength(1);
    expect(scenarioAnalysis.softlockCycles).toHaveLength(1);
    expect(scenarioAnalysis.softlockCycles[0]?.locationId).toBe("vault");
  });

  it("clears the softlock in both validators when an alternate key is reachable (OR semantics)", () => {
    const { canvas, scenario } = buildBoth(
      [
        { id: "sit", kind: "situation", title: "Start" },
        { id: "hall", kind: "location", title: "Hall", isEntry: true },
        { id: "key-a", kind: "clue", title: "Spare Key" },
        { id: "vault", kind: "location", title: "Vault" },
        { id: "key-b", kind: "clue", title: "Inside Key" },
        { id: "end", kind: "outcome", title: "Win" },
      ],
      [
        { id: "e1", from: "sit", to: "hall", type: "leads_to" },
        { id: "e2", from: "hall", to: "key-a", type: "holds_clue" },
        { id: "e3", from: "hall", to: "vault", type: "leads_to" },
        { id: "e4", from: "vault", to: "key-b", type: "holds_clue" },
        { id: "e5", from: "vault", to: "key-a", type: "requires" },
        { id: "e6", from: "vault", to: "key-b", type: "requires" },
        { id: "e7", from: "vault", to: "end", type: "resolves_to" },
      ],
    );
    const canvasSoftlocks = validateAdventureGraph(canvas).filter((w) =>
      w.id.startsWith("warn-key-behind-lock-"),
    );
    const scenarioAnalysis = analyzeScenarioGraph(scenario, undefined, {
      requireOppositionWeb: false,
    });
    expect(canvasSoftlocks).toHaveLength(0);
    expect(scenarioAnalysis.softlockCycles).toHaveLength(0);
    expect(scenarioAnalysis.unreachableNodeIds).toEqual([]);
  });

  it("gives matching unreachable verdicts for an isolated outcome", () => {
    const { canvas, scenario } = buildBoth(
      [
        { id: "sit", kind: "situation", title: "Start" },
        { id: "hall", kind: "location", title: "Hall", isEntry: true },
        { id: "end", kind: "outcome", title: "Orphan Ending" },
      ],
      [{ id: "e1", from: "sit", to: "hall", type: "leads_to" }],
    );
    const canvasUnreachable = validateAdventureGraph(canvas).filter((w) =>
      w.id.startsWith("warn-unreachable-outcome-"),
    );
    const scenarioAnalysis = analyzeScenarioGraph(scenario, undefined, {
      requireOppositionWeb: false,
    });
    expect(canvasUnreachable.map((w) => w.nodeId)).toEqual(["end"]);
    expect(scenarioAnalysis.unreachableNodeIds).toContain("end");
  });

  it("handles a reachable key behind a separate open path in both validators", () => {
    const { canvas, scenario } = buildBoth(
      [
        { id: "sit", kind: "situation", title: "Start" },
        { id: "entry", kind: "location", title: "Gate", isEntry: true },
        { id: "study", kind: "location", title: "Study" },
        { id: "key", kind: "clue", title: "Seal" },
        { id: "vault", kind: "location", title: "Vault" },
        { id: "end", kind: "outcome", title: "Success" },
      ],
      [
        { id: "e1", from: "sit", to: "entry", type: "leads_to" },
        { id: "e2", from: "entry", to: "study", type: "leads_to" },
        { id: "e3", from: "study", to: "key", type: "holds_clue" },
        { id: "e4", from: "entry", to: "vault", type: "leads_to" },
        { id: "e5", from: "vault", to: "key", type: "requires" },
        { id: "e6", from: "vault", to: "end", type: "resolves_to" },
      ],
    );
    const canvasWarnings = validateAdventureGraph(canvas);
    const scenarioAnalysis = analyzeScenarioGraph(scenario, undefined, {
      requireOppositionWeb: false,
    });
    expect(
      canvasWarnings.filter((w) => w.id.startsWith("warn-key-behind-lock-")),
    ).toHaveLength(0);
    expect(
      canvasWarnings.filter((w) =>
        w.id.startsWith("warn-unreachable-outcome-"),
      ),
    ).toHaveLength(0);
    expect(scenarioAnalysis.softlockCycles).toHaveLength(0);
    expect(scenarioAnalysis.unreachableNodeIds).toEqual([]);
  });

  it("keeps outcomes reachable through a threatened threat node in analyzeScenarioGraph", () => {
    const { scenario } = buildBoth(
      [
        { id: "sit", kind: "situation", title: "Start" },
        { id: "hall", kind: "location", title: "Hall", isEntry: true },
        { id: "doom", kind: "threat", title: "Flood" },
        { id: "end", kind: "outcome", title: "Ruin" },
      ],
      [
        { id: "e1", from: "sit", to: "hall", type: "leads_to" },
        { id: "e2", from: "sit", to: "doom", type: "threatens" },
        { id: "e3", from: "doom", to: "end", type: "resolves_to" },
      ],
    );
    const scenarioAnalysis = analyzeScenarioGraph(scenario, undefined, {
      requireOppositionWeb: false,
    });
    expect(scenarioAnalysis.unreachableNodeIds).toEqual([]);
    expect(scenarioAnalysis.hard).toEqual([]);
  });
});
