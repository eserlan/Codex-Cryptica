/**
 * Canvas-to-AdventureScenarioDocument Synthesis & Authoritative Projection (Phase 2).
 */

import { sameName } from "../adventure-name";
import {
  ADVENTURE_EDGE_TYPE_SET,
  ADVENTURE_NODE_TYPE_SET,
  type AdventureEdge,
  type AdventureEdgeType,
  type AdventureNode,
  type AdventureNodeType,
} from "./adventure-graph-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import { parseAdventureScenarioDocument } from "./adventure-scenario-schema";
import {
  projectDiscoveryCards,
  projectLocationCards,
  projectNpcCards,
  projectThreatCards,
} from "./adventure-horizon-card-projection";
import {
  projectOutcomes,
  readOwnCanvasField,
  syncSituationFromCanvas,
} from "./adventure-horizon-situation-projection";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";
import {
  clampEscalationStep,
  normalizeAdventurePlayState,
  normalizeOutcomeNote,
  resolveCanvasEscalationBeats,
} from "./adventure-play-state";

export { parseAdventureScenarioDocument };

function resolveAdventureCanvasKind(
  node: AdventureNode,
): AdventureNodeType | null {
  if (ADVENTURE_NODE_TYPE_SET.has(node.type)) return node.type;
  const dataType = node.data?.type;
  return typeof dataType === "string" && ADVENTURE_NODE_TYPE_SET.has(dataType)
    ? (dataType as AdventureNodeType)
    : null;
}

const DIRECT_OPTIONAL_NODE_KEYS = [
  "horizon",
  "gatedBy",
  "agenda",
  "expandedFromPlayContext",
] as const;

function applyPlayStateFields(
  target: AdventureScenarioNode,
  rawPlayState: unknown,
  rawOutcomeNote: unknown,
): void {
  const playState =
    rawPlayState !== undefined
      ? normalizeAdventurePlayState(rawPlayState)
      : undefined;
  const outcomeNote = normalizeOutcomeNote(rawOutcomeNote);
  setOptionalNodeField(target, "playState", playState);
  setOptionalNodeField(target, "outcomeNote", outcomeNote);
}

function buildScenarioNodeFromCanvas(
  n: AdventureNode,
  kind: AdventureNodeType,
  id: string,
): AdventureScenarioNode {
  const d = n.data;
  const node: AdventureScenarioNode = {
    id,
    kind,
    title: d?.title?.trim() || "Untitled",
    act: d?.act ?? (kind === "situation" ? 1 : 2),
    tier: d?.tier ?? (kind === "situation" ? "entry" : "core"),
    detailState: d?.detailState ?? "detailed",
  };
  for (const key of DIRECT_OPTIONAL_NODE_KEYS) {
    if (d?.[key]) (node as unknown as Record<string, unknown>)[key] = d[key];
  }
  applyPlayStateFields(node, d?.playState, d?.outcomeNote);
  return node;
}

function findMatchingScenarioNode(
  existingNodes: readonly AdventureScenarioNode[],
  canvasNode: AdventureNode,
  kind: AdventureNodeType,
  usedIds: ReadonlySet<string>,
): AdventureScenarioNode | undefined {
  const strippedId = canvasNode.id.replace(/^node-/, "");
  return (
    existingNodes.find(
      (gn) => !usedIds.has(gn.id) && gn.id === canvasNode.id,
    ) ??
    existingNodes.find((gn) => !usedIds.has(gn.id) && gn.id === strippedId) ??
    existingNodes.find(
      (gn) =>
        !usedIds.has(gn.id) &&
        gn.kind === kind &&
        sameName(gn.title, canvasNode.data?.title ?? ""),
    )
  );
}

type OptionalScenarioNodeKey =
  | "horizon"
  | "gatedBy"
  | "agenda"
  | "expandedFromPlayContext"
  | "playState"
  | "outcomeNote";

function setOptionalNodeField<K extends OptionalScenarioNodeKey>(
  target: AdventureScenarioNode,
  key: K,
  value: AdventureScenarioNode[K] | undefined,
): void {
  if (value !== undefined) target[key] = value;
  else delete target[key];
}

function reconcileMatchedScenarioNode(
  match: AdventureScenarioNode,
  cn: AdventureNode,
): AdventureScenarioNode {
  const d = cn.data;
  const nextNode: AdventureScenarioNode = {
    ...match,
    title: d?.title?.trim() || match.title,
    act: d?.act ?? match.act,
    tier: d?.tier ?? match.tier,
    detailState: d?.detailState ?? match.detailState,
  };
  for (const key of DIRECT_OPTIONAL_NODE_KEYS) {
    setOptionalNodeField(
      nextNode,
      key,
      (readOwnCanvasField(d, key, match[key]) || undefined) as never,
    );
  }
  applyPlayStateFields(
    nextNode,
    readOwnCanvasField(d, "playState", match.playState),
    readOwnCanvasField(d, "outcomeNote", match.outcomeNote),
  );
  return nextNode;
}

