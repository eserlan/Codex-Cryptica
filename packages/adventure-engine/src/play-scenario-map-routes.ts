import type {
  PlayScenarioRouteStatus,
  AdventureLocation,
  ParsedRouteEntry,
  ParsedScenarioExtension,
  RawEdgeCandidate,
  LocationLookups,
} from "./play-scenario-map-types";
import { cleanText, positiveFinite } from "./play-scenario-map-extension";
import { resolveNameToId } from "./play-scenario-map-locations";
import { isRecordFieldGmOnly, type AdventureJsonV1 } from "./adventure-json";

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

interface ParsedTravelConditions {
  status: PlayScenarioRouteStatus;
  gatedBy?: string;
  opensAt?: string;
  cost?: number;
  unit?: string;
}

const TRAVEL_CONDITION_HANDLERS: ReadonlyArray<
  readonly [
    RegExp,
    (acc: ParsedTravelConditions, match: RegExpExecArray) => void,
  ]
> = [
  [
    /^gated\s+by:\s*(.+)$/i,
    (acc, match) => {
      acc.status = "locked";
      acc.gatedBy = match[1]!.trim() || acc.gatedBy;
    },
  ],
  [
    /^locked\s+route:\s*needs\s+(.+)$/i,
    (acc, match) => {
      acc.status = "locked";
      acc.gatedBy = match[1]!.trim() || acc.gatedBy;
    },
  ],
  [
    /^locked\s+route$/i,
    (acc) => {
      acc.status = "locked";
    },
  ],
  [
    /^closed\s+shortcut\s+until\s+(.+)$/i,
    (acc, match) => {
      acc.status = "closed-shortcut";
      acc.opensAt = match[1]!.trim() || acc.opensAt;
    },
  ],
  [
    /^closed\s+shortcut$/i,
    (acc) => {
      acc.status = "closed-shortcut";
    },
  ],
  [
    /^travel:\s*(\d+(?:\.\d+)?)\s+(.+)$/i,
    (acc, match) => {
      const parsedCost = positiveFinite(Number(match[1]));
      const parsedUnit = cleanText(match[2]);
      if (parsedCost !== undefined && parsedUnit) {
        acc.cost = parsedCost;
        acc.unit = parsedUnit;
      }
    },
  ],
];

function applyTravelCondition(acc: ParsedTravelConditions, cond: string): void {
  for (const [pattern, handler] of TRAVEL_CONDITION_HANDLERS) {
    const match = pattern.exec(cond);
    if (match) {
      handler(acc, match);
      return;
    }
  }
}

export function parseTravelConditions(
  conditions: readonly string[] | undefined,
): ParsedTravelConditions {
  const acc: ParsedTravelConditions = { status: "open" };
  for (const raw of conditions ?? []) {
    const cond = raw.trim();
    if (cond) applyTravelCondition(acc, cond);
  }
  return acc;
}

function areConnectionsHidden(
  loc: AdventureLocation,
  revealAllGmSpoilers: boolean,
): boolean {
  return !revealAllGmSpoilers && isRecordFieldGmOnly(loc, "connections");
}

function resolveRouteEndpoint(
  explicitId: string | undefined,
  fallbackName: string | undefined,
  lookups: LocationLookups,
): string | undefined {
  if (explicitId && lookups.locationById.has(explicitId)) return explicitId;
  return resolveNameToId(fallbackName, lookups.allNameMap);
}

function orientEndpoints(
  rawFromId: string,
  rawToId: string,
  twoWay: boolean,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): { from: string; to: string; twoWay: boolean } | null {
  const fromHidden = areConnectionsHidden(
    lookups.locationById.get(rawFromId)!,
    revealAllGmSpoilers,
  );
  const toHidden = areConnectionsHidden(
    lookups.locationById.get(rawToId)!,
    revealAllGmSpoilers,
  );
  if (fromHidden) {
    return twoWay && !toHidden
      ? { from: rawToId, to: rawFromId, twoWay: false }
      : null;
  }
  return { from: rawFromId, to: rawToId, twoWay: twoWay && !toHidden };
}

