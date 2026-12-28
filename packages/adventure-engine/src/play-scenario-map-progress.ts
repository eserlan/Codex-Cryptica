import type {
  PlayScenarioMapSession,
  LocationLookups,
} from "./play-scenario-map-types";
import {
  normTitle,
  isLocationNameVisible,
  canSeeSceneLocation,
} from "./play-scenario-map-locations";
import { normalizePlaceName } from "./place-names";
import {
  type AdventureSession,
  type PackageProgressEvent,
  type PackageProgressRecord,
} from "./types";

const SEEN_SCENE_STATUSES = new Set(["active", "resolved", "altered"]);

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

export function resolveVisitedAndCurrent(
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