function reconcileScenarioNodes(
  existingNodes: readonly AdventureScenarioNode[],
  canvasNodes: readonly AdventureNode[],
) {
  const usedIds = new Set<string>();
  const reconciledNodes: AdventureScenarioNode[] = [];
  const canvasIdToScenarioId = new Map<string, string>();
  const canvasByScenarioId = new Map<string, AdventureNode>();
  const previousTitleByScenarioId = new Map<string, string>();

  for (const cn of canvasNodes) {
    const kind = resolveAdventureCanvasKind(cn);
    if (!kind) continue;
    const match = findMatchingScenarioNode(existingNodes, cn, kind, usedIds);
    const scenarioId = match ? match.id : cn.id;
    usedIds.add(scenarioId);
    canvasIdToScenarioId.set(cn.id, scenarioId);
    canvasByScenarioId.set(scenarioId, cn);

    if (!match) {
      reconciledNodes.push(buildScenarioNodeFromCanvas(cn, kind, scenarioId));
      continue;
    }

    previousTitleByScenarioId.set(scenarioId, match.title);
    reconciledNodes.push(reconcileMatchedScenarioNode(match, cn));
  }

  return {
    reconciledNodes,
    canvasIdToScenarioId,
    canvasByScenarioId,
    previousTitleByScenarioId,
  };
}

