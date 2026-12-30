/**
 * Pure Spoiler-Free Share Topology Projection & Hydration (#6421).
 *
 * Projects `AdventureScenarioDocument` / `AdventureScenarioGraph` into the
 * compact `.strict()` `metadata.adventureTopology` payload and hydrates it back
 * into `AdventureScenarioMapProjection` and `AdventureBadgeView` on `/share/[shareId]`.
 */

import {
  GENERATOR_SHARE_ADVENTURE_LIMITS,
  GeneratorShareAdventureTopologySchema,
  type GeneratorShareAdventureClock,
  type GeneratorShareAdventureDiscovery,
  type GeneratorShareAdventureEdge,
  type GeneratorShareAdventureNode,
  type GeneratorShareAdventureTopology,
} from "schema";
import {
  buildAdventureBadgeView,
  buildClockBadgeView,
  clampAct,
  formatCostBadge,
  projectAdventureScenarioMap,
  stripRenderedAdventureTables,
  type AdventureBadgeClockView,
  type AdventureBadgeDiscoveryItem,
  type AdventureBadgeLocationItem,
  type AdventureBadgeView,
  type AdventureScenarioMapEdge,
  type AdventureScenarioMapInput,
  type AdventureScenarioMapNode,
  type AdventureScenarioMapProjection,
} from "./adventure-scenario-map";
import type {
  AdventureClockSpec,
  AdventureRouteEntry,
} from "./adventure-scenario-types";
import { travelCostLabel } from "./adventure-topology-tables";

export { stripRenderedAdventureTables };

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

function normTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function truncateLabel(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= maxLen) return trimmed;
  // Cut between words, or inside a single word too long to fit (#6451).
  const room = trimmed.slice(0, maxLen);
  const wordEnd = room.search(/\s+\S*$/);
  const kept = wordEnd > 0 ? room.slice(0, wordEnd) : room.slice(0, -1);
  return `${kept.replace(/[\s,;:.]+$/, "")}…`;
}

function boundedNumber(
  value: unknown,
  minInclusive: number,
  strictlyPositive: boolean,
): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value > GENERATOR_SHARE_ADVENTURE_LIMITS.maxNumericValue)
    return undefined;
  if (strictlyPositive ? value <= 0 : value < minInclusive) return undefined;
  return value;
}

function boundedSteps(steps: unknown): number | undefined {
  return typeof steps === "number" &&
    Number.isInteger(steps) &&
    steps >= 1 &&
    steps <= 100
    ? steps
    : undefined;
}

function sanitizeId(
  rawId: string,
  fallback: string,
  used: Set<string>,
): string {
  const maxLen = GENERATOR_SHARE_ADVENTURE_LIMITS.maxIdLength;
  const cleaned = rawId
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^[^a-zA-Z0-9]+/, "")
    .slice(0, maxLen);
  let candidate =
    cleaned && SAFE_ID_RE.test(cleaned) ? cleaned : fallback.slice(0, maxLen);
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let suffix = 2;
  while (used.has(`${candidate.slice(0, maxLen - 4)}-${suffix}`)) {
    suffix += 1;
  }
  candidate = `${candidate.slice(0, maxLen - 4)}-${suffix}`;
  used.add(candidate);
  return candidate;
}

function omitUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) out[key] = val;
  }
  return out as T;
}

function projectShareClock(
  spec: AdventureClockSpec | undefined,
): GeneratorShareAdventureClock | undefined {
  if (!spec) return undefined;
  const L = GENERATOR_SHARE_ADVENTURE_LIMITS;
  // Strict allowlist: never project `midpointCost`, `stepMarks`, `startsAt`, or `climaxAt`.
  return omitUndefined({
    mode: spec.mode === "events" ? "events" : "time",
    unit: truncateLabel(spec.unit, L.maxUnitLength),
    length: boundedNumber(spec.length, 0, true),
    unitLasts: truncateLabel(spec.unitLasts, L.maxUnitLastsLength),
    steps: boundedSteps(spec.steps),
    movedBy: truncateLabel(spec.movedBy, L.maxMovedByLength),
    local: typeof spec.local === "boolean" ? spec.local : undefined,
    fastestRouteCost: boundedNumber(spec.fastestRouteCost, 0, true),
    spareBudget: boundedNumber(spec.spareBudget, 0, false),
    delayCost: boundedNumber(spec.delayCost, 0, true),
    hasTravelTimes: Boolean(spec.hasTravelTimes),
  }) as GeneratorShareAdventureClock;
}

function buildPastLockCostLookup(
  entries: readonly AdventureRouteEntry[] | undefined,
  nodes: readonly AdventureScenarioMapNode[],
): Map<string, number> {
  const lookup = new Map<string, number>();
  if (!entries?.length) return lookup;

  const idByTitle = new Map(nodes.map((n) => [normTitle(n.title), n.id]));
  for (const entry of entries) {
    const pastCost = boundedNumber(entry.pastLockCost, 0, true);
    const fromId = idByTitle.get(normTitle(entry.from));
    const toId = idByTitle.get(normTitle(entry.to));
    if (pastCost === undefined || !fromId || !toId || fromId === toId) {
      continue;
    }
    const key = pairKey(fromId, toId);
    if (!lookup.has(key)) lookup.set(key, pastCost);
  }
  return lookup;
}

