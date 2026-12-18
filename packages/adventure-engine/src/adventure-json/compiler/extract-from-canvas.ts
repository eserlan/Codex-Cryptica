import {
  buildDiscoveryCardFromCanvas,
  buildLocationCardFromCanvas,
  buildNpcCardFromCanvas,
  buildThreatCardFromCanvas,
  toGraphNode,
} from "./extract-canvas-cards";
import {
  adventureCanvasEdges,
  CANVAS_NODE_KINDS,
  canvasNodeTitle,
  canvasNodeType,
  createCanvasEdgeContext,
  formatCanvasOutcome,
  str,
  type CanvasEdgeContext,
} from "./extract-canvas-helpers";
import { overlayScenarioFromCanvas } from "./extract-canvas-overlay";
import { isScenarioDoc } from "./extract-scenario-schema";
import { extractScenarioFromMarkdown } from "./extract-from-markdown";
import type {
  CompilableAdventureEdge,
  CompilableAdventureNode,
  CompilableAdventureScenarioDocument,
  CompilableCanvasInput,
  CompilableCanvasNode,
  CompilableLockedTruth,
} from "./types";

function buildCanvasLockedTruth(
  sitData: Record<string, unknown>,
  title: string,
): CompilableLockedTruth {
  const summary = str(sitData.summary);
  const desc = str(sitData.description);
  return {
    coldOpen: str(sitData.coldOpen) || summary,
    initialSituation:
      str(sitData.initialSituation) ||
      summary ||
      desc ||
      `The situation unfolds around ${title}.`,
    primaryObjective:
      desc.replace(/^Objective:\s*/i, "").trim() ||
      summary ||
      `Investigate ${title}.`,
    hiddenTruth: str(sitData.hiddenTruth),
    midpointTurn: str(sitData.midpointTurn),
    assets: [],
  };
}

function buildScratchContext(
  advNodes: readonly CompilableCanvasNode[],
  edges: readonly CompilableAdventureEdge[],
): CanvasEdgeContext {
  const kindById = new Map<string, string>();
  const titleById = new Map<string, string>();
  for (const node of advNodes) {
    kindById.set(node.id, canvasNodeType(node));
    titleById.set(node.id, canvasNodeTitle(node));
  }
  return createCanvasEdgeContext(edges, kindById, titleById);
}

function nodesByKind(
  advNodes: readonly CompilableCanvasNode[],
  kind: string,
): CompilableCanvasNode[] {
  return advNodes.filter((n) => canvasNodeType(n) === kind);
}

/** Normalize an Adventure Canvas document (with optional metadata.adventureScenario or linkedNote). */
export function extractScenarioFromCanvas(
  canvas: CompilableCanvasInput,
): CompilableAdventureScenarioDocument | null {
  const embedded = canvas.metadata?.adventureScenario;
  if (isScenarioDoc(embedded)) {
    return overlayScenarioFromCanvas(embedded, canvas);
  }
  const advNodes = nodesByKindFromCanvas(canvas);
  if (advNodes.length === 0) {
    return canvas.linkedNote
      ? extractScenarioFromMarkdown(canvas.linkedNote)
      : null;
  }

  const sitData = nodesByKind(advNodes, "situation")[0]?.data ?? {};
  const title =
    str(sitData.title) ||
    str(canvas.name) ||
    str(canvas.title) ||
    "Adventure Canvas";
  const graphNodes: CompilableAdventureNode[] = advNodes.map((n) =>
    toGraphNode(n, n.id, canvasNodeType(n)),
  );
  const graphEdges: CompilableAdventureEdge[] = adventureCanvasEdges(
    canvas,
  ).map((e) => ({
    from: e.source,
    to: e.target,
    type: str(e.type) || "leads_to",
    ...(str(e.label) ? { label: str(e.label) } : {}),
  }));
  const ctx = buildScratchContext(advNodes, graphEdges);

  return {
    version: 1,
    prepMode: graphNodes.some((n) => n.detailState === "horizon")
      ? "horizon"
      : "full",
    themeId: "workspace",
    genre: "Tabletop Adventure",
    archetype: "Canvas Scenario",
    scale: "Adventure",
    tone: "",
    title,
    summary: str(sitData.summary),
    throughline: str(sitData.summary) || str(sitData.description),
    lockedTruth: buildCanvasLockedTruth(sitData, title),
    locations: nodesByKind(advNodes, "location").map((n, idx) =>
      buildLocationCardFromCanvas(n, n.id, ctx, undefined, idx),
    ),
    npcs: nodesByKind(advNodes, "npc").map((n) =>
      buildNpcCardFromCanvas(n, n.id, ctx),
    ),
    threats: nodesByKind(advNodes, "threat").map((n) =>
      buildThreatCardFromCanvas(n, n.id, ctx),
    ),
    discoveries: nodesByKind(advNodes, "clue").map((n) =>
      buildDiscoveryCardFromCanvas(n, n.id, ctx),
    ),
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: nodesByKind(advNodes, "outcome")
      .map((n) => formatCanvasOutcome(n))
      .filter(Boolean),
    hooks: [],
    graph: { nodes: graphNodes, edges: graphEdges },
    playUpdates: [],
  };
}

function nodesByKindFromCanvas(
  canvas: CompilableCanvasInput,
): CompilableCanvasNode[] {
  if (canvas.nodes.length === 0) return [];
  return canvas.nodes.filter((n) => CANVAS_NODE_KINDS.has(canvasNodeType(n)));
}
