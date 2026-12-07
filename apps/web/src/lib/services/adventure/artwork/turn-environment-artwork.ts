import type {
  AdventureSession,
  CommittedAdventureTurn,
  StateFact,
} from "@codex/adventure-engine";
import {
  isSceneCue,
  isTransientArtworkCue,
  normalizeArtworkCue,
  type ArtworkAsset,
  type VisibleEnvironment,
} from "@codex/adventure-artwork-engine";
import { resolveEnvironmentArtwork } from "./environment-artwork";
import type {
  ArtworkPlaceEntity,
  ArtworkPlaceSession,
  PlaceSelectionResult,
} from "./current-place-selection";

export interface TurnLandscapeReveal {
  name: string;
  selection: PlaceSelectionResult;
}

type ReplayContext = {
  session: AdventureSession & ArtworkPlaceSession;
  activeVaultId: string;
  entities: Readonly<Record<string, ArtworkPlaceEntity>>;
  enabled: boolean;
  catalogue: readonly ArtworkAsset[];
  theme?: string;
};

function placeLabel(fact: Pick<StateFact, "text">): string {
  return fact.text.split(/[,(—–]|\s+-\s+/)[0]?.trim() || fact.text.trim();
}

function findPlace(
  session: ArtworkPlaceSession,
  fact: StateFact,
): string | undefined {
  if (fact.placeId)
    return session.places?.find(
      (p) => p.id === fact.placeId || p.sourceRecordId === fact.placeId,
    )?.id;
  const name = placeLabel(fact).toLowerCase();
  return session.places?.find((p) =>
    [p.name, ...(p.aliases ?? [])].some(
      (label) => label.trim().toLowerCase() === name,
    ),
  )?.id;
}

function durablePlaces(
  session: ArtworkPlaceSession,
): ArtworkPlaceSession["places"] {
  return session.places?.map((place) => ({
    ...place,
    cues: place.cues?.filter(
      (cue) =>
        !isTransientArtworkCue(cue) &&
        !isSceneCue(normalizeArtworkCue(cue) ?? ""),
    ),
  }));
}

function initialLocation(
  session: AdventureSession,
  turns: readonly CommittedAdventureTurn[],
): StateFact | undefined {
  const location = session.visibleState.location;
  // A final state created by a later committed patch is not initial context.
  if (
    location &&
    !turns.some((turn) => turn.visiblePatch?.location?.id === location.id)
  )
    return { ...location, cues: [] };
  const entry = session.worldEntry?.location;
  if (!entry) return undefined;
  return {
    id: "world-entry-location",
    text: entry.name,
    source: entry.kind === "canonical" ? "canonical" : "provisional",
    ...(entry.kind === "canonical" ? { sourceRecordId: entry.recordId } : {}),
    ...(entry.kind === "canonical" ? { placeId: entry.recordId } : {}),
    cues: [],
  };
}

function landscapeKey(selection: PlaceSelectionResult): string {
  return selection.kind === "catalogue"
    ? `${selection.subjectKey}:${selection.asset.id}`
    : `${selection.subjectKey}:${selection.kind}:${selection.image}`;
}

function revealName(selection: PlaceSelectionResult, fallback: string): string {
  if (selection.kind !== "catalogue") return fallback;
  if (selection.asset.type === "scene") return "Scene illustration";
  if (selection.asset.type === "atmosphere") return "Atmosphere illustration";
  return fallback;
}

type ReplayState = {
  location?: StateFact;
  situation?: StateFact;
  placeId?: string;
};

function advanceReplay(
  session: ArtworkPlaceSession,
  state: ReplayState,
  patch: CommittedAdventureTurn["visiblePatch"],
): void {
  if (patch?.location !== undefined) {
    if (patch.location === null) {
      state.location = undefined;
      state.placeId = undefined;
      state.situation = undefined;
    } else {
      const nextId = findPlace(session, patch.location);
      // A name-only refresh can describe the current spot without repeating its
      // registered place name. Preserve replay context unless identity is tagged.
      if (nextId || patch.location.placeId) {
        if (nextId !== state.placeId) state.situation = undefined;
        state.location = patch.location;
        state.placeId = nextId;
      }
    }
  }
  if (patch?.situation !== undefined)
    state.situation = patch.situation ?? undefined;
}

function selectedLandscape(
  ctx: ReplayContext,
  places: ArtworkPlaceSession["places"],
  state: ReplayState,
) {
  const visibleState: VisibleEnvironment = {
    location: state.location,
    situation: state.situation,
  };
  return resolveEnvironmentArtwork(
    { ...ctx.session, places, currentPlaceId: state.placeId, visibleState },
    ctx.activeVaultId,
    ctx.entities,
    ctx.enabled,
    ctx.catalogue,
    ctx.theme,
  )?.selection;
}

function changedLandscape(
  turn: CommittedAdventureTurn,
  index: number,
): boolean {
  return (
    index === 0 ||
    turn.visiblePatch?.location !== undefined ||
    turn.visiblePatch?.situation !== undefined
  );
}

/** Replay only historical visible patches; do not seed past event/weather from final state. */
export function computeTurnLandscapeReveals(
  ctx: ReplayContext,
  turns: readonly CommittedAdventureTurn[],
): Map<number, TurnLandscapeReveal> {
  const reveals = new Map<number, TurnLandscapeReveal>();
  const { session } = ctx;
  const places = durablePlaces(session);
  const initial = initialLocation(session, turns);
  const state: ReplayState = {
    location: initial,
    placeId: initial ? findPlace(session, initial) : undefined,
  };
  let lastKey: string | null = null;
  for (const [index, turn] of turns.entries()) {
    if (!changedLandscape(turn, index)) continue;
    advanceReplay(session, state, turn.visiblePatch);
    const selected = selectedLandscape(ctx, places, state);
    const key = selected ? landscapeKey(selected) : null;
    if (selected && key !== lastKey)
      reveals.set(turn.sequence, {
        name: revealName(
          selected,
          state.location ? placeLabel(state.location) : "Location",
        ),
        selection: selected,
      });
    lastKey = key;
  }
  return reveals;
}

/** A final location must not be used for a creature in an earlier scene. */
export function replayTurnPlaceIds(
  session: AdventureSession & ArtworkPlaceSession,
  turns: readonly CommittedAdventureTurn[],
): Map<number, string | undefined> {
  const initial = initialLocation(session, turns);
  const state: ReplayState = {
    location: initial,
    placeId: initial
      ? findPlace(session, initial)
      : turns.some((turn) => turn.visiblePatch?.location !== undefined)
        ? undefined
        : session.currentPlaceId,
  };
  const ids = new Map<number, string | undefined>();
  for (const turn of turns) {
    advanceReplay(session, state, turn.visiblePatch);
    ids.set(turn.sequence, state.placeId);
  }
  return ids;
}
