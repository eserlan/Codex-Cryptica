import type {
  AdventureLocation,
  AdventureScene,
  LocationLookups,
} from "./play-scenario-map-types";
import { isRecordFieldGmOnly, type AdventureJsonV1 } from "./adventure-json";
import { normalizePlaceName } from "./place-names";

export function normTitle(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeMatchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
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

export function buildLocationLookups(pkg: AdventureJsonV1): LocationLookups {
  return {
    locationById: new Map(pkg.locations.map((loc) => [loc.id, loc])),
    sceneById: new Map(pkg.scenes.map((scene) => [scene.id, scene])),
    allNameMap: buildNameLookup(pkg.locations, false),
    visibleNameMap: buildNameLookup(pkg.locations, true),
  };
}

export function resolveNameToId(
  name: string | undefined,
  nameMap: ReadonlyMap<string, string>,
): string | undefined {
  if (!name) return undefined;
  return nameMap.get(normTitle(name)) ?? nameMap.get(normalizeMatchText(name));
}

export function isLocationNameVisible(
  loc: AdventureLocation,
  revealAllGmSpoilers: boolean,
): boolean {
  return revealAllGmSpoilers || loc.fieldVisibility?.name !== "gm-only";
}

export function isLocationEligibleFrontier(
  loc: AdventureLocation,
  revealAllGmSpoilers: boolean,
): boolean {
  return revealAllGmSpoilers || isPlayerVisibleLocationName(loc);
}

export function canSeeSceneLocation(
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
