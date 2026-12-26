import { isRecordFieldGmOnly, type AdventureJsonV1 } from "./adventure-json";
import { projectPlayerPackageProgress } from "./package-progress-view";
import { normalizePlaceName } from "./place-names";
import type {
  AdventureSession,
  PackageProgressEvent,
  PackageProgressRecord,
} from "./types";

const SCENARIO_EXTENSION_KEY = "com.codexcryptica.scenario";

export type PlayScenarioRouteStatus =
  | "open"
  | "locked"
  | "closed-shortcut"
  | "alternate-open";

export interface PlayScenarioMapNode {
  id: string;
  title: string;
  act: 1 | 2 | 3 | 4;
  tier: "entry" | "core" | "crucible";
  detailState: "detailed" | "horizon";
  isEntry: boolean;
  isCrucible: boolean;
  gatedBy?: string;
  connectsTo: string[];
  isCurrent?: boolean;
  playState?: "visited" | "frontier";
  isLocked?: boolean;
  isGmOnly?: boolean;
}

export interface PlayScenarioMapEdge {
  id: string;
  from: string;
  to: string;
  twoWay: boolean;
  status: PlayScenarioRouteStatus;
  cost?: number;
  unit?: string;
  costBadge?: string;
  costLabel?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCostLabel?: string;
}

export interface PlayScenarioMapProjection {
  shapeLabel?: string;
  hasTravelTimes: boolean;
  unit?: string;
  nodes: PlayScenarioMapNode[];
  edges: PlayScenarioMapEdge[];
}

export interface PlayScenarioMapOptions {
  revealAllGmSpoilers?: boolean;
}

export type PlayScenarioMapSession = Pick<
  AdventureSession,
  "packageProgress" | "currentPlaceId" | "places" | "visibleState"
>;

type AdventureLocation = AdventureJsonV1["locations"][number];
type AdventureScene = AdventureJsonV1["scenes"][number];

interface ParsedClockSpec {
  mode?: "time" | "events";
  local?: boolean;
  hasTravelTimes?: boolean;
  unit?: string;
}

interface ParsedRouteEntry {
  fromLocationId?: string;
  toLocationId?: string;
  from?: string;
  to?: string;
  twoWay: boolean;
  status: PlayScenarioRouteStatus;
  cost?: number;
  unit?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: number;
}

interface ParsedRouteSummary {
  hasTravelTimes?: boolean;
  unit?: string;
  entryPlace?: string;
  climaxPlace?: string;
  shapeLabel?: string;
  entries: ParsedRouteEntry[];
}

interface ParsedScenarioExtension {
  clockSpec?: ParsedClockSpec;
  routeSummary?: ParsedRouteSummary;
  shapeLabel?: string;
}

interface RawEdgeCandidate {
  from: string;
  to: string;
  twoWay: boolean;
  status: PlayScenarioRouteStatus;
  cost?: number;
  unit?: string;
  opensAt?: string;
  gatedBy?: string;
  pastLockCost?: number;
}

interface LocationLookups {
  locationById: Map<string, AdventureLocation>;
  sceneById: Map<string, AdventureScene>;
  allNameMap: Map<string, string>;
  visibleNameMap: Map<string, string>;
}