function projectShareNodes(nodes: readonly AdventureScenarioMapNode[]): {
  nodes: GeneratorShareAdventureNode[];
  idMap: Map<string, string>;
} {
  const L = GENERATOR_SHARE_ADVENTURE_LIMITS;
  const usedIds = new Set<string>();
  const idMap = new Map<string, string>();
  const out: GeneratorShareAdventureNode[] = [];

  for (const node of nodes.slice(0, L.maxNodes)) {
    const title = truncateLabel(node.title, L.maxTitleLength);
    if (!title) continue;
    const id = sanitizeId(node.id, `loc-${out.length}`, usedIds);
    idMap.set(node.id, id);
    const gatedBy = truncateLabel(node.gatedBy, L.maxGateLength);
    const connectsTo = node.connectsTo
      .map((entry) => truncateLabel(entry, L.maxTitleLength))
      .filter((entry): entry is string => Boolean(entry))
      .slice(0, L.maxConnectsTo);

    out.push({
      id,
      title,
      act: clampAct(node.act),
      tier: node.tier,
      detailState: node.detailState,
      isEntry: Boolean(node.isEntry),
      isCrucible: Boolean(node.isCrucible),
      ...(gatedBy ? { gatedBy } : {}),
      connectsTo,
    });
  }

  return { nodes: out, idMap };
}

function projectSingleShareEdge(params: {
  edge: AdventureScenarioMapEdge;
  index: number;
  usedIds: Set<string>;
  idMap: ReadonlyMap<string, string>;
  hasTravelTimes: boolean;
  pastLockLookup: ReadonlyMap<string, number>;
}): GeneratorShareAdventureEdge | null {
  const { edge, index, usedIds, idMap, hasTravelTimes, pastLockLookup } =
    params;
  const from = idMap.get(edge.from);
  const to = idMap.get(edge.to);
  if (!from || !to || from === to) return null;

  const L = GENERATOR_SHARE_ADVENTURE_LIMITS;
  const cost = hasTravelTimes ? boundedNumber(edge.cost, 0, true) : undefined;
  const pastLockCost =
    hasTravelTimes && edge.pastLockCostLabel
      ? pastLockLookup.get(pairKey(edge.from, edge.to))
      : undefined;
  const hasAnyCost = cost !== undefined || pastLockCost !== undefined;

  // Omit derived display strings (`costBadge`, `costLabel`, `pastLockCostLabel`).
  return omitUndefined({
    id: sanitizeId(edge.id, `edge-${index}`, usedIds),
    from,
    to,
    twoWay: Boolean(edge.twoWay),
    status: edge.status,
    cost,
    unit: hasAnyCost ? truncateLabel(edge.unit, L.maxUnitLength) : undefined,
    opensAt: truncateLabel(edge.opensAt, L.maxOpensAtLength),
    gatedBy: truncateLabel(edge.gatedBy, L.maxGateLength),
    pastLockCost,
  }) as GeneratorShareAdventureEdge;
}

function projectShareEdges(params: {
  edges: readonly AdventureScenarioMapEdge[];
  idMap: ReadonlyMap<string, string>;
  hasTravelTimes: boolean;
  pastLockLookup: ReadonlyMap<string, number>;
}): GeneratorShareAdventureEdge[] {
  const usedIds = new Set<string>();
  const out: GeneratorShareAdventureEdge[] = [];

  for (const edge of params.edges) {
    if (out.length >= GENERATOR_SHARE_ADVENTURE_LIMITS.maxEdges) break;
    const projected = projectSingleShareEdge({
      edge,
      index: out.length,
      usedIds,
      idMap: params.idMap,
      hasTravelTimes: params.hasTravelTimes,
      pastLockLookup: params.pastLockLookup,
    });
    if (projected) out.push(projected);
  }
  return out;
}

function projectShareDiscoveries(
  discoveries: readonly AdventureBadgeDiscoveryItem[],
): GeneratorShareAdventureDiscovery[] {
  const L = GENERATOR_SHARE_ADVENTURE_LIMITS;
  const usedIds = new Set<string>();
  const out: GeneratorShareAdventureDiscovery[] = [];

  for (const disc of discoveries.slice(0, L.maxDiscoveries)) {
    const title = truncateLabel(disc.title, L.maxTitleLength);
    if (!title) continue;
    const foundAt = disc.foundAt
      .map((place) => truncateLabel(place, L.maxTitleLength))
      .filter((place): place is string => Boolean(place))
      .slice(0, L.maxFoundAt);
    const opens = truncateLabel(disc.opens, L.maxTitleLength);
    if (foundAt.length === 0 && !opens) continue;

    out.push({
      id: sanitizeId(disc.id, `clue-${out.length}`, usedIds),
      title,
      foundAt,
      ...(opens ? { opens } : {}),
    });
  }

  return out;
}

/**
 * Project an adventure output or scenario into a strictly allowlisted,
 * spoiler-free `GeneratorShareAdventureTopology` within the 12 KiB schema cap.
 * Returns `null` when no location nodes exist or the topology exceeds the cap.
 */
