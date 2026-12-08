import {
  matchArtworkWithEvidence,
  projectEnvironmentVisualCues,
  isArtworkDemandOutcome,
  resolveEnvironmentSelection,
  type ArtworkAsset,
  type ArtworkMatch,
  type ArtworkSelectionReason,
  type SceneProjection,
  type AtmosphereProjection,
} from "@codex/adventure-artwork-engine";
import {
  resolveCurrentPlaceArtwork,
  type ArtworkPlaceSession,
  type ArtworkPlaceEntity,
  type PlaceSelectionResult,
} from "./current-place-selection";
import { artworkGenreForTheme } from "./artwork-resolver";

interface EnvironmentSlot<T> {
  projection: T;
  subjectKey: string;
  candidate: ArtworkMatch | null;
  selection: PlaceSelectionResult | null;
  reason: ArtworkSelectionReason;
}

export interface EnvironmentArtworkResolution {
  place: ReturnType<typeof resolveCurrentPlaceArtwork>;
  scene?: EnvironmentSlot<SceneProjection>;
  atmosphere?: EnvironmentSlot<AtmosphereProjection>;
  /** Exactly one landscape selection for both focus and transcript. */
  selection: PlaceSelectionResult | null;
}

function selectionFromMatch(
  match: ArtworkMatch | null,
  subjectKey: string,
  enabled: boolean,
): PlaceSelectionResult | null {
  return enabled && match
    ? {
        kind: "catalogue",
        asset: match.asset,
        alt: match.asset.alt,
        subjectKey,
      }
    : null;
}

function slot<T extends SceneProjection | AtmosphereProjection>(
  type: "scene" | "atmosphere",
  projection: T,
  placeId: string | undefined,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
  enabled: boolean,
): EnvironmentSlot<T> {
  const subjectKey = `${type}:${placeId ?? "unplaced"}`;
  const candidate = matchArtworkWithEvidence(catalogue, {
    type,
    genre: artworkGenreForTheme(theme),
    ...projection.cues,
  });
  const selection = selectionFromMatch(candidate, subjectKey, enabled);
  return {
    projection,
    subjectKey,
    candidate,
    selection,
    reason: !enabled ? "disabled" : selection ? "catalogue" : "no-match",
  };
}

function suppressDisplacedAtmosphere(
  scene: EnvironmentArtworkResolution["scene"],
  atmosphere: EnvironmentArtworkResolution["atmosphere"],
): void {
  if (!scene?.selection || !atmosphere?.selection) return;
  atmosphere.selection = null;
  atmosphere.reason = "scene-priority";
}

function applyLandscapePriority(
  scene: EnvironmentArtworkResolution["scene"],
  atmosphere: EnvironmentArtworkResolution["atmosphere"],
  place: EnvironmentArtworkResolution["place"],
  selection: PlaceSelectionResult | null,
): void {
  suppressDisplacedAtmosphere(scene, atmosphere);
  if (!scene || scene.selection) return;
  scene.selection = selection;
  if (selection) scene.reason = "catalogue";
  else if (place?.reason && !isArtworkDemandOutcome(place.reason))
    scene.reason = place.reason;
}

/** The effective landscape and the independent candidate assessments are
 * resolved from the same committed visible inputs. Never read narration/GM state. */
export function resolveEnvironmentArtwork(
  session: ArtworkPlaceSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkPlaceEntity>>,
  enabled: boolean,
  catalogue: readonly ArtworkAsset[],
  theme?: string,
): EnvironmentArtworkResolution | null {
  if (!session || session.vaultId !== activeVaultId) return null;
  const place = resolveCurrentPlaceArtwork(
    session,
    activeVaultId,
    entities,
    enabled,
    catalogue,
    theme,
  );
  const currentPlace =
    session.places?.find((p) => p.id === session.currentPlaceId) ?? null;
  const projected = projectEnvironmentVisualCues(
    currentPlace,
    session.visibleState,
  );
  const scene =
    projected.scene &&
    slot(
      "scene",
      projected.scene,
      session.currentPlaceId,
      theme,
      catalogue,
      enabled,
    );
  const atmosphere =
    projected.atmosphere &&
    slot(
      "atmosphere",
      projected.atmosphere,
      session.currentPlaceId,
      theme,
      catalogue,
      enabled,
    );
  const selection = resolveEnvironmentSelection(
    scene?.selection,
    atmosphere?.selection,
    place?.selection,
  );
  applyLandscapePriority(scene, atmosphere, place, selection);
  return { place, scene, atmosphere, selection };
}