const SEEN_SCENE_STATUSES = new Set(["active", "resolved", "altered"]);
const VALID_ROUTE_STATUSES = new Set<PlayScenarioRouteStatus>([
  "open",
  "locked",
  "closed-shortcut",
  "alternate-open",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function positiveFinite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function normTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeMatchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function singularUnit(unit: string): string {
  return unit.replace(/(?<=(?:ch|sh|x|ss))es$|(?<!s)s$/, "");
}

function travelCostLabel(cost: number, unit: string): string {
  const singular = singularUnit(unit);
  const article = /^(?:[aeiou]|hour)/i.test(singular) ? "an" : "a";
  if (cost === 0.25) return `a quarter of ${article} ${singular}`;
  if (cost === 0.5) return `half ${article} ${singular}`;
  if (cost === 0.75) return `three quarters of ${article} ${singular}`;
  return `${cost} ${cost === 1 ? singular : unit}`;
}

function formatCostBadge(cost: number, unit: string): string {
  return `${cost} ${cost === 1 ? singularUnit(unit) : unit}`;
}

function parseClockSpec(raw: unknown): ParsedClockSpec | undefined {
  if (!isPlainObject(raw)) return undefined;
  const mode =
    raw.mode === "events" || raw.mode === "time" ? raw.mode : undefined;
  const local = typeof raw.local === "boolean" ? raw.local : undefined;
  const hasTravelTimes =
    typeof raw.hasTravelTimes === "boolean" ? raw.hasTravelTimes : undefined;
  return { mode, local, hasTravelTimes, unit: cleanText(raw.unit) };
}

function parseRouteEntry(raw: unknown): ParsedRouteEntry | null {
  if (!isPlainObject(raw)) return null;
  const status = VALID_ROUTE_STATUSES.has(raw.status as PlayScenarioRouteStatus)
    ? (raw.status as PlayScenarioRouteStatus)
    : "open";
  return {
    fromLocationId: cleanText(raw.fromLocationId),
    toLocationId: cleanText(raw.toLocationId),
    from: cleanText(raw.from),
    to: cleanText(raw.to),
    twoWay: raw.twoWay === true,
    status,
    cost: positiveFinite(raw.cost),
    unit: cleanText(raw.unit),
    opensAt: cleanText(raw.opensAt),
    gatedBy: cleanText(raw.gatedBy),
    pastLockCost: positiveFinite(raw.pastLockCost),
  };
}

function parseRouteSummary(raw: unknown): ParsedRouteSummary | undefined {
  if (!isPlainObject(raw)) return undefined;
  const entries = Array.isArray(raw.entries)
    ? raw.entries
        .map(parseRouteEntry)
        .filter((e): e is ParsedRouteEntry => e !== null)
    : [];
  return {
    hasTravelTimes:
      typeof raw.hasTravelTimes === "boolean" ? raw.hasTravelTimes : undefined,
    unit: cleanText(raw.unit),
    entryPlace: cleanText(raw.entryPlace),
    climaxPlace: cleanText(raw.climaxPlace),
    shapeLabel: cleanText(raw.shapeLabel),
    entries,
  };
}

function readScenarioExtension(pkg: AdventureJsonV1): ParsedScenarioExtension {
  const extensions = pkg.extensions;
  if (!isPlainObject(extensions)) return {};
  const rawExt = extensions[SCENARIO_EXTENSION_KEY];
  if (!isPlainObject(rawExt)) return {};
  const clockSpec = parseClockSpec(rawExt.clockSpec);
  const routeSummary = parseRouteSummary(rawExt.routeSummary);
  const shapeLabel = cleanText(rawExt.shapeLabel) ?? routeSummary?.shapeLabel;
  return { clockSpec, routeSummary, shapeLabel };
}

function isPlayerVisibleLocationName(loc: AdventureLocation): boolean {
  return (
    loc.visibility === "player-visible" && !isRecordFieldGmOnly(loc, "name")
  );
}

function registerNormalizedPlaceBucket(
  normalizedCounts: Map<string, string[]>,
  loc: AdventureLocation,
): void {
  const placeKey = normalizePlaceName(loc.name);
  if (!placeKey) return;
  const bucket = normalizedCounts.get(placeKey);
  if (bucket) bucket.push(loc.id);
  else normalizedCounts.set(placeKey, [loc.id]);
}

function buildNameLookup(
  locations: readonly AdventureLocation[],
  playerSafeOnly: boolean,
): Map<string, string> {
  const exact = new Map<string, string>();
  const normalizedCounts = new Map<string, string[]>();
  for (const loc of locations) {
    if (playerSafeOnly && !isPlayerVisibleLocationName(loc)) continue;
    const exactKey = normTitle(loc.name);
    if (exactKey && !exact.has(exactKey)) exact.set(exactKey, loc.id);
    registerNormalizedPlaceBucket(normalizedCounts, loc);
  }
  for (const [placeKey, ids] of normalizedCounts) {
    if (ids.length === 1 && !exact.has(placeKey)) exact.set(placeKey, ids[0]!);
  }
  return exact;
}

function buildLocationLookups(pkg: AdventureJsonV1): LocationLookups {
  return {
    locationById: new Map(pkg.locations.map((loc) => [loc.id, loc])),
    sceneById: new Map(pkg.scenes.map((scene) => [scene.id, scene])),
    allNameMap: buildNameLookup(pkg.locations, false),
    visibleNameMap: buildNameLookup(pkg.locations, true),
  };
}

function resolveNameToId(
  name: string | undefined,
  nameMap: ReadonlyMap<string, string>,
): string | undefined {
  if (!name) return undefined;
  return nameMap.get(normTitle(name)) ?? nameMap.get(normalizeMatchText(name));
}

function isLocationNameVisible(
  loc: AdventureLocation,
  revealAllGmSpoilers: boolean,
): boolean {
  return revealAllGmSpoilers || loc.fieldVisibility?.name !== "gm-only";
}

function isLocationEligibleFrontier(
  loc: AdventureLocation,
  revealAllGmSpoilers: boolean,
): boolean {
  return revealAllGmSpoilers || isPlayerVisibleLocationName(loc);
}

function canSeeSceneLocation(
  scene: AdventureScene | undefined,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): string | undefined {
  if (!scene?.locationId) return undefined;
  const loc = lookups.locationById.get(scene.locationId);
  if (!loc) return undefined;
  if (revealAllGmSpoilers) return loc.id;
  if (
    scene.visibility !== "player-visible" ||
    isRecordFieldGmOnly(scene, "locationId")
  ) {
    return undefined;
  }
  return isLocationNameVisible(loc, false) ? loc.id : undefined;
}

function collectConfirmedEventSceneIds(
  events: readonly PackageProgressEvent[],
  add: (id: string | undefined) => void,
): void {
  const superseded = new Set(
    events.flatMap((event) => (event.supersedes ? [event.supersedes] : [])),
  );
  for (const event of events) {
    if (
      event.certainty === "confirmed" &&
      !superseded.has(event.id) &&
      event.kind === "scene" &&
      SEEN_SCENE_STATUSES.has(event.to)
    ) {
      add(event.recordId);
    }
  }
}

function collectRecordSceneIds(
  records: readonly PackageProgressRecord[],
  add: (id: string | undefined) => void,
): void {
  for (const record of records) {
    if (record.kind === "scene" && SEEN_SCENE_STATUSES.has(record.status)) {
      add(record.id);
    }
  }
}

function collectConfirmedVisitedSceneIds(
  session: PlayScenarioMapSession | null | undefined,
): string[] {
  const progress = session?.packageProgress;
  if (!progress) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (id: string | undefined) => {
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };
  if (Array.isArray(progress.events)) {
    collectConfirmedEventSceneIds(progress.events, add);
  } else if (Array.isArray(progress.records)) {
    collectRecordSceneIds(progress.records, add);
  }
  add(progress.sceneId);
  return ids;
}

function resolvePlaceLocationId(
  place: { sourceRecordId?: string; name: string },
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): string | undefined {
  if (place.sourceRecordId) {
    const loc = lookups.locationById.get(place.sourceRecordId);
    if (!loc) return undefined;
    return isLocationNameVisible(loc, revealAllGmSpoilers) ? loc.id : undefined;
  }
  const nameMap = revealAllGmSpoilers
    ? lookups.allNameMap
    : lookups.visibleNameMap;
  return (
    nameMap.get(normTitle(place.name)) ??
    nameMap.get(normalizePlaceName(place.name))
  );
}

function resolveVisibleStateLocationId(
  location: NonNullable<AdventureSession["visibleState"]>["location"],
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): string | undefined {
  if (!location) return undefined;
  return resolvePlaceLocationId(
    { sourceRecordId: location.sourceRecordId, name: location.text },
    lookups,
    revealAllGmSpoilers,
  );
}

function collectVisitedLocationIds(
  session: PlayScenarioMapSession | null | undefined,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): { visitedLocationIds: Set<string>; visibleLocId: string | undefined } {
  const visitedLocationIds = new Set<string>();
  for (const sceneId of collectConfirmedVisitedSceneIds(session)) {
    const locId = canSeeSceneLocation(
      lookups.sceneById.get(sceneId),
      lookups,
      revealAllGmSpoilers,
    );
    if (locId) visitedLocationIds.add(locId);
  }
  for (const place of session?.places ?? []) {
    const locId = resolvePlaceLocationId(place, lookups, revealAllGmSpoilers);
    if (locId) visitedLocationIds.add(locId);
  }
  const visibleLocId = resolveVisibleStateLocationId(
    session?.visibleState?.location,
    lookups,
    revealAllGmSpoilers,
  );
  if (visibleLocId) visitedLocationIds.add(visibleLocId);
  return { visitedLocationIds, visibleLocId };
}

function resolvePlaceCurrentId(
  session: PlayScenarioMapSession | null | undefined,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): string | undefined {
  const placeId = session?.currentPlaceId;
  if (!placeId) return undefined;
  const currentPlace = session?.places?.find((p) => p.id === placeId);
  return currentPlace
    ? resolvePlaceLocationId(currentPlace, lookups, revealAllGmSpoilers)
    : undefined;
}

function resolveCurrentLocationId(
  session: PlayScenarioMapSession | null | undefined,
  lookups: LocationLookups,
  visitedLocationIds: ReadonlySet<string>,
  visibleLocId: string | undefined,
  revealAllGmSpoilers: boolean,
): string | undefined {
  const sceneId = session?.packageProgress?.sceneId;
  const sceneCurrentId = sceneId
    ? canSeeSceneLocation(
        lookups.sceneById.get(sceneId),
        lookups,
        revealAllGmSpoilers,
      )
    : undefined;
  if (sceneCurrentId) return sceneCurrentId;

  return (
    resolvePlaceCurrentId(session, lookups, revealAllGmSpoilers) ??
    visibleLocId ??
    [...visitedLocationIds].at(-1)
  );
}

function resolveVisitedAndCurrent(
  session: PlayScenarioMapSession | null | undefined,
  lookups: LocationLookups,
  revealAllGmSpoilers: boolean,
): {
  visitedLocationIds: Set<string>;
  currentLocationId: string | undefined;
} {
  const { visitedLocationIds, visibleLocId } = collectVisitedLocationIds(
    session,
    lookups,
    revealAllGmSpoilers,
  );
  const currentLocationId = resolveCurrentLocationId(
    session,
    lookups,
    visitedLocationIds,
    visibleLocId,
    revealAllGmSpoilers,
  );
  return { visitedLocationIds, currentLocationId };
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

function parseTravelConditions(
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

function collectRawEdges(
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

function isClueGateMatch(
  gatedBy: string | undefined,
  normalizedClueTexts: readonly string[],
): string | undefined {
  if (!gatedBy) return undefined;
  const normGate = normalizeMatchText(gatedBy);
  if (normGate.length < 4) return undefined;
  const matched = normalizedClueTexts.some(
    (text) => text === normGate || text.includes(normGate),
  );
  return matched ? gatedBy : undefined;
}

function collectFoundClueTexts(
  pkg: AdventureJsonV1,
  session: PlayScenarioMapSession | null | undefined,
): string[] {
  const found = projectPlayerPackageProgress(
    pkg,
    session?.packageProgress,
  ).foundClues;
  const clueById = new Map(pkg.clues.map((c) => [c.id, c]));
  const texts: string[] = [];
  for (const entry of found) {
    const raw = clueById.get(entry.id);
    if (raw && !isRecordFieldGmOnly(raw, "leadTargetId")) {
      // `#6439` leadTargetId on found clues confirms lock relevance when matched
      // without ever inventing or leaking an unmatched key/item name.
      void raw.leadTargetId;
    }
    const norm = normalizeMatchText(entry.text);
    if (norm) texts.push(norm);
  }
  return texts;
}

function isClockUntimed(clock: ParsedClockSpec | undefined): boolean {
  if (!clock) return false;
  return (
    clock.mode === "events" ||
    clock.local === true ||
    clock.hasTravelTimes === false
  );
}

function hasAllowedTravelTimes(
  ext: ParsedScenarioExtension,
  candidates: readonly RawEdgeCandidate[],
): boolean {
  if (isClockUntimed(ext.clockSpec)) return false;
  if (ext.routeSummary) return ext.routeSummary.hasTravelTimes === true;
  return candidates.some((e) => e.cost !== undefined && e.unit !== undefined);
}

function resolveTravelPolicy(
  ext: ParsedScenarioExtension,
  candidates: readonly RawEdgeCandidate[],
): { allowCost: boolean; unit?: string } {
  if (!hasAllowedTravelTimes(ext, candidates)) return { allowCost: false };
  const unit =
    ext.clockSpec?.unit ??
    ext.routeSummary?.unit ??
    candidates.find((e) => e.unit)?.unit;
  return { allowCost: true, unit };
}

function buildEdgeCostMeta(
  edge: RawEdgeCandidate,
  allowCost: boolean,
  defaultUnit: string | undefined,
): Pick<PlayScenarioMapEdge, "cost" | "unit" | "costBadge" | "costLabel"> {
  if (!allowCost) return {};
  const cost = positiveFinite(edge.cost);
  const unit = cost !== undefined ? (edge.unit ?? defaultUnit) : undefined;
  if (cost === undefined || !unit) return {};
  return {
    cost,
    unit,
    costBadge: formatCostBadge(cost, unit),
    costLabel: travelCostLabel(cost, unit),
  };
}

function resolveEdgeGate(
  edge: RawEdgeCandidate,
  revealAllGmSpoilers: boolean,
  normalizedClueTexts: readonly string[],
): string | undefined {
  if (edge.status !== "locked") return undefined;
  return revealAllGmSpoilers
    ? edge.gatedBy
    : isClueGateMatch(edge.gatedBy, normalizedClueTexts);
}

function resolveEdgeOpensAt(
  edge: RawEdgeCandidate,
  revealAllGmSpoilers: boolean,
  visitedLocationIds: ReadonlySet<string>,
  lookups: LocationLookups,
): string | undefined {
  if (edge.status !== "closed-shortcut" || !edge.opensAt) return undefined;
  if (revealAllGmSpoilers) return edge.opensAt;
  const opensAtId = resolveNameToId(edge.opensAt, lookups.visibleNameMap);
  return opensAtId && visitedLocationIds.has(opensAtId)
    ? edge.opensAt
    : undefined;
}

function resolvePastLockCostLabel(
  edge: RawEdgeCandidate,
  revealAllGmSpoilers: boolean,
  allowCost: boolean,
  unit: string | undefined,
): string | undefined {
  if (!revealAllGmSpoilers || !allowCost || !unit) return undefined;
  return edge.pastLockCost !== undefined
    ? travelCostLabel(edge.pastLockCost, unit)
    : undefined;
}

function buildFinalEdge(params: {
  index: number;
  edge: RawEdgeCandidate;
  allowCost: boolean;
  defaultUnit?: string;
  revealAllGmSpoilers: boolean;
  normalizedClueTexts: readonly string[];
  visitedLocationIds: ReadonlySet<string>;
  lookups: LocationLookups;
}): PlayScenarioMapEdge {
  const {
    index,
    edge,
    allowCost,
    defaultUnit,
    revealAllGmSpoilers,
    normalizedClueTexts,
    visitedLocationIds,
    lookups,
  } = params;
  const costFields = buildEdgeCostMeta(edge, allowCost, defaultUnit);
  const gatedBy = resolveEdgeGate(
    edge,
    revealAllGmSpoilers,
    normalizedClueTexts,
  );
  const opensAt = resolveEdgeOpensAt(
    edge,
    revealAllGmSpoilers,
    visitedLocationIds,
    lookups,
  );
  const pastLockCostLabel = resolvePastLockCostLabel(
    edge,
    revealAllGmSpoilers,
    allowCost,
    costFields.unit ?? edge.unit ?? defaultUnit,
  );

  return {
    id: `edge-${index}`,
    from: edge.from,
    to: edge.to,
    twoWay: edge.twoWay,
    status: edge.status,
    ...costFields,
    ...(opensAt ? { opensAt } : {}),
    ...(gatedBy ? { gatedBy } : {}),
    ...(pastLockCostLabel ? { pastLockCostLabel } : {}),
  };
}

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

function resolveEntryLocationId(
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

function collectFrontierLocationIds(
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

function buildPlayerSafeNodes(params: {
  pkg: AdventureJsonV1;
  includedIds: ReadonlySet<string>;
  visitedLocationIds: ReadonlySet<string>;
  currentLocationId: string | undefined;
  entryLocationId: string | undefined;
  edges: readonly PlayScenarioMapEdge[];
  locationById: ReadonlyMap<string, AdventureLocation>;
}): PlayScenarioMapNode[] {
  const nodes: PlayScenarioMapNode[] = [];
  for (const loc of params.pkg.locations) {
    if (!params.includedIds.has(loc.id)) continue;
    const isVisited = params.visitedLocationIds.has(loc.id);
    const isEntry = loc.id === params.entryLocationId;
    nodes.push({
      id: loc.id,
      title: loc.name.trim(),
      act: 1,
      tier: isEntry ? "entry" : "core",
      detailState: "detailed",
      isEntry,
      isCrucible: false,
      ...resolveNodeLockMeta(loc.id, isVisited, params.edges),
      connectsTo: buildConnectsTo(loc.id, params.edges, params.locationById),
      ...(loc.id === params.currentLocationId ? { isCurrent: true } : {}),
      playState: isVisited ? "visited" : "frontier",
    });
  }
  return nodes;
}

function projectPlayerSafeMap(
  pkg: AdventureJsonV1,
  session: PlayScenarioMapSession | null | undefined,
  ext: ParsedScenarioExtension,
  lookups: LocationLookups,
): PlayScenarioMapProjection | null {
  const { visitedLocationIds, currentLocationId } = resolveVisitedAndCurrent(
    session,
    lookups,
    false,
  );
  if (visitedLocationIds.size === 0) return null;

  const rawEdges = collectRawEdges(pkg, ext, lookups, false);
  const frontierLocationIds = collectFrontierLocationIds(
    rawEdges,
    visitedLocationIds,
    lookups,
  );
  const includedIds = new Set([...visitedLocationIds, ...frontierLocationIds]);
  if (includedIds.size < 2) return null;

  const filteredCandidates = rawEdges.filter(
    (e) => includedIds.has(e.from) && includedIds.has(e.to),
  );
  const { allowCost, unit } = resolveTravelPolicy(ext, filteredCandidates);
  const normalizedClueTexts = collectFoundClueTexts(pkg, session);
  const edges = filteredCandidates.map((edge, index) =>
    buildFinalEdge({
      index,
      edge,
      allowCost,
      defaultUnit: unit,
      revealAllGmSpoilers: false,
      normalizedClueTexts,
      visitedLocationIds,
      lookups,
    }),
  );

  const entryLocationId = resolveEntryLocationId(
    pkg,
    ext,
    lookups,
    includedIds,
    visitedLocationIds,
    currentLocationId,
    false,
  );
  const nodes = buildPlayerSafeNodes({
    pkg,
    includedIds,
    visitedLocationIds,
    currentLocationId,
    entryLocationId,
    edges,
    locationById: lookups.locationById,
  });
  if (nodes.length < 2) return null;

  const hasTravelTimes =
    allowCost && edges.some((edge) => edge.cost !== undefined);
  return {
    hasTravelTimes,
    ...(hasTravelTimes && unit ? { unit } : {}),
    nodes,
    edges,
  };
}

function projectGmFullMap(
  pkg: AdventureJsonV1,
  session: PlayScenarioMapSession | null | undefined,
  ext: ParsedScenarioExtension,
  lookups: LocationLookups,
): PlayScenarioMapProjection | null {
  if (pkg.locations.length < 2) return null;
  const { visitedLocationIds, currentLocationId } = resolveVisitedAndCurrent(
    session,
    lookups,
    true,
  );
  const rawEdges = collectRawEdges(pkg, ext, lookups, true);
  const { allowCost, unit } = resolveTravelPolicy(ext, rawEdges);
  const edges = rawEdges.map((edge, index) =>
    buildFinalEdge({
      index,
      edge,
      allowCost,
      defaultUnit: unit,
      revealAllGmSpoilers: true,
      normalizedClueTexts: [],
      visitedLocationIds,
      lookups,
    }),
  );

  const includedIds = new Set(pkg.locations.map((loc) => loc.id));
  const entryLocationId = resolveEntryLocationId(
    pkg,
    ext,
    lookups,
    includedIds,
    visitedLocationIds,
    currentLocationId,
    true,
  );
  const climaxLocationId = resolveNameToId(
    ext.routeSummary?.climaxPlace,
    lookups.allNameMap,
  );

  const nodes: PlayScenarioMapNode[] = pkg.locations.map((loc) => {
    const isVisited = visitedLocationIds.has(loc.id);
    const isEntry = loc.id === entryLocationId;
    const isCrucible = loc.id === climaxLocationId;
    const isGmOnly =
      loc.visibility === "gm-only" || isRecordFieldGmOnly(loc, "name");
    return {
      id: loc.id,
      title: loc.name.trim(),
      act: 1,
      tier: isEntry ? "entry" : isCrucible ? "crucible" : "core",
      detailState: "detailed",
      isEntry,
      isCrucible,
      ...resolveNodeLockMeta(loc.id, isVisited, edges),
      connectsTo: buildConnectsTo(loc.id, edges, lookups.locationById),
      ...(loc.id === currentLocationId ? { isCurrent: true } : {}),
      ...(isVisited ? { playState: "visited" as const } : {}),
      ...(isGmOnly ? { isGmOnly: true } : {}),
    };
  });

  const hasTravelTimes =
    allowCost && edges.some((edge) => edge.cost !== undefined);
  return {
    ...(ext.shapeLabel ? { shapeLabel: ext.shapeLabel } : {}),
    hasTravelTimes,
    ...(hasTravelTimes && unit ? { unit } : {}),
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
  if (!pkg || !Array.isArray(pkg.locations) || pkg.locations.length < 2) {
    return null;
  }
  const ext = readScenarioExtension(pkg);
  const lookups = buildLocationLookups(pkg);
  if (options?.revealAllGmSpoilers === true) {
    return projectGmFullMap(pkg, session, ext, lookups);
  }
  return projectPlayerSafeMap(pkg, session, ext, lookups);
}
