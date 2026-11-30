import {
  isTransientArtworkCue,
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
  return cues.filter((cue) => !isTransientArtworkCue(cue));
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
    state[key] = { ...after, cues: [...before.cues] };
    patch[key] = state[key];
  }
}

/** NPC facts are updated by their stable fact IDs. An omitted optional cue
 * field means the model did not specify a change, not that their appearance
 * became unknown. Explicit [] still clears it. */
export function retainNpcVisualCues(
  previous: readonly StateFact[],
  updates: readonly StateFact[],
): StateFact[] {
  return updates.map((fact) => {
    if (fact.cues !== undefined) return fact;
    const before = previous.find((entry) => entry.id === fact.id);
    if (
      before?.cues === undefined ||
      (fact.sourceRecordId && before.sourceRecordId !== fact.sourceRecordId)
    )
      return fact;
    return { ...fact, cues: [...before.cues] };
  });
}
