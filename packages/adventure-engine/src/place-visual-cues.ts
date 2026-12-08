import {
  isTransientArtworkCue,
  isSceneCue,
  MAX_VISUAL_CUES,
  normalizeArtworkCue,
} from "@codex/adventure-artwork-engine/cues";
import type {
  Place,
  StateFact,
  VisibleAdventureState,
  VisibleStatePatch,
} from "./types";

export function durablePlaceCues(cues: readonly string[] = []): string[] {
  return cues.filter(
    (cue) =>
      !isTransientArtworkCue(cue) &&
      !isSceneCue(normalizeArtworkCue(cue) ?? ""),
  );
}

const cueKey = (cue: string) =>
  normalizeArtworkCue(cue) ?? cue.trim().toLowerCase();

/** Preserve legacy values and enrich rather than overwrite a known place. */
export function enrichPlaceCues(
  place: Place,
  incoming: readonly string[],
): Place {
  const durable = durablePlaceCues(incoming);
  const existing = place.cues ?? [];
  const stableKeys = new Set(durablePlaceCues(existing).map(cueKey));
  // A wholly different description could refer to another place. Require an
  // overlapping anchor to refine a previously described location.
  if (stableKeys.size && !durable.some((cue) => stableKeys.has(cueKey(cue))))
    return place;
  const keys = new Set(existing.map(cueKey));
  const cues = [...existing];
  for (const cue of durable) {
    const key = cueKey(cue);
    if (cues.length >= MAX_VISUAL_CUES) break;
    if (keys.has(key)) continue;
    if (
      (key === "interior" && keys.has("exterior")) ||
      (key === "exterior" && keys.has("interior"))
    )
      continue;
    keys.add(key);
    cues.push(cue);
  }
  return cues.length === existing.length ? place : { ...place, cues };
}

/** Old clients can still send mixed place cues; persist their transient facets
 * on the active visible context, not on the enduring place registry. */
export function applyLegacyContextCues(
  state: VisibleAdventureState,
  patch: VisibleStatePatch,
  placeId: string | undefined,
  incoming: readonly string[],
): void {
  if (
    !placeId ||
    patch.situation?.cues !== undefined ||
    patch.location?.cues !== undefined
  )
    return;
  const cues = [...new Set(incoming.filter(isTransientArtworkCue))].slice(
    0,
    MAX_VISUAL_CUES,
  );
  if (!cues.length) return;
  const key =
    state.situation &&
    (!state.situation.placeId || state.situation.placeId === placeId)
      ? "situation"
      : "location";
  const fact = state[key];
  if (!fact || (fact.placeId && fact.placeId !== placeId)) return;
  state[key] = { ...fact, placeId, cues };
  patch[key] = state[key];
}

/** Omitted cue fields do not erase established visible context on a prose refresh. */
export function retainPlaceContextCues(
  state: VisibleAdventureState,
  previous: VisibleAdventureState,
  patch: VisibleStatePatch,
  placeId: string | undefined,
): void {
  for (const key of ["location", "situation"] as const) {
    const before = previous[key];
    const after = patch[key];
    if (!after || after.cues !== undefined || before?.cues === undefined)
      continue;
    if (before.placeId && before.placeId !== placeId) continue;
    state[key] = {
      ...after,
      cues: before.cues.filter(
        (cue) => !isSceneCue(normalizeArtworkCue(cue) ?? ""),
      ),
    };
    patch[key] = state[key];
  }
}

function sameCharacterIdentity(before: StateFact, after: StateFact): boolean {
  if (after.sourceRecordId && before.sourceRecordId !== after.sourceRecordId)
    return false;
  return (
    !after.personId || !before.personId || after.personId === before.personId
  );
}

function retainCharacterCategory(
  before: StateFact,
  fact: StateFact,
): StateFact {
  return fact.visualSubject === undefined && before.visualSubject
    ? { ...fact, visualSubject: before.visualSubject }
    : fact;
}

function retainCharacterCues(before: StateFact, fact: StateFact): StateFact {
  if (before.cues === undefined || fact.cues !== undefined) return fact;
  if (
    before.visualSubject &&
    fact.visualSubject &&
    before.visualSubject !== fact.visualSubject
  )
    return fact;
  return { ...fact, cues: [...before.cues] };
}

/** Preserve omitted visual details on updates of the same visible subject.
 * Explicit [] clears cues; a changed category never inherits old category cues. */
export function retainNpcVisualCues(
  previous: readonly StateFact[],
  updates: readonly StateFact[],
): StateFact[] {
  return updates.map((fact) => {
    const before = previous.find((entry) => entry.id === fact.id);
    if (!before || !sameCharacterIdentity(before, fact)) return fact;
    return retainCharacterCues(before, retainCharacterCategory(before, fact));
  });
}