export function toShareAdventureTopology(
  input: AdventureScenarioMapInput | null | undefined,
): GeneratorShareAdventureTopology | null {
  const projection = projectAdventureScenarioMap(input);
  if (!projection || projection.nodes.length === 0) return null;

  const { nodes, idMap } = projectShareNodes(projection.nodes);
  if (nodes.length === 0) return null;

  const pastLockLookup = buildPastLockCostLookup(
    input?.adventureScenario?.lockedTruth?.routeSummary?.entries,
    projection.nodes,
  );
  const edges = projectShareEdges({
    edges: projection.edges,
    idMap,
    hasTravelTimes: projection.hasTravelTimes,
    pastLockLookup,
  });

  const badgeView = buildAdventureBadgeView(input);
  const discoveries = projectShareDiscoveries(badgeView?.discoveries ?? []);
  const clock = projectShareClock(
    input?.adventureScenario?.lockedTruth?.clockSpec,
  );

  const L = GENERATOR_SHARE_ADVENTURE_LIMITS;
  const candidate = omitUndefined({
    shapeLabel: truncateLabel(projection.shapeLabel, L.maxShapeLabelLength),
    hasTravelTimes: projection.hasTravelTimes,
    unit: truncateLabel(projection.unit, L.maxUnitLength),
    clock,
    nodes,
    edges,
    discoveries,
  }) as GeneratorShareAdventureTopology;

  const parsed = GeneratorShareAdventureTopologySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/**
 * Format a shared clock summary into `AdventureBadgeClockView` without needing
 * the full scenario document (`midpointCost` is absent by schema).
 */
export function buildShareClockBadgeView(
  clock: GeneratorShareAdventureClock | undefined,
): AdventureBadgeClockView | null {
  return buildClockBadgeView(clock);
}

function hydrateShareEdge(
  edge: GeneratorShareAdventureEdge,
  topology: GeneratorShareAdventureTopology,
): AdventureScenarioMapEdge {
  const unit = edge.unit ?? topology.unit;
  const allowCost = topology.hasTravelTimes && Boolean(unit);
  const cost = allowCost ? edge.cost : undefined;
  const pastLockCostLabel =
    allowCost && edge.pastLockCost !== undefined
      ? travelCostLabel(edge.pastLockCost, unit!)
      : undefined;

  return omitUndefined({
    id: edge.id,
    from: edge.from,
    to: edge.to,
    twoWay: edge.twoWay,
    status: edge.status,
    cost,
    unit: cost !== undefined ? unit : undefined,
    costBadge: cost !== undefined ? formatCostBadge(cost, unit!) : undefined,
    costLabel: cost !== undefined ? travelCostLabel(cost, unit!) : undefined,
    opensAt: edge.opensAt,
    gatedBy: edge.gatedBy,
    pastLockCostLabel,
  }) as AdventureScenarioMapEdge;
}

/**
 * Hydrate stored `metadata.adventureTopology` into ready-to-render
 * `AdventureScenarioMapProjection` and `AdventureBadgeView` structures.
 */
export function fromShareAdventureTopology(
  topology: GeneratorShareAdventureTopology,
): {
  projection: AdventureScenarioMapProjection;
  badges: AdventureBadgeView;
} {
  const nodes: AdventureScenarioMapNode[] = topology.nodes.map((node) => ({
    id: node.id,
    title: node.title,
    act: clampAct(node.act),
    tier: node.tier,
    detailState: node.detailState,
    isEntry: node.isEntry,
    isCrucible: node.isCrucible,
    ...(node.gatedBy ? { gatedBy: node.gatedBy } : {}),
    connectsTo: [...node.connectsTo],
  }));

  const edges = topology.edges.map((edge) => hydrateShareEdge(edge, topology));

  const projection: AdventureScenarioMapProjection = omitUndefined({
    shapeLabel: topology.shapeLabel,
    hasTravelTimes: topology.hasTravelTimes,
    unit: topology.unit,
    nodes,
    edges,
  }) as AdventureScenarioMapProjection;

  const locations: AdventureBadgeLocationItem[] = nodes.map((node) => ({
    id: node.id,
    name: node.title,
    act: node.act,
    tier: node.tier,
    detailState: node.detailState,
    isEntry: node.isEntry,
    isCrucible: node.isCrucible,
    ...(node.gatedBy ? { gatedBy: node.gatedBy } : {}),
    connectsTo: [...node.connectsTo],
  }));

  const discoveries: AdventureBadgeDiscoveryItem[] = topology.discoveries.map(
    (disc) => ({
      id: disc.id,
      title: disc.title,
      foundAt: [...disc.foundAt],
      ...(disc.opens ? { opens: disc.opens } : {}),
    }),
  );

  const clock = buildShareClockBadgeView(topology.clock);

  const badges: AdventureBadgeView = {
    clock,
    locations,
    discoveries,
    replacedTables: {
      clock: Boolean(clock),
      routes: edges.length > 0 || locations.length > 0,
      discoveries: discoveries.length > 0,
    },
  };

  return { projection, badges };
}
