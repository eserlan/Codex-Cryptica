/**
 * Pure Spoiler-Free Adventure Scenario Map Projection, Layout & Badges (#6421).
 *
 * Kept free of AI, genre-table, hydration, and Node modules so shared
 * browser/Canvas bundles stay within static route budgets.
 */

import type {
  AdventureScenarioDetailState,
  AdventureScenarioEdge,
  AdventureScenarioGraph,
  AdventureScenarioNode,
  AdventureScenarioTier,
} from "./adventure-scenario-graph";
import type {
  AdventureClockSpec,
  AdventureDiscoveryCard,
  AdventureLocationCard,
  AdventureRouteEntry,
  AdventureRouteStatus,
  AdventureRouteSummary,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";
import {
  extractMarkdownTables,
  singularUnit,
  travelCostLabel,
  type ParsedMarkdownTable,
} from "./adventure-topology-tables";

export interface AdventureScenarioMapInput {
  adventureScenario?: AdventureScenarioDocument;
  adventureGraph?: AdventureScenarioGraph;
}

export interface AdventureScenarioMapNode {
  id: string;
  title: string;
  act: 1 | 2 | 3 | 4;
  tier: AdventureScenarioTier;
  detailState: AdventureScenarioDetailState;
  isEntry: boolean;
  isCrucible: boolean;
  gatedBy?: string;
  connectsTo: string[];
  isCurrent?: boolean;
  playState?: "visited" | "frontier";
  isLocked?: boolean;
  isGmOnly?: boolean;
}

export interface AdventureScenarioMapEdge {
  id: string;
  from: string;
  to: string;
  twoWay: boolean;
  status: AdventureRouteStatus;
  /** Present iff travel times are meaningful (`hasTravelTimes === true` or legacy positive cost + unit). */
  cost?: number;
  unit?: string;
  /** Compact SVG pill text (e.g. "0.75 stages"). */
  costBadge?: string;
  /** Human wording from `travelCostLabel` for aria-label & inspector. */
  costLabel?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCostLabel?: string;
}

export interface AdventureScenarioMapProjection {
  shapeLabel?: string;
  hasTravelTimes: boolean;
  unit?: string;
  nodes: AdventureScenarioMapNode[];
  edges: AdventureScenarioMapEdge[];
}

export interface AdventureScenarioMapColumn {
  key: number;
  label: string;
  x: number;
  width: number;
}

export interface AdventureScenarioMapLayoutNode extends AdventureScenarioMapNode {
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AdventureScenarioMapLayoutEdge extends AdventureScenarioMapEdge {
  path: string;
  labelX: number;
  labelY: number;
}

export interface AdventureScenarioMapLayout {
  width: number;
  height: number;
  usedBfsFallback: boolean;
  columns: AdventureScenarioMapColumn[];
  nodes: AdventureScenarioMapLayoutNode[];
  edges: AdventureScenarioMapLayoutEdge[];
}

export interface AdventureBadgeClockView {
  mode: "time" | "local" | "events";
  modeLabel: string;
  lengthLabel?: string;
  fastestRouteLabel?: string;
  spareBudgetLabel?: string;
  delayCostLabel?: string;
  stepsLabel?: string;
  trigger?: string;
  note?: string;
}

export interface AdventureBadgeLocationItem {
  id: string;
  name: string;
  act: 1 | 2 | 3 | 4;
  tier: AdventureScenarioTier;
  detailState: AdventureScenarioDetailState;
  isEntry: boolean;
  isCrucible: boolean;
  gatedBy?: string;
  connectsTo: string[];
}

export interface AdventureBadgeDiscoveryItem {
  id: string;
  title: string;
  foundAt: string[];
  opens?: string;
}

export interface AdventureReplacedTables {
  clock: boolean;
  routes: boolean;
  discoveries: boolean;
}

export interface AdventureBadgeView {
  clock: AdventureBadgeClockView | null;
  locations: AdventureBadgeLocationItem[];
  discoveries: AdventureBadgeDiscoveryItem[];
  replacedTables: AdventureReplacedTables;
}

interface TravelTimePolicy {
  explicitNoTravelTimes: boolean;
  explicitHasTravelTimes: boolean;
  summaryUnit?: string;
}

const VALID_ACTS = new Set([1, 2, 3, 4]);
const VALID_TIERS = new Set(["entry", "core", "crucible"]);

function normTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function clampAct(act: unknown): 1 | 2 | 3 | 4 {
  return VALID_ACTS.has(act as number) ? (act as 1 | 2 | 3 | 4) : 2;
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function firstDefined<T>(...values: Array<T | undefined>): T | undefined {
  return values.find((v) => v !== undefined);
}

function positiveFinite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

export function formatCostBadge(cost: number, unit: string): string {
  return `${cost} ${cost === 1 ? singularUnit(unit) : unit}`;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function resolveTier(
  node: AdventureScenarioNode,
  isEntry: boolean,
  isCrucible: boolean,
): AdventureScenarioTier {
  if (VALID_TIERS.has(node.tier)) return node.tier;
  if (isCrucible) return "crucible";
  return isEntry ? "entry" : "core";
}

function buildLocationIndex(
  locationNodes: readonly AdventureScenarioNode[],
  locationCards: readonly AdventureLocationCard[],
) {
  const cardById = new Map<string, AdventureLocationCard>();
  const cardByTitle = new Map<string, AdventureLocationCard>();
  for (const card of locationCards) {
    if (card.id) cardById.set(card.id, card);
    if (card.name) cardByTitle.set(normTitle(card.name), card);
  }
  const nodeById = new Map<string, AdventureScenarioNode>();
  const nodeByTitle = new Map<string, AdventureScenarioNode>();
  for (const node of locationNodes) {
    nodeById.set(node.id, node);
    nodeByTitle.set(normTitle(node.title), node);
  }
  return { cardById, cardByTitle, nodeById, nodeByTitle };
}

function matchCard(
  node: AdventureScenarioNode,
  cardById: ReadonlyMap<string, AdventureLocationCard>,
  cardByTitle: ReadonlyMap<string, AdventureLocationCard>,
): AdventureLocationCard | undefined {
  return cardById.get(node.id) ?? cardByTitle.get(normTitle(node.title));
}

function buildGatedByMap(
  locationNodes: readonly AdventureScenarioNode[],
  cardById: ReadonlyMap<string, AdventureLocationCard>,
  cardByTitle: ReadonlyMap<string, AdventureLocationCard>,
): Map<string, string> {
  const gatedByNodeId = new Map<string, string>();
  for (const node of locationNodes) {
    const card = matchCard(node, cardById, cardByTitle);
    const gate = firstDefined(
      cleanText(node.gatedBy),
      cleanText(card?.gatedBy),
    );
    if (gate) gatedByNodeId.set(node.id, gate);
  }
  return gatedByNodeId;
}

function buildEdgeCostFields(
  rawCost: unknown,
  rawUnit: unknown,
  allowCost: boolean,
): Pick<AdventureScenarioMapEdge, "cost" | "unit" | "costBadge" | "costLabel"> {
  if (!allowCost) return {};
  const cost = positiveFinite(rawCost);
  const unit = cleanText(rawUnit);
  if (cost === undefined || !unit) return {};
  return {
    cost,
    unit,
    costBadge: formatCostBadge(cost, unit),
    costLabel: travelCostLabel(cost, unit),
  };
}

function buildProjectedEdge(params: {
  id: string;
  from: string;
  to: string;
  twoWay: boolean;
  status: AdventureRouteStatus;
  rawCost: unknown;
  rawUnit: unknown;
  allowCost: boolean;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: unknown;
}): AdventureScenarioMapEdge {
  const costFields = buildEdgeCostFields(
    params.rawCost,
    params.rawUnit,
    params.allowCost,
  );
  const pastCost = params.allowCost
    ? positiveFinite(params.pastLockCost)
    : undefined;
  const pastUnit = costFields.unit ?? cleanText(params.rawUnit);
  const pastLockCostLabel =
    pastCost !== undefined && pastUnit
      ? travelCostLabel(pastCost, pastUnit)
      : undefined;

  return {
    id: params.id,
    from: params.from,
    to: params.to,
    twoWay: params.twoWay,
    status: params.status,
    ...costFields,
    ...(params.opensAt ? { opensAt: params.opensAt } : {}),
    ...(params.gatedBy ? { gatedBy: params.gatedBy } : {}),
    ...(pastLockCostLabel ? { pastLockCostLabel } : {}),
  };
}

function isClockUntimed(clockSpec: AdventureClockSpec | undefined): boolean {
  if (!clockSpec) return false;
  return Boolean(
    clockSpec.mode === "events" ||
    clockSpec.local ||
    clockSpec.hasTravelTimes === false,
  );
}

function resolveTravelTimePolicy(
  clockSpec: AdventureClockSpec | undefined,
  routeSummary: AdventureRouteSummary | undefined,
): TravelTimePolicy {
  const explicitNoTravelTimes =
    isClockUntimed(clockSpec) || routeSummary?.hasTravelTimes === false;
  const hasExplicit = Boolean(
    clockSpec?.hasTravelTimes || routeSummary?.hasTravelTimes,
  );
  const explicitHasTravelTimes = !explicitNoTravelTimes && hasExplicit;
  const summaryUnit = firstDefined(
    cleanText(clockSpec?.unit),
    cleanText(routeSummary?.unit),
  );
  return { explicitNoTravelTimes, explicitHasTravelTimes, summaryUnit };
}

function collectLocationLeadsTo(
  rawEdges: readonly AdventureScenarioEdge[],
  nodeById: ReadonlyMap<string, AdventureScenarioNode>,
): {
  edges: AdventureScenarioEdge[];
  byDirected: Map<string, AdventureScenarioEdge>;
} {
  const edges = rawEdges.filter(
    (e) =>
      Boolean(e) &&
      e.type === "leads_to" &&
      nodeById.has(e.from) &&
      nodeById.has(e.to) &&
      e.from !== e.to,
  );
  const byDirected = new Map<string, AdventureScenarioEdge>();
  for (const e of edges) {
    const key = `${e.from}->${e.to}`;
    if (!byDirected.has(key)) byDirected.set(key, e);
  }
  return { edges, byDirected };
}

function findDirectedMatch(
  fromId: string,
  toId: string,
  byDirected: ReadonlyMap<string, AdventureScenarioEdge>,
): AdventureScenarioEdge | undefined {
  return (
    byDirected.get(`${fromId}->${toId}`) ?? byDirected.get(`${toId}->${fromId}`)
  );
}

function projectRouteSummaryEntry(params: {
  id: string;
  entry: AdventureRouteEntry;
  from: AdventureScenarioNode;
  to: AdventureScenarioNode;
  byDirected: ReadonlyMap<string, AdventureScenarioEdge>;
  gatedByNodeId: ReadonlyMap<string, string>;
  policy: TravelTimePolicy;
}): AdventureScenarioMapEdge {
  const { id, entry, from, to, byDirected, gatedByNodeId, policy } = params;
  const graphMatch = findDirectedMatch(from.id, to.id, byDirected);
  const fallbackGate =
    entry.status === "locked" ? gatedByNodeId.get(to.id) : undefined;

  return buildProjectedEdge({
    id,
    from: from.id,
    to: to.id,
    twoWay: Boolean(entry.twoWay),
    status: entry.status,
    rawCost: firstDefined(entry.cost, graphMatch?.cost),
    rawUnit: firstDefined(entry.unit, policy.summaryUnit, graphMatch?.unit),
    allowCost: !policy.explicitNoTravelTimes && policy.explicitHasTravelTimes,
    opensAt: cleanText(entry.opensAt),
    gatedBy: firstDefined(cleanText(entry.gatedBy), fallbackGate),
    pastLockCost: entry.pastLockCost,
  });
}

function projectRemainingGraphEdge(params: {
  id: string;
  edge: AdventureScenarioEdge;
  byDirected: ReadonlyMap<string, AdventureScenarioEdge>;
  gatedByNodeId: ReadonlyMap<string, string>;
  policy: TravelTimePolicy;
}): AdventureScenarioMapEdge {
  const { id, edge, byDirected, gatedByNodeId, policy } = params;
  const reverse = byDirected.get(`${edge.to}->${edge.from}`);
  const twoWay = Boolean(reverse);
  const reverseGate = twoWay ? gatedByNodeId.get(edge.from) : undefined;
  const toGate = firstDefined(gatedByNodeId.get(edge.to), reverseGate);
  const status: AdventureRouteStatus =
    edge.routeStatus ?? (toGate ? "locked" : "open");

  return buildProjectedEdge({
    id,
    from: edge.from,
    to: edge.to,
    twoWay,
    status,
    rawCost: firstDefined(edge.cost, reverse?.cost),
    rawUnit: firstDefined(edge.unit, reverse?.unit, policy.summaryUnit),
    allowCost: !policy.explicitNoTravelTimes,
    gatedBy: status === "locked" ? toGate : undefined,
  });
}

function appendRouteSummaryEdges(params: {
  entries: readonly AdventureRouteEntry[];
  nodeByTitle: ReadonlyMap<string, AdventureScenarioNode>;
  byDirected: ReadonlyMap<string, AdventureScenarioEdge>;
  gatedByNodeId: ReadonlyMap<string, string>;
  policy: TravelTimePolicy;
  edges: AdventureScenarioMapEdge[];
  seenPairs: Set<string>;
}): void {
  const {
    entries,
    nodeByTitle,
    byDirected,
    gatedByNodeId,
    policy,
    edges,
    seenPairs,
  } = params;
  for (const entry of entries) {
    const from = nodeByTitle.get(normTitle(entry.from));
    const to = nodeByTitle.get(normTitle(entry.to));
    if (!from || !to || from.id === to.id) continue;
    const pk = pairKey(from.id, to.id);
    if (seenPairs.has(pk)) continue;
    seenPairs.add(pk);
    edges.push(
      projectRouteSummaryEntry({
        id: `edge-${edges.length}`,
        entry,
        from,
        to,
        byDirected,
        gatedByNodeId,
        policy,
      }),
    );
  }
}

function appendRemainingGraphEdges(params: {
  locationLeadsTo: readonly AdventureScenarioEdge[];
  byDirected: ReadonlyMap<string, AdventureScenarioEdge>;
  gatedByNodeId: ReadonlyMap<string, string>;
  policy: TravelTimePolicy;
  edges: AdventureScenarioMapEdge[];
  seenPairs: Set<string>;
}): void {
  const {
    locationLeadsTo,
    byDirected,
    gatedByNodeId,
    policy,
    edges,
    seenPairs,
  } = params;
  for (const edge of locationLeadsTo) {
    const pk = pairKey(edge.from, edge.to);
    if (seenPairs.has(pk)) continue;
    seenPairs.add(pk);
    edges.push(
      projectRemainingGraphEdge({
        id: `edge-${edges.length}`,
        edge,
        byDirected,
        gatedByNodeId,
        policy,
      }),
    );
  }
}

function finalizeTravelTimeMeta(params: {
  edges: readonly AdventureScenarioMapEdge[];
  policy: TravelTimePolicy;
  hasClockOrSummary: boolean;
}): { hasTravelTimes: boolean; unit?: string } {
  const { edges, policy, hasClockOrSummary } = params;
  const legacyHasCosts =
    !policy.explicitNoTravelTimes &&
    !hasClockOrSummary &&
    edges.some((edge) => edge.cost !== undefined);
  const hasTravelTimes = policy.explicitHasTravelTimes || legacyHasCosts;
  const unit = hasTravelTimes
    ? firstDefined(policy.summaryUnit, edges.find((edge) => edge.unit)?.unit)
    : undefined;
  return { hasTravelTimes, unit };
}

function projectEdges(params: {
  rawEdges: readonly AdventureScenarioEdge[];
  routeSummary: AdventureRouteSummary | undefined;
  clockSpec: AdventureClockSpec | undefined;
  nodeById: ReadonlyMap<string, AdventureScenarioNode>;
  nodeByTitle: ReadonlyMap<string, AdventureScenarioNode>;
  gatedByNodeId: ReadonlyMap<string, string>;
}): {
  edges: AdventureScenarioMapEdge[];
  hasTravelTimes: boolean;
  unit?: string;
} {
  const policy = resolveTravelTimePolicy(params.clockSpec, params.routeSummary);
  const { edges: locationLeadsTo, byDirected } = collectLocationLeadsTo(
    params.rawEdges,
    params.nodeById,
  );
  const edges: AdventureScenarioMapEdge[] = [];
  const seenPairs = new Set<string>();

  appendRouteSummaryEdges({
    entries: params.routeSummary?.entries ?? [],
    nodeByTitle: params.nodeByTitle,
    byDirected,
    gatedByNodeId: params.gatedByNodeId,
    policy,
    edges,
    seenPairs,
  });
  appendRemainingGraphEdges({
    locationLeadsTo,
    byDirected,
    gatedByNodeId: params.gatedByNodeId,
    policy,
    edges,
    seenPairs,
  });

  const meta = finalizeTravelTimeMeta({
    edges,
    policy,
    hasClockOrSummary: Boolean(params.clockSpec || params.routeSummary),
  });
  return { edges, ...meta };
}

function resolveNodeConnections(
  nodeId: string,
  card: AdventureLocationCard | undefined,
  edges: readonly AdventureScenarioMapEdge[],
  nodeById: ReadonlyMap<string, AdventureScenarioNode>,
): string[] {
  const cardConnections = (card?.connectsTo ?? [])
    .map((c) => c.trim())
    .filter(Boolean);
  if (cardConnections.length > 0) return cardConnections;

  return edges
    .filter((e) => e.from === nodeId || (e.twoWay && e.to === nodeId))
    .map((e) => nodeById.get(e.from === nodeId ? e.to : e.from)?.title ?? "")
    .filter(Boolean);
}

function resolveDetailState(
  node: AdventureScenarioNode,
  card: AdventureLocationCard | undefined,
): AdventureScenarioDetailState {
  return node.detailState === "horizon" || card?.detailState === "horizon"
    ? "horizon"
    : "detailed";
}

function projectLocationNode(params: {
  node: AdventureScenarioNode;
  card: AdventureLocationCard | undefined;
  gatedBy: string | undefined;
  edges: readonly AdventureScenarioMapEdge[];
  nodeById: ReadonlyMap<string, AdventureScenarioNode>;
}): AdventureScenarioMapNode {
  const { node, card, gatedBy, edges, nodeById } = params;
  const isEntry = Boolean(
    node.isEntry || card?.isEntry || node.tier === "entry",
  );
  const isCrucible = Boolean(
    node.isCrucible || card?.isCrucible || node.tier === "crucible",
  );

  return {
    id: node.id,
    title: node.title.trim(),
    act: clampAct(firstDefined(node.act, card?.act)),
    tier: resolveTier(node, isEntry, isCrucible),
    detailState: resolveDetailState(node, card),
    isEntry,
    isCrucible,
    ...(gatedBy ? { gatedBy } : {}),
    connectsTo: resolveNodeConnections(node.id, card, edges, nodeById),
  };
}

function isValidLocationNode(n: AdventureScenarioNode): boolean {
  return (
    Boolean(n) &&
    n.kind === "location" &&
    typeof n.id === "string" &&
    n.id.trim().length > 0 &&
    typeof n.title === "string" &&
    n.title.trim().length > 0
  );
}

function resolveGraphFromInput(
  input: AdventureScenarioMapInput | null | undefined,
): {
  scenario: AdventureScenarioDocument | undefined;
  graph: AdventureScenarioGraph | undefined;
} {
  const scenario = input?.adventureScenario;
  const graph = firstDefined(scenario?.graph, input?.adventureGraph);
  return { scenario, graph };
}

/**
 * Project an adventure output or scenario into a strictly spoiler-free
 * location-and-lock graph. Returns `null` when no location nodes exist.
 */
export function projectAdventureScenarioMap(
  input: AdventureScenarioMapInput | null | undefined,
): AdventureScenarioMapProjection | null {
  const { scenario, graph } = resolveGraphFromInput(input);
  if (!graph || !Array.isArray(graph.nodes)) return null;

  const locationNodes = graph.nodes.filter(isValidLocationNode);
  if (locationNodes.length === 0) return null;

  const { cardById, cardByTitle, nodeById, nodeByTitle } = buildLocationIndex(
    locationNodes,
    scenario?.locations ?? [],
  );
  const gatedByNodeId = buildGatedByMap(locationNodes, cardById, cardByTitle);

  const { edges, hasTravelTimes, unit } = projectEdges({
    rawEdges: Array.isArray(graph.edges) ? graph.edges : [],
    routeSummary: scenario?.lockedTruth?.routeSummary,
    clockSpec: scenario?.lockedTruth?.clockSpec,
    nodeById,
    nodeByTitle,
    gatedByNodeId,
  });

  const nodes = locationNodes.map((node) =>
    projectLocationNode({
      node,
      card: matchCard(node, cardById, cardByTitle),
      gatedBy: gatedByNodeId.get(node.id),
      edges,
      nodeById,
    }),
  );

  const shapeLabel = cleanText(graph.shape?.label);
  return {
    ...(shapeLabel ? { shapeLabel } : {}),
    hasTravelTimes,
    ...(unit ? { unit } : {}),
    nodes,
    edges,
  };
}

function buildAdjacency(
  nodes: readonly AdventureScenarioMapNode[],
  edges: readonly AdventureScenarioMapEdge[],
): Map<string, string[]> {
  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    if (e.twoWay) adj.get(e.to)?.push(e.from);
  }
  return adj;
}

function assignBfsColumns(
  nodes: readonly AdventureScenarioMapNode[],
  edges: readonly AdventureScenarioMapEdge[],
): Map<string, number> {
  const depth = new Map<string, number>();
  const adj = buildAdjacency(nodes, edges);
  const starts = nodes.filter((n) => n.isEntry);
  const queue = (starts.length > 0 ? starts : nodes.slice(0, 1)).map((r) => {
    depth.set(r.id, 0);
    return r.id;
  });

  while (queue.length > 0) {
    const id = queue.shift()!;
    const d = depth.get(id)!;
    for (const next of adj.get(id) ?? []) {
      if (!depth.has(next)) {
        depth.set(next, d + 1);
        queue.push(next);
      }
    }
  }

  let maxDepth = Math.max(0, ...depth.values());
  for (const n of nodes) {
    if (!depth.has(n.id)) {
      maxDepth += 1;
      depth.set(n.id, Math.min(maxDepth, Math.max(1, nodes.length - 1)));
    }
  }
  return depth;
}

const TIER_ORDER: Record<AdventureScenarioTier, number> = {
  entry: 0,
  core: 1,
  crucible: 2,
};

function compareColumnNodes(
  a: AdventureScenarioMapNode,
  b: AdventureScenarioMapNode,
): number {
  if (a.isEntry !== b.isEntry) return a.isEntry ? -1 : 1;
  if (a.isCrucible !== b.isCrucible) return a.isCrucible ? 1 : -1;
  return TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
}

const NODE_W = 196;
const NODE_H = 74;
const COL_GAP = 108;
const ROW_GAP = 42;
const PAD_X = 36;
const PAD_TOP = 54;
const PAD_BOTTOM = 36;

function buildEdgePath(
  from: AdventureScenarioMapLayoutNode,
  to: AdventureScenarioMapLayoutNode,
  parallelIndex: number,
  parallelCount: number,
): { path: string; labelX: number; labelY: number } {
  const spread = (parallelIndex - (parallelCount - 1) / 2) * 26;
  if (from.col === to.col) {
    const startX = from.x + from.width;
    const startY = from.y + from.height / 2;
    const endX = to.x + to.width;
    const endY = to.y + to.height / 2;
    const bow = 54 + Math.abs(from.row - to.row) * 18 + Math.abs(spread);
    const cx = Math.max(startX, endX) + bow;
    const cy = (startY + endY) / 2 + spread;
    return {
      path: `M ${startX} ${startY} Q ${cx} ${cy} ${endX} ${endY}`,
      labelX: 0.25 * startX + 0.5 * cx + 0.25 * endX,
      labelY: 0.25 * startY + 0.5 * cy + 0.25 * endY,
    };
  }

  const forward = from.col < to.col;
  const startX = forward ? from.x + from.width : from.x;
  const startY = from.y + from.height / 2;
  const endX = forward ? to.x : to.x + to.width;
  const endY = to.y + to.height / 2;
  const cx = (startX + endX) / 2;
  const cy = (startY + endY) / 2 + spread;

  return {
    path: `M ${startX} ${startY} Q ${cx} ${cy} ${endX} ${endY}`,
    labelX: 0.25 * startX + 0.5 * cx + 0.25 * endX,
    labelY: 0.25 * startY + 0.5 * cy + 0.25 * endY,
  };
}

function assignLayoutColumns(projection: AdventureScenarioMapProjection) {
  const distinctActs = [...new Set(projection.nodes.map((n) => n.act))].sort(
    (a, b) => a - b,
  );
  const usedBfsFallback =
    distinctActs.length <= 1 && projection.nodes.length > 1;
  const bfsDepths = usedBfsFallback
    ? assignBfsColumns(projection.nodes, projection.edges)
    : null;
  const colKeys = usedBfsFallback
    ? [...new Set(bfsDepths!.values())].sort((a, b) => a - b)
    : distinctActs;

  const buckets = new Map<number, AdventureScenarioMapNode[]>(
    colKeys.map((k) => [k, []]),
  );
  for (const node of projection.nodes) {
    buckets
      .get(usedBfsFallback ? bfsDepths!.get(node.id)! : node.act)!
      .push(node);
  }
  const columns: AdventureScenarioMapColumn[] = colKeys.map((key, idx) => ({
    key,
    label: usedBfsFallback ? `Stage ${key + 1}` : `Act ${key}`,
    x: PAD_X + idx * (NODE_W + COL_GAP),
    width: NODE_W,
  }));

  return { usedBfsFallback, colKeys, buckets, columns };
}

function buildLayoutEdges(
  edges: readonly AdventureScenarioMapEdge[],
  layoutById: ReadonlyMap<string, AdventureScenarioMapLayoutNode>,
): AdventureScenarioMapLayoutEdge[] {
  const pairCounts = new Map<string, number>();
  const pairSeen = new Map<string, number>();
  for (const edge of edges) {
    const pk = pairKey(edge.from, edge.to);
    pairCounts.set(pk, (pairCounts.get(pk) ?? 0) + 1);
  }

  return edges.flatMap((edge): AdventureScenarioMapLayoutEdge[] => {
    const from = layoutById.get(edge.from);
    const to = layoutById.get(edge.to);
    if (!from || !to) return [];
    const pk = pairKey(edge.from, edge.to);
    const idx = pairSeen.get(pk) ?? 0;
    pairSeen.set(pk, idx + 1);
    const geom = buildEdgePath(from, to, idx, pairCounts.get(pk) ?? 1);
    return [{ ...edge, ...geom }];
  });
}

/**
 * Compute deterministic Act-column (or BFS depth fallback) coordinates for
 * `AdventureScenarioMap.svelte`.
 */
export function buildAdventureScenarioMapLayout(
  projection: AdventureScenarioMapProjection,
): AdventureScenarioMapLayout {
  if (projection.nodes.length === 0) {
    return {
      width: 420,
      height: 240,
      usedBfsFallback: false,
      columns: [],
      nodes: [],
      edges: [],
    };
  }

  const { usedBfsFallback, colKeys, buckets, columns } =
    assignLayoutColumns(projection);
  const layoutNodes: AdventureScenarioMapLayoutNode[] = [];
  const layoutById = new Map<string, AdventureScenarioMapLayoutNode>();
  let maxRows = 1;

  colKeys.forEach((key, colIdx) => {
    const sorted = [...buckets.get(key)!].sort(compareColumnNodes);
    maxRows = Math.max(maxRows, sorted.length);
    sorted.forEach((node, rowIdx) => {
      const laidOut: AdventureScenarioMapLayoutNode = {
        ...node,
        col: colIdx,
        row: rowIdx,
        x: PAD_X + colIdx * (NODE_W + COL_GAP),
        y: PAD_TOP + rowIdx * (NODE_H + ROW_GAP),
        width: NODE_W,
        height: NODE_H,
      };
      layoutNodes.push(laidOut);
      layoutById.set(laidOut.id, laidOut);
    });
  });

  const layoutEdges = buildLayoutEdges(projection.edges, layoutById);
  const hasSameColEdges = layoutEdges.some((e) => {
    const a = layoutById.get(e.from);
    const b = layoutById.get(e.to);
    return a && b && a.col === b.col;
  });

  return {
    width: Math.max(
      420,
      PAD_X * 2 +
        columns.length * NODE_W +
        Math.max(0, columns.length - 1) * COL_GAP +
        (hasSameColEdges ? 56 : 0),
    ),
    height: Math.max(
      240,
      PAD_TOP +
        maxRows * NODE_H +
        Math.max(0, maxRows - 1) * ROW_GAP +
        PAD_BOTTOM,
    ),
    usedBfsFallback,
    columns,
    nodes: layoutNodes,
    edges: layoutEdges,
  };
}

function formatClockAmount(
  amount: number | undefined,
  unit: string | undefined,
): string | undefined {
  if (amount === undefined || !unit) return undefined;
  return travelCostLabel(amount, unit);
}

function formatClockLength(
  spec: AdventureClockSpec,
  unit: string | undefined,
): string | undefined {
  const core = formatClockAmount(spec.length, unit);
  if (!core) return undefined;
  return spec.unitLasts ? `${core} (${spec.unitLasts} each)` : core;
}

function buildTimeClockBadgeView(
  spec: AdventureClockSpec,
): AdventureBadgeClockView {
  const unit = cleanText(spec.unit);
  const lengthLabel = formatClockLength(spec, unit);
  const showFastest = !spec.local && spec.hasTravelTimes;
  const fastestRouteLabel = showFastest
    ? formatClockAmount(spec.fastestRouteCost, unit)
    : undefined;
  const spareBudgetLabel = formatClockAmount(spec.spareBudget, unit);
  const delayCostLabel = formatClockAmount(spec.delayCost, unit);

  // Never copy `spec.midpointCost` into player-facing clock chips.
  return {
    mode: spec.local ? "local" : "time",
    modeLabel: spec.local ? "Local" : "Time",
    ...(lengthLabel ? { lengthLabel } : {}),
    ...(fastestRouteLabel ? { fastestRouteLabel } : {}),
    ...(spareBudgetLabel ? { spareBudgetLabel } : {}),
    ...(delayCostLabel ? { delayCostLabel } : {}),
  };
}

export function buildClockBadgeView(
  spec: AdventureClockSpec | undefined,
): AdventureBadgeClockView | null {
  if (!spec) return null;
  if (spec.mode === "events") {
    return {
      mode: "events",
      modeLabel: "Events",
      ...(spec.steps ? { stepsLabel: `${spec.steps} steps` } : {}),
      trigger: spec.movedBy?.trim() || "Named story events",
      note: "No travel cost",
    };
  }
  return buildTimeClockBadgeView(spec);
}

function buildLocationBadges(
  locations: readonly AdventureLocationCard[],
): AdventureBadgeLocationItem[] {
  return locations
    .filter((l) => Boolean(cleanText(l.name)))
    .map((l) => {
      const isEntry = Boolean(l.isEntry || l.tier === "entry");
      const isCrucible = Boolean(l.isCrucible || l.tier === "crucible");
      const gatedBy = cleanText(l.gatedBy);
      return {
        id: l.id,
        name: l.name.trim(),
        act: clampAct(l.act),
        tier: l.tier,
        detailState: l.detailState === "horizon" ? "horizon" : "detailed",
        isEntry,
        isCrucible,
        ...(gatedBy ? { gatedBy } : {}),
        connectsTo: (l.connectsTo ?? []).map((c) => c.trim()).filter(Boolean),
      };
    });
}

function buildDiscoveryBadges(
  discoveries: readonly AdventureDiscoveryCard[],
): AdventureBadgeDiscoveryItem[] {
  return discoveries.flatMap((d): AdventureBadgeDiscoveryItem[] => {
    const title = cleanText(d.title);
    if (!title) return [];
    const foundAt = (d.foundAt ?? []).map((f) => f.trim()).filter(Boolean);
    const opens = cleanText(d.opens);
    if (foundAt.length === 0 && !opens) return [];
    return [{ id: d.id, title, foundAt, ...(opens ? { opens } : {}) }];
  });
}

/**
 * Project strictly allowlisted structured UI badges for Clock, Locations, and
 * Discoveries from an adventure scenario. Returns `null` when absent.
 */
export function buildAdventureBadgeView(
  input: AdventureScenarioMapInput | null | undefined,
): AdventureBadgeView | null {
  const scenario = input?.adventureScenario;
  if (!scenario) return null;

  const clock = buildClockBadgeView(scenario.lockedTruth?.clockSpec);
  const locations = buildLocationBadges(scenario.locations ?? []);
  const discoveries = buildDiscoveryBadges(scenario.discoveries ?? []);

  if (!clock && locations.length === 0 && discoveries.length === 0) {
    return null;
  }

  return {
    clock,
    locations,
    discoveries,
    replacedTables: {
      clock: Boolean(clock),
      routes: Boolean(
        scenario.lockedTruth?.routeSummary?.entries?.length ||
        locations.length > 0,
      ),
      discoveries: discoveries.length > 0,
    },
  };
}

const ROUTES_FOOTER_RE = /^\*(?:Fastest route|Quickest way)\b[^*]*\*\.?$/i;

const TABLE_MATCHERS: ReadonlyArray<{
  key: keyof AdventureReplacedTables;
  matches: (lower: readonly string[]) => boolean;
}> = [
  {
    key: "clock",
    matches: (lower) =>
      lower.length === 2 && lower[0] === "clock" && lower[1] === "value",
  },
  {
    key: "routes",
    matches: (lower) =>
      lower.includes("from") && lower.includes("to") && lower.includes("dir"),
  },
  {
    key: "discoveries",
    matches: (lower) =>
      lower.includes("discovery") && lower.includes("found at"),
  },
];

function classifyReplacedTable(
  headers: readonly string[],
  replaced: Partial<AdventureReplacedTables>,
): keyof AdventureReplacedTables | null {
  const lower = headers.map((h) => h.trim().toLowerCase());
  const hit = TABLE_MATCHERS.find(
    (entry) => Boolean(replaced[entry.key]) && entry.matches(lower),
  );
  return hit ? hit.key : null;
}

function markTableLines(
  lines: readonly string[],
  table: ParsedMarkdownTable,
  kind: "clock" | "routes" | "discoveries",
  skip: Set<number>,
): void {
  for (let k = table.startLine; k <= table.endLine; k += 1) {
    skip.add(k);
  }
  if (kind !== "routes") return;
  let next = table.endLine + 1;
  if (next < lines.length && lines[next]!.trim() === "") next += 1;
  if (next < lines.length && ROUTES_FOOTER_RE.test(lines[next]!.trim())) {
    skip.add(next);
  }
}

/**
 * Remove only the Markdown pipe tables whose structured badges are rendered on
 * screen (Clock, Routes + trailing fastest-route line, Discovery), leaving all
 * other tables and prose untouched.
 */
export function stripRenderedAdventureTables(
  markdown: string,
  replaced: Partial<AdventureReplacedTables>,
): string {
  if (!markdown) return "";
  if (!replaced.clock && !replaced.routes && !replaced.discoveries) {
    return markdown;
  }

  const tables = extractMarkdownTables(markdown);
  if (tables.length === 0) return markdown;

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const skip = new Set<number>();

  for (const table of tables) {
    const kind = classifyReplacedTable(table.headers, replaced);
    if (kind) markTableLines(lines, table, kind, skip);
  }

  if (skip.size === 0) return markdown;

  return lines
    .filter((_, idx) => !skip.has(idx))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
