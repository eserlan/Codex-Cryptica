/**
 * Canvas-to-AdventureScenarioDocument Synthesis & Sync Adapter (Phase 2).
 */

import { z } from "zod";
import { sameName } from "../adventure-name";
import {
  ADVENTURE_EDGE_TYPES,
  ADVENTURE_EDGE_TYPE_SET,
  ADVENTURE_NODE_TYPES,
  ADVENTURE_NODE_TYPE_SET,
  type AdventureEdge,
  type AdventureEdgeType,
  type AdventureNode,
  type AdventureNodeType,
} from "./adventure-graph-types";
import type {
  AdventureScenarioEdge,
  AdventureScenarioGraph,
  AdventureScenarioNode,
} from "./adventure-scenario-graph";
import type { AdventureScenarioDocument } from "./adventure-scenario-types";

const DetailStateSchema = z.enum(["detailed", "horizon"]);

const HorizonSketchSchema = z
  .object({
    hook: z.string(),
    stakes: z.string(),
    gate: z.string().optional(),
    factionOwner: z.string().optional(),
  })
  .passthrough();

const ScenarioGraphNodeSchema = z
  .object({
    id: z.string(),
    kind: z.enum(ADVENTURE_NODE_TYPES),
    title: z.string(),
    act: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    tier: z.enum(["entry", "core", "crucible"]),
    detailState: DetailStateSchema,
    horizon: HorizonSketchSchema.optional(),
  })
  .passthrough();

const ScenarioGraphEdgeSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    type: z.enum(ADVENTURE_EDGE_TYPES),
    label: z.string().optional(),
  })
  .passthrough();

