import type {
  PlayScenarioMapNode,
  PlayScenarioMapEdge,
  AdventureLocation,
  ParsedScenarioExtension,
  RawEdgeCandidate,
  LocationLookups,
} from "./play-scenario-map-types";
import {
  resolveNameToId,
  isLocationEligibleFrontier,
  canSeeSceneLocation,
} from "./play-scenario-map-locations";
import { isRecordFieldGmOnly, type AdventureJsonV1 } from "./adventure-json";

function buildConnectsTo(
  locId: string,
  edges: readonly PlayScenarioMapEdge[],
  locationById: ReadonlyMap<string, AdventureLocation>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const edge of edges) {
    const otherId =
      edge.from === locId
        ? edge.to
        : edge.twoWay && edge.to === locId
          ? edge.from
          : undefined;
    if (!otherId) continue;
    const title = locationById.get(otherId)?.name.trim();
    if (title && !seen.has(title)) {
      seen.add(title);
      out.push(title);
    }
  }
  return out;
}

function resolveNodeLockMeta(
  locId: string,
  isVisited: boolean,
  edges: readonly PlayScenarioMapEdge[],
): { isLocked?: boolean; gatedBy?: string } {
  if (isVisited) return {};
  const reaching = edges.filter(
    (e) => e.to === locId || (e.twoWay && e.from === locId),
  );
  if (reaching.length === 0 || !reaching.every((e) => e.status === "locked")) {
    return {};
  }
  const gatedBy = reaching.find((e) => e.gatedBy)?.gatedBy;
  return { isLocked: true, ...(gatedBy ? { gatedBy } : {}) };
}

function isEntryEligible(
  id: string | undefined,
  includedIds: ReadonlySet<string>,
  visitedIds: ReadonlySet<string>,
  revealAllGmSpoilers: boolean,
): id is string {
  return Boolean(
    id && includedIds.has(id) && (revealAllGmSpoilers || visitedIds.has(id)),
  );
}

export function resolveEntryLocationId(
  pkg: AdventureJsonV1,
  ext: ParsedScenarioExtension,
  lookups: LocationLookups,
  includedIds: ReadonlySet<string>,
  visitedIds: ReadonlySet<string>,
  currentLocationId: string | undefined,
  revealAllGmSpoilers: boolean,
): string | undefined {
  const nameMap = revealAllGmSpoilers
    ? lookups.allNameMap
    : lookups.visibleNameMap;
  const fromSummary = resolveNameToId(ext.routeSummary?.entryPlace, nameMap);
  if (
    isEntryEligible(fromSummary, includedIds, visitedIds, revealAllGmSpoilers)
  ) {
    return fromSummary;
  }
  for (const scene of pkg.scenes) {
    const locId = canSeeSceneLocation(scene, lookups, revealAllGmSpoilers);
    if (isEntryEligible(locId, includedIds, visitedIds, revealAllGmSpoilers)) {
      return locId;
    }
  }
  if (currentLocationId && includedIds.has(currentLocationId)) {
    return currentLocationId;
  }
  return [...visitedIds].find((id) => includedIds.has(id));
}

function addFrontierFromEndpoint(
  frontier: Set<string>,
  visitedLocationIds: ReadonlySet<string>,
  fromLoc: AdventureLocation,
  toLoc: AdventureLocation,
): void {
  if (
    visitedLocationIds.has(fromLoc.id) &&
    !isRecordFieldGmOnly(fromLoc, "connections") &&
    !visitedLocationIds.has(toLoc.id) &&
    isLocationEligibleFrontier(toLoc, false)
  ) {
    frontier.add(toLoc.id);
  }
}

export function collectFrontierLocationIds(
  rawEdges: readonly RawEdgeCandidate[],
  visitedLocationIds: ReadonlySet<string>,
  lookups: LocationLookups,
): Set<string> {
  const frontier = new Set<string>();
  for (const edge of rawEdges) {
    const fromLoc = lookups.locationById.get(edge.from);
    const toLoc = lookups.locationById.get(edge.to);
    if (!fromLoc || !toLoc) continue;
    addFrontierFromEndpoint(frontier, visitedLocationIds, fromLoc, toLoc);
    if (edge.twoWay) {
      addFrontierFromEndpoint(frontier, visitedLocationIds, toLoc, fromLoc);
    }
  }
  return frontier;
}

interface NodeProjectionContext {
  pkg: AdventureJsonV1;
  includedIds: ReadonlySet<string>;
  visitedLocationIds: ReadonlySet<string>;
  currentLocationId: string | undefined;
  entryLocationId: string | undefined;
  edges: readonly PlayScenarioMapEdge[];
  locationById: ReadonlyMap<string, AdventureLocation>;
}

function nodePlayState(
  isVisited: boolean,
  revealAllGmSpoilers: boolean,
): Pick<PlayScenarioMapNode, "playState"> {
  if (isVisited) return { playState: "visited" };
  return revealAllGmSpoilers ? {} : { playState: "frontier" };
}

function buildMapNode(
  loc: AdventureLocation,
  params: NodeProjectionContext,
  revealAllGmSpoilers: boolean,
  climaxLocationId?: string,
): PlayScenarioMapNode {
  const isVisited = params.visitedLocationIds.has(loc.id);
  const isEntry = loc.id === params.entryLocationId;
  const isCrucible = revealAllGmSpoilers && loc.id === climaxLocationId;
  const isGmOnly =
    revealAllGmSpoilers &&
    (loc.visibility === "gm-only" || isRecordFieldGmOnly(loc, "name"));
  return {
    id: loc.id,
    title: loc.name.trim(),
    act: 1,
    tier: isEntry ? "entry" : isCrucible ? "crucible" : "core",
    detailState: "detailed",
    isEntry,
    isCrucible,
    ...resolveNodeLockMeta(loc.id, isVisited, params.edges),
    connectsTo: buildConnectsTo(loc.id, params.edges, params.locationById),
    ...(loc.id === params.currentLocationId ? { isCurrent: true } : {}),
    ...nodePlayState(isVisited, revealAllGmSpoilers),
    ...(isGmOnly ? { isGmOnly: true } : {}),
  };
}

export function buildPlayerSafeNodes(
  params: NodeProjectionContext,
): PlayScenarioMapNode[] {
  return params.pkg.locations
    .filter((loc) => params.includedIds.has(loc.id))
    .map((loc) => buildMapNode(loc, params, false));
}

export function buildGmNodes(
  params: NodeProjectionContext,
  climaxLocationId: string | undefined,
): PlayScenarioMapNode[] {
  return params.pkg.locations.map((loc) =>
    buildMapNode(loc, params, true, climaxLocationId),
  );
}
