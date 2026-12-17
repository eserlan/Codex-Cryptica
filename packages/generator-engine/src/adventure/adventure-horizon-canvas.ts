/**
 * Canvas-to-AdventureScenarioDocument Synthesis & Sync Adapter (Phase 2).
 */

import type { AdventureEdge, AdventureNode } from "./adventure-graph-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioGraph,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";

function toBasicCard(n: AdventureNode) {
  return {
    id: n.id,
    title: n.data.title,
    act: n.data.act ?? 2,
    detailState: n.data.detailState ?? ("detailed" as const),
    text: n.data.description || n.data.title,
    involves: [] as string[],
    ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
  };
}

function isScenarioDocument(raw: unknown): raw is AdventureScenarioDocument {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return (
    r.version === 1 &&
    typeof r.title === "string" &&
    Array.isArray(r.locations) &&
    r.graph !== undefined
  );
}

/**
 * Synthesize or sync an AdventureScenarioDocument from Canvas nodes/edges/metadata.
 */
export function synthesizeScenarioDocumentFromCanvas(
  nodes: readonly AdventureNode[],
  edges: readonly AdventureEdge[],
  metadata?: Record<string, unknown>,
): AdventureScenarioDocument {
  const existing = metadata?.adventureScenario;
  if (isScenarioDocument(existing)) {
    const cloned: AdventureScenarioDocument = structuredClone(existing);
    const canvasById = new Map(
      nodes.map((n) => [n.id.replace(/^node-/, ""), n]),
    );
    cloned.graph.nodes = cloned.graph.nodes.map((gn) => {
      const cn = canvasById.get(gn.id) ?? nodes.find((n) => n.id === gn.id);
      if (!cn) return gn;
      return {
        ...gn,
        title: cn.data.title || gn.title,
        detailState: cn.data.detailState ?? gn.detailState,
        ...(cn.data.horizon ? { horizon: cn.data.horizon } : {}),
      };
    });
    return cloned;
  }

  const sitNode = nodes.find((n) => n.type === "situation");
  const scenarioNodes: AdventureScenarioNode[] = nodes.map((n) => ({
    id: n.id,
    kind: n.type,
    title: n.data.title || "Untitled",
    act: n.data.act ?? (n.type === "situation" ? 1 : 2),
    tier: n.data.tier ?? (n.type === "situation" ? "entry" : "core"),
    detailState: n.data.detailState ?? "detailed",
    ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
    ...(n.data.gatedBy ? { gatedBy: n.data.gatedBy } : {}),
    ...(n.data.agenda ? { agenda: n.data.agenda } : {}),
  }));
  const scenarioEdges: AdventureScenarioEdge[] = edges.map((e) => ({
    from: e.source,
    to: e.target,
    type: e.type ?? "leads_to",
    ...(e.label ? { label: e.label } : {}),
  }));
  const graph: AdventureScenarioGraph = {
    nodes: scenarioNodes,
    edges: scenarioEdges,
  };
  const hasHorizon = scenarioNodes.some((n) => n.detailState === "horizon");

  return {
    version: 1,
    prepMode: hasHorizon ? "horizon" : "full",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "Short Arc (2-3 Sessions)",
    tone: "Heroic & High Stakes",
    title: sitNode?.data.title || "Adventure Canvas",
    summary: sitNode?.data.summary || "",
    throughline: sitNode?.data.summary || sitNode?.data.description || "",
    lockedTruth: {
      coldOpen: sitNode?.data.coldOpen || sitNode?.data.summary || "",
      initialSituation: sitNode?.data.summary || "",
      primaryObjective: sitNode?.data.description || "",
      hiddenTruth: sitNode?.data.hiddenTruth || "",
      midpointTurn: sitNode?.data.midpointTurn || "",
      assets: [],
    },
    locations: nodes
      .filter((n) => n.type === "location")
      .map((n) => ({
        id: n.id,
        name: n.data.title,
        act: n.data.act ?? 2,
        tier: n.data.tier ?? "core",
        detailState: n.data.detailState ?? "detailed",
        connectsTo: [],
        description: n.data.description || "",
        hazard: n.data.hazard,
        leverage: n.data.leverage,
        dilemma: n.data.dilemma,
        ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
      })),
    npcs: nodes
      .filter((n) => n.type === "npc")
      .map((n) => ({
        id: n.id,
        name: n.data.title,
        act: n.data.act ?? 2,
        detailState: n.data.detailState ?? "detailed",
        role: n.data.role || "Faction actor",
        agenda: n.data.agenda,
        tactic: n.data.tactic,
        secret: n.data.secret,
        leverage: n.data.leverage,
        dilemma: n.data.dilemma,
        ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
      })),
    threats: nodes.filter((n) => n.type === "threat").map(toBasicCard),
    discoveries: nodes
      .filter((n) => n.type === "clue")
      .map((n) => ({ ...toBasicCard(n), foundAt: [], opens: "" })),
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: nodes
      .filter((n) => n.type === "outcome")
      .map((n) => n.data.description || n.data.title),
    hooks: [],
    graph,
    playUpdates: [],
  };
}