function resolveCanvasEdgeType(
  edge: AdventureEdge,
  from: string,
  to: string,
  existingEdges: readonly AdventureScenarioEdge[],
): AdventureEdgeType {
  if (edge.type && ADVENTURE_EDGE_TYPE_SET.has(edge.type)) {
    return edge.type;
  }
  const existingMatch = existingEdges.find(
    (se) =>
      se.from === from &&
      se.to === to &&
      (!edge.label || se.label === edge.label),
  );
  if (existingMatch) return existingMatch.type;
  const labelAsType = (edge.label ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
  if (ADVENTURE_EDGE_TYPE_SET.has(labelAsType)) {
    return labelAsType as AdventureEdgeType;
  }
  return "leads_to";
}

function reconcileScenarioEdges(
  existingEdges: readonly AdventureScenarioEdge[],
  canvasEdges: readonly AdventureEdge[],
  canvasIdToScenarioId: ReadonlyMap<string, string>,
): AdventureScenarioEdge[] {
  const seen = new Set<string>();
  const reconciled: AdventureScenarioEdge[] = [];
  for (const ce of canvasEdges) {
    const from = canvasIdToScenarioId.get(ce.source);
    const to = canvasIdToScenarioId.get(ce.target);
    if (!from || !to) continue;
    const type = resolveCanvasEdgeType(ce, from, to, existingEdges);
    const label = ce.label?.trim() || undefined;
    const key = `${from}|${to}|${type}|${label ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    reconciled.push({ from, to, type, ...(label ? { label } : {}) });
  }
  return reconciled;
}

/**
 * Reconcile an AdventureScenarioDocument against the live Canvas nodes and
 * edges so node edits, additions, deletions, and edge removals stay synchronized.
 */
export function reconcileScenarioDocumentWithCanvas(
  doc: AdventureScenarioDocument,
  nodes: readonly AdventureNode[],
  edges: readonly AdventureEdge[],
): AdventureScenarioDocument {
  const cloned: AdventureScenarioDocument = structuredClone(doc);
  if (nodes.length === 0) return cloned;

  const {
    reconciledNodes,
    canvasIdToScenarioId,
    canvasByScenarioId,
    previousTitleByScenarioId,
  } = reconcileScenarioNodes(cloned.graph.nodes, nodes);
  if (reconciledNodes.length === 0) return cloned;

  const reconciledEdges = reconcileScenarioEdges(
    cloned.graph.edges,
    edges,
    canvasIdToScenarioId,
  );
  const byId = new Map(reconciledNodes.map((n) => [n.id, n]));

  const currentByOldTitle = new Map<string, string>();
  for (const [id, oldTitle] of previousTitleByScenarioId) {
    const next = byId.get(id);
    if (next) currentByOldTitle.set(oldTitle.toLowerCase(), next.title);
  }
  const survivingTitleByLower = new Map<string, string>();
  for (const n of reconciledNodes) {
    survivingTitleByLower.set(n.title.toLowerCase(), n.title);
  }
  const remapRef = (name: string | undefined): string | undefined => {
    if (!name?.trim()) return undefined;
    const lower = name.trim().toLowerCase();
    return currentByOldTitle.get(lower) ?? survivingTitleByLower.get(lower);
  };
  const remapList = (items: readonly string[] | undefined): string[] =>
    Array.from(
      new Set((items ?? []).map((item) => remapRef(item)).filter(Boolean)),
    ) as string[];

  syncSituationFromCanvas(
    cloned,
    reconciledNodes.find((n) => n.kind === "situation"),
    canvasByScenarioId,
  );
  cloned.locations = projectLocationCards(
    cloned.locations,
    reconciledNodes.filter((n) => n.kind === "location"),
    reconciledEdges,
    byId,
    canvasByScenarioId,
  );
  cloned.npcs = projectNpcCards(
    cloned.npcs,
    reconciledNodes.filter((n) => n.kind === "npc"),
    reconciledEdges,
    byId,
    canvasByScenarioId,
    remapRef,
  );
  cloned.threats = projectThreatCards(
    cloned.threats,
    reconciledNodes.filter((n) => n.kind === "threat"),
    canvasByScenarioId,
    remapList,
  );
  cloned.discoveries = projectDiscoveryCards(
    cloned.discoveries,
    reconciledNodes.filter((n) => n.kind === "clue"),
    reconciledEdges,
    byId,
    canvasByScenarioId,
    remapList,
  );
  cloned.outcomes = projectOutcomes(
    reconciledNodes.filter((n) => n.kind === "outcome"),
    canvasByScenarioId,
  );
  cloned.escalationBeats = cloned.escalationBeats.map((beat) => ({
    ...beat,
    ...(beat.involves ? { involves: remapList(beat.involves) } : {}),
  }));
  cloned.climaxSetPieces = cloned.climaxSetPieces.map((climax) => ({
    ...climax,
    location: remapRef(climax.location) ?? climax.location,
    ...(climax.involves ? { involves: remapList(climax.involves) } : {}),
  }));
  cloned.graph = { nodes: reconciledNodes, edges: reconciledEdges };
  return cloned;
}

function readSituationString(
  sitNode: AdventureNode | undefined,
  key:
    | "title"
    | "summary"
    | "description"
    | "coldOpen"
    | "hiddenTruth"
    | "midpointTurn",
  fallback = "",
): string {
  const val = sitNode?.data?.[key];
  return typeof val === "string" && val.length > 0 ? val : fallback;
}

function createEmptyScenarioDocument(
  nodes: readonly AdventureNode[],
): AdventureScenarioDocument {
  const sitNode = nodes.find((n) => n.type === "situation");
  const summary = readSituationString(sitNode, "summary");
  const description = readSituationString(sitNode, "description");
  return {
    version: 1,
    prepMode: nodes.some((n) => n.data?.detailState === "horizon")
      ? "horizon"
      : "full",
    themeId: "fantasy",
    genre: "Classic Fantasy",
    archetype: "Investigation & Mystery",
    scale: "Short Arc (2-3 Sessions)",
    tone: "Heroic & High Stakes",
    title: readSituationString(sitNode, "title", "Adventure Canvas"),
    summary,
    throughline: summary || description,
    lockedTruth: {
      coldOpen: readSituationString(sitNode, "coldOpen", summary),
      initialSituation: summary,
      primaryObjective: description,
      hiddenTruth: readSituationString(sitNode, "hiddenTruth"),
      midpointTurn: readSituationString(sitNode, "midpointTurn"),
      assets: [],
    },
    locations: [],
    npcs: [],
    threats: [],
    discoveries: [],
    escalationBeats: [],
    climaxSetPieces: [],
    complications: [],
    rewards: [],
    outcomes: [],
    hooks: [],
    graph: { nodes: [], edges: [] },
    playUpdates: [],
  };
}

/**
 * Synthesize or sync an AdventureScenarioDocument from Canvas nodes/edges/metadata.
 */
export function synthesizeScenarioDocumentFromCanvas(
  nodes: readonly AdventureNode[],
  edges: readonly AdventureEdge[],
  metadata?: Record<string, unknown>,
): AdventureScenarioDocument {
  const existing = parseAdventureScenarioDocument(metadata?.adventureScenario);
  const baseDoc = existing ?? createEmptyScenarioDocument(nodes);
  const reconciled = reconcileScenarioDocumentWithCanvas(baseDoc, nodes, edges);
  const hasMetadataStep = Boolean(
    metadata && Object.hasOwn(metadata, "escalationStep"),
  );
  const rawStep = hasMetadataStep
    ? metadata?.escalationStep
    : reconciled.escalationStep;
  if (rawStep !== undefined) {
    const beats = resolveCanvasEscalationBeats({
      metadata: { ...metadata, adventureScenario: reconciled },
      nodes,
    });
    reconciled.escalationStep = clampEscalationStep(rawStep, beats.length);
  } else {
    delete reconciled.escalationStep;
  }
  return reconciled;
}