function orientRouteEntry(
  entry: ParsedRouteEntry,
  summaryUnit: string | undefined,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): RawEdgeCandidate | null {
  const rawFromId = resolveRouteEndpoint(
    entry.fromLocationId,
    entry.from,
    lookups,
  );
  const rawToId = resolveRouteEndpoint(entry.toLocationId, entry.to, lookups);
  if (!rawFromId || !rawToId || rawFromId === rawToId) return null;

  const oriented = orientEndpoints(
    rawFromId,
    rawToId,
    entry.twoWay,
    lookups,
    revealAllGmSpoilers,
  );
  if (!oriented) return null;

  return {
    ...oriented,
    status: entry.status,
    cost: entry.cost,
    unit: entry.unit ?? summaryUnit,
    opensAt: entry.opensAt,
    gatedBy: entry.gatedBy,
    pastLockCost: entry.pastLockCost,
  };
}

function collectRouteSummaryEdges(
  entries: readonly ParsedRouteEntry[],
  summaryUnit: string | undefined,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
  edgeByPair: Map<string, RawEdgeCandidate>,
): void {
  for (const entry of entries) {
    const oriented = orientRouteEntry(
      entry,
      summaryUnit,
      lookups,
      revealAllGmSpoilers,
    );
    if (!oriented) continue;
    const pk = pairKey(oriented.from, oriented.to);
    if (!edgeByPair.has(pk)) edgeByPair.set(pk, oriented);
  }
}

function mergeFallbackEdge(
  existing: RawEdgeCandidate,
  incoming: RawEdgeCandidate,
): RawEdgeCandidate {
  const status = existing.status !== "open" ? existing.status : incoming.status;
  return {
    ...existing,
    twoWay: true,
    status,
    gatedBy: existing.gatedBy ?? incoming.gatedBy,
    opensAt: existing.opensAt ?? incoming.opensAt,
    cost: existing.cost ?? incoming.cost,
    unit: existing.unit ?? incoming.unit,
  };
}

function collectNodeConnectionEdges(
  loc: AdventureLocation,
  lookups: LocationLookups,
  routeSummaryPairs: ReadonlySet<string>,
  edgeByPair: Map<string, RawEdgeCandidate>,
): void {
  for (const conn of loc.connections ?? []) {
    if (
      conn.targetLocationId === loc.id ||
      !lookups.locationById.has(conn.targetLocationId)
    ) {
      continue;
    }
    const pk = pairKey(loc.id, conn.targetLocationId);
    if (routeSummaryPairs.has(pk)) continue;
    const candidate: RawEdgeCandidate = {
      from: loc.id,
      to: conn.targetLocationId,
      twoWay: false,
      ...parseTravelConditions(conn.travelConditions),
    };
    const existing = edgeByPair.get(pk);
    if (!existing) {
      edgeByPair.set(pk, candidate);
    } else if (
      existing.from === conn.targetLocationId &&
      existing.to === loc.id
    ) {
      edgeByPair.set(pk, mergeFallbackEdge(existing, candidate));
    }
  }
}

function collectFallbackConnectionEdges(
  pkg: AdventureJsonV1,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
  routeSummaryPairs: ReadonlySet<string>,
  edgeByPair: Map<string, RawEdgeCandidate>,
): void {
  for (const loc of pkg.locations) {
    if (
      !revealAllGmSpoilers &&
      (loc.visibility !== "player-visible" ||
        isRecordFieldGmOnly(loc, "connections"))
    ) {
      continue;
    }
    collectNodeConnectionEdges(loc, lookups, routeSummaryPairs, edgeByPair);
  }
}

export function collectRawEdges(
  pkg: AdventureJsonV1,
  ext: ParsedScenarioExtension,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): RawEdgeCandidate[] {
  const edgeByPair = new Map<string, RawEdgeCandidate>();
  if (ext.routeSummary?.entries.length) {
    collectRouteSummaryEdges(
      ext.routeSummary.entries,
      ext.clockSpec?.unit ?? ext.routeSummary.unit,
      lookups,
      revealAllGmSpoilers,
      edgeByPair,
    );
  }
  const routeSummaryPairs = new Set(edgeByPair.keys());
  collectFallbackConnectionEdges(
    pkg,
    lookups,
    revealAllGmSpoilers,
    routeSummaryPairs,
    edgeByPair,
  );
  return [...edgeByPair.values()];
}
