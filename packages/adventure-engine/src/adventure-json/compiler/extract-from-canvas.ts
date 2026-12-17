import {
  actOf,
  canvasNodeTitle,
  canvasNodeType,
  isScenarioDoc,
  overlayScenarioFromCanvas,
  readCanvasHorizon,
  str,
  strArray,
} from "./extract-canvas-overlay";
import { extractScenarioFromMarkdown } from "./extract-from-markdown";
import type {
  CompilableAdventureEdge,
  CompilableAdventureNode,
  CompilableAdventureScenarioDocument,
  CompilableCanvasInput,
  CompilableLocationCard,
  CompilableNpcCard,
} from "./types";

const CANVAS_NODE_KINDS = new Set([
  "situation",
  "location",
  "npc",
  "clue",
  "threat",
  "outcome",
]);

function toCanvasNodeCard(node: import("./types").CompilableCanvasNode) {
  return {
    id: node.id,
    title: canvasNodeTitle(node),
    act: actOf(node.data?.act, 2),
    detailState: (node.data?.detailState === "horizon"
      ? "horizon"
      : "detailed") as "horizon" | "detailed",
    text: str(node.data?.description) || canvasNodeTitle(node),
    involves: [] as string[],
    horizon: readCanvasHorizon(node.data ?? {}),
  };
}

/** Normalize an Adventure Canvas document (with optional metadata.adventureScenario or linkedNote). */
export function extractScenarioFromCanvas(
  canvas: CompilableCanvasInput,
): CompilableAdventureScenarioDocument | null {
  const embedded = canvas.metadata?.adventureScenario;
  if (isScenarioDoc(embedded)) {
    return overlayScenarioFromCanvas(embedded, canvas);
  }
  if (canvas.nodes.length === 0) {
    return canvas.linkedNote
      ? extractScenarioFromMarkdown(canvas.linkedNote)
      : null;
  }

  const advNodes = canvas.nodes.filter((n) =>
    CANVAS_NODE_KINDS.has(canvasNodeType(n)),
  );
  if (advNodes.length === 0 && canvas.linkedNote) {
    return extractScenarioFromMarkdown(canvas.linkedNote);
  }
  if (advNodes.length === 0) return null;

  const sitNode = advNodes.find((n) => canvasNodeType(n) === "situation");
  const sitData = sitNode?.data ?? {};
  const title =
    str(sitData.title) ||
    str(canvas.name) ||
    str(canvas.title) ||
    "Adventure Canvas";

  const locations: CompilableLocationCard[] = advNodes
    .filter((n) => canvasNodeType(n) === "location")
    .map((n, idx) => {
      const d = n.data ?? {};
      const detailState = d.detailState === "horizon" ? "horizon" : "detailed";
      return {
        id: n.id,
        name: canvasNodeTitle(n),
        act: actOf(d.act, 2),
        tier: d.tier === "entry" || d.tier === "crucible" ? d.tier : "core",
        detailState,
        isEntry: d.isEntry === true || d.tier === "entry",
        isCrucible: d.isCrucible === true || d.tier === "crucible",
        connectsTo: strArray(d.connectsTo),
        gatedBy: str(d.gatedBy) || undefined,
        description:
          str(d.description) ||
          (detailState === "horizon"
            ? ""
            : canvasNodeTitle(n) || `Location ${idx + 1}`),
        hazard: str(d.hazard) || undefined,
        leverage: str(d.leverage) || undefined,
        dilemma: str(d.dilemma) || undefined,
        horizon: readCanvasHorizon(d),
      };
    });

  const npcs: CompilableNpcCard[] = advNodes
    .filter((n) => canvasNodeType(n) === "npc")
    .map((n) => {
      const d = n.data ?? {};
      return {
        id: n.id,
        name: canvasNodeTitle(n),
        act: actOf(d.act, 2),
        detailState: d.detailState === "horizon" ? "horizon" : "detailed",
        operatesAt: str(d.operatesAt) || undefined,
        opposes: str(d.opposes) || undefined,
        role: str(d.role) || "Faction actor",
        agenda: str(d.agenda) || undefined,
        tactic: str(d.tactic) || undefined,
        secret: str(d.secret) || undefined,
        leverage: str(d.leverage) || undefined,
        dilemma: str(d.dilemma) || undefined,
        horizon: readCanvasHorizon(d),
      };
    });

  const graphNodes: CompilableAdventureNode[] = advNodes.map((n) => {
    const d = n.data ?? {};
    const kind = canvasNodeType(n);
    const horizon = readCanvasHorizon(d);
    return {
      id: n.id,
      kind,
      title: canvasNodeTitle(n),
      act: actOf(d.act, kind === "situation" ? 1 : 2),
      tier:
        d.tier === "entry" || d.tier === "crucible"
          ? d.tier
          : kind === "situation"
            ? "entry"
            : "core",
      detailState: d.detailState === "horizon" ? "horizon" : "detailed",
      ...(d.isEntry === true ? { isEntry: true } : {}),
      ...(d.isCrucible === true ? { isCrucible: true } : {}),
      ...(horizon ? { horizon } : {}),
    };
  });

  const graphEdges: CompilableAdventureEdge[] = canvas.edges.map((e) => ({
    from: e.source,
    to: e.target,
    type: str(e.type) || "leads_to",
    ...(str(e.label) ? { label: str(e.label) } : {}),
  }));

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
    lockedTruth: {
      coldOpen: str(sitData.coldOpen) || str(sitData.summary),
      initialSituation:
        str(sitData.summary) ||
        str(sitData.description) ||
        `The situation unfolds around ${title}.`,
      primaryObjective:
        str(sitData.description) ||
        str(sitData.summary) ||
        `Investigate ${title}.`,
      hiddenTruth: str(sitData.hiddenTruth),
      midpointTurn: str(sitData.midpointTurn),
      assets: [],
    },
    locations,
    npcs,
    threats: advNodes
      .filter((n) => canvasNodeType(n) === "threat")
      .map((n) => toCanvasNodeCard(n)),
    discoveries: advNodes
      .filter((n) => canvasNodeType(n) === "clue")
      .map((n) => ({
        ...toCanvasNodeCard(n),
        foundAt: [],
        opens: "",
      })),
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: advNodes
      .filter((n) => canvasNodeType(n) === "outcome")
      .map((n) => str(n.data?.description) || canvasNodeTitle(n)),
    hooks: [],
    graph: { nodes: graphNodes, edges: graphEdges },
    playUpdates: [],
  };
}