const AdventureScenarioDocumentSchema = z
  .object({
    version: z.literal(1),
    prepMode: z.enum(["full", "horizon"]),
    themeId: z.string(),
    genre: z.string(),
    archetype: z.string(),
    scale: z.string(),
    tone: z.string(),
    title: z.string(),
    summary: z.string(),
    throughline: z.string(),
    lockedTruth: z
      .object({
        coldOpen: z.string(),
        initialSituation: z.string(),
        primaryObjective: z.string(),
        hiddenTruth: z.string(),
        midpointTurn: z.string(),
        assets: z.array(
          z
            .object({
              name: z.string(),
              status: z.string(),
              place: z.string(),
              heldBy: z.string(),
            })
            .passthrough(),
        ),
      })
      .passthrough(),
    locations: z.array(z.record(z.string(), z.unknown())),
    npcs: z.array(z.record(z.string(), z.unknown())),
    threats: z.array(z.record(z.string(), z.unknown())),
    discoveries: z.array(z.record(z.string(), z.unknown())),
    escalationBeats: z.array(z.record(z.string(), z.unknown())),
    climaxSetPieces: z.array(z.record(z.string(), z.unknown())),
    complications: z.array(z.string()),
    rewards: z.array(z.string()),
    outcomes: z.array(z.string()),
    hooks: z.array(z.string()),
    graph: z.object({
      nodes: z.array(ScenarioGraphNodeSchema),
      edges: z.array(ScenarioGraphEdgeSchema),
    }),
    playUpdates: z.array(
      z
        .object({
          id: z.string(),
          targetLabel: z.string(),
          summary: z.string(),
          timestamp: z.string(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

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

/** Validate and return an untrusted Canvas scenario metadata payload, or null if malformed. */
export function parseAdventureScenarioDocument(
  raw: unknown,
): AdventureScenarioDocument | null {
  const parsed = AdventureScenarioDocumentSchema.safeParse(raw);
  return parsed.success
    ? (parsed.data as unknown as AdventureScenarioDocument)
    : null;
}

function resolveAdventureCanvasKind(
  node: AdventureNode,
): AdventureNodeType | null {
  if (ADVENTURE_NODE_TYPE_SET.has(node.type)) {
    return node.type;
  }
  const dataType = node.data?.type;
  return typeof dataType === "string" && ADVENTURE_NODE_TYPE_SET.has(dataType)
    ? (dataType as AdventureNodeType)
    : null;
}

function buildScenarioNodeFromCanvas(
  n: AdventureNode,
  kind: AdventureNodeType,
  id: string,
): AdventureScenarioNode {
  return {
    id,
    kind,
    title: n.data.title || "Untitled",
    act: n.data.act ?? (kind === "situation" ? 1 : 2),
    tier: n.data.tier ?? (kind === "situation" ? "entry" : "core"),
    detailState: n.data.detailState ?? "detailed",
    ...(n.data.horizon ? { horizon: n.data.horizon } : {}),
    ...(n.data.gatedBy ? { gatedBy: n.data.gatedBy } : {}),
    ...(n.data.agenda ? { agenda: n.data.agenda } : {}),
  };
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

function reconcileScenarioNodes(
  existingNodes: readonly AdventureScenarioNode[],
  canvasNodes: readonly AdventureNode[],
): {
  reconciledNodes: AdventureScenarioNode[];
  canvasIdToScenarioId: Map<string, string>;
} {
  const usedIds = new Set<string>();
  const reconciledNodes: AdventureScenarioNode[] = [];
  const canvasIdToScenarioId = new Map<string, string>();

  for (const cn of canvasNodes) {
    const kind = resolveAdventureCanvasKind(cn);
    if (!kind) continue;
    const match = findMatchingScenarioNode(existingNodes, cn, kind, usedIds);
    if (match) {
      usedIds.add(match.id);
      canvasIdToScenarioId.set(cn.id, match.id);
      const horizon = cn.data?.horizon ?? match.horizon;
      reconciledNodes.push({
        ...match,
        title: cn.data?.title || match.title,
        detailState: cn.data?.detailState ?? match.detailState,
        ...(horizon ? { horizon } : {}),
      });
    } else {
      const scenarioId = cn.id;
      usedIds.add(scenarioId);
      canvasIdToScenarioId.set(cn.id, scenarioId);
      reconciledNodes.push(buildScenarioNodeFromCanvas(cn, kind, scenarioId));
    }
  }

  return { reconciledNodes, canvasIdToScenarioId };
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

function syncCardsFromReconciledNodes<
  T extends { id: string; detailState: string; horizon?: unknown },
>(
  cards: readonly T[],
  byId: ReadonlyMap<string, AdventureScenarioNode>,
  titleKey: "name" | "title",
): T[] {
  return cards.map((card) => {
    const gn = byId.get(card.id);
    if (!gn) return card;
    return {
      ...card,
      [titleKey]: gn.title,
      detailState: gn.detailState,
      ...(gn.horizon ? { horizon: gn.horizon } : {}),
    };
  });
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

  const { reconciledNodes, canvasIdToScenarioId } = reconcileScenarioNodes(
    cloned.graph.nodes,
    nodes,
  );
  if (reconciledNodes.length === 0) return cloned;

  const byId = new Map(reconciledNodes.map((n) => [n.id, n]));
  cloned.graph = {
    nodes: reconciledNodes,
    edges: reconcileScenarioEdges(
      cloned.graph.edges,
      edges,
      canvasIdToScenarioId,
    ),
  };
  cloned.locations = syncCardsFromReconciledNodes(
    cloned.locations,
    byId,
    "name",
  );
  cloned.npcs = syncCardsFromReconciledNodes(cloned.npcs, byId, "name");
  cloned.threats = syncCardsFromReconciledNodes(cloned.threats, byId, "title");
  cloned.discoveries = syncCardsFromReconciledNodes(
    cloned.discoveries,
    byId,
    "title",
  );
  return cloned;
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
  if (existing) {
    return reconcileScenarioDocumentWithCanvas(existing, nodes, edges);
  }

  const sitNode = nodes.find((n) => n.type === "situation");
  const scenarioNodes: AdventureScenarioNode[] = nodes.map((n) =>
    buildScenarioNodeFromCanvas(n, n.type, n.id),
  );
  const scenarioEdges: AdventureScenarioEdge[] = edges.map((e) => ({
    from: e.source,
    to: e.target,
    type: resolveCanvasEdgeType(e, e.source, e.target, []),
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
