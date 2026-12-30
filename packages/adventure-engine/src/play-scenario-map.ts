import type { AdventureJsonV1 } from "./adventure-json";
import type {
  PlayScenarioMapProjection,
  PlayScenarioMapNode,
  PlayScenarioMapOptions,
  PlayScenarioMapSession,
  ParsedScenarioExtension,
  LocationLookups,
  RawEdgeCandidate,
} from "./play-scenario-map-types";
import { readScenarioExtension } from "./play-scenario-map-extension";
import {
  buildLocationLookups,
  resolveNameToId,
} from "./play-scenario-map-locations";
import { resolveVisitedAndCurrent } from "./play-scenario-map-progress";
import { collectRawEdges } from "./play-scenario-map-routes";
import {
  collectFoundClueTexts,
  resolveTravelPolicy,
  buildFinalEdge,
} from "./play-scenario-map-edges";
import {
  resolveEntryLocationId,
  collectFrontierLocationIds,
  buildPlayerSafeNodes,
  buildGmNodes,
} from "./play-scenario-map-nodes";

export type {
  PlayScenarioRouteStatus,
  PlayScenarioMapNode,
  PlayScenarioMapEdge,
  PlayScenarioMapProjection,
  PlayScenarioMapOptions,
  PlayScenarioMapSession,
} from "./play-scenario-map-types";

function projectEdges(
  pkg: AdventureJsonV1,
  session: PlayScenarioMapSession | null | undefined,
  ext: ParsedScenarioExtension,
  lookups: LocationLookups,
  candidates: readonly RawEdgeCandidate[],
  visitedLocationIds: ReadonlySet<string>,
  revealAllGmSpoilers: boolean,
) {
  const { allowCost, unit } = resolveTravelPolicy(ext, candidates);
  const normalizedClueTexts = revealAllGmSpoilers
    ? []
    : collectFoundClueTexts(pkg, session);
  const edges = candidates.map((edge, index) =>
    buildFinalEdge({
      index,
      edge,
      allowCost,
      defaultUnit: unit,
      revealAllGmSpoilers,
      normalizedClueTexts,
      visitedLocationIds,
      lookups,
    }),
  );
  const hasTravelTimes =
    allowCost && edges.some((edge) => edge.cost !== undefined);
  return { edges, hasTravelTimes, ...(hasTravelTimes && unit ? { unit } : {}) };
}

function selectMapCandidates(
  pkg: AdventureJsonV1,
  rawEdges: RawEdgeCandidate[],
  visitedLocationIds: ReadonlySet<string>,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
) {
  if (revealAllGmSpoilers) {
    return {
      includedIds: new Set(pkg.locations.map((loc) => loc.id)),
      candidates: rawEdges,
    };
  }
  const includedIds = new Set([
    ...visitedLocationIds,
    ...collectFrontierLocationIds(rawEdges, visitedLocationIds, lookups),
  ]);
  const candidates = rawEdges.filter(
    (edge) => includedIds.has(edge.from) && includedIds.has(edge.to),
  );
  return { includedIds, candidates };
}

function projectMap(
  pkg: AdventureJsonV1,
  session: PlayScenarioMapSession | null | undefined,
  ext: ParsedScenarioExtension,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): PlayScenarioMapProjection | null {
  const { visitedLocationIds, currentLocationId } = resolveVisitedAndCurrent(
    session,
    lookups,
    revealAllGmSpoilers,
  );
  if (!revealAllGmSpoilers && visitedLocationIds.size === 0) return null;
  const rawEdges = collectRawEdges(pkg, ext, lookups, revealAllGmSpoilers);
  const { includedIds, candidates } = selectMapCandidates(
    pkg,
    rawEdges,
    visitedLocationIds,
    lookups,
    revealAllGmSpoilers,
  );
  if (!revealAllGmSpoilers && includedIds.size < 2) return null;
  const edgeProjection = projectEdges(
    pkg,
    session,
    ext,
    lookups,
    candidates,
    visitedLocationIds,
    revealAllGmSpoilers,
  );
  const entryLocationId = resolveEntryLocationId(
    pkg,
    ext,
    lookups,
    includedIds,
    visitedLocationIds,
    currentLocationId,
    revealAllGmSpoilers,
  );
  const nodeContext = {
    pkg,
    includedIds,
    visitedLocationIds,
    currentLocationId,
    entryLocationId,
    edges: edgeProjection.edges,
    locationById: lookups.locationById,
  };
  const nodes = revealAllGmSpoilers
    ? buildGmNodes(
        nodeContext,
        resolveNameToId(ext.routeSummary?.climaxPlace, lookups.allNameMap),
      )
    : buildPlayerSafeNodes(nodeContext);
  return finishProjection(
    nodes,
    edgeProjection,
    revealAllGmSpoilers ? ext.shapeLabel : undefined,
  );
}

function finishProjection(
  nodes: PlayScenarioMapNode[],
  edgeProjection: ReturnType<typeof projectEdges>,
  shapeLabel: string | undefined,
): PlayScenarioMapProjection | null {
  if (nodes.length < 2) return null;
  const { hasTravelTimes, unit, edges } = edgeProjection;
  return {
    ...(shapeLabel ? { shapeLabel } : {}),
    hasTravelTimes,
    ...(unit ? { unit } : {}),
    nodes,
    edges,
  };
}

/**
 * Project a `.v1.json` adventure package and active play session into a
 * fog-of-war scenario map projection. Defaults to strict player-safe allowlist
 * filtering (`revealAllGmSpoilers !== true`).
 */
export function projectPlayScenarioMap(
  pkg: AdventureJsonV1 | null | undefined,
  session: PlayScenarioMapSession | null | undefined,
  options?: PlayScenarioMapOptions,
): PlayScenarioMapProjection | null {
  if (!pkg || !Array.isArray(pkg.locations) || pkg.locations.length < 2)
    return null;
  return projectMap(
    pkg,
    session,
    readScenarioExtension(pkg),
    buildLocationLookups(pkg),
    options?.revealAllGmSpoilers === true,
  );
}
