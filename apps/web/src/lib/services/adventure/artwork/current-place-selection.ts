import {
  ArtworkAssociationSchema,
  artworkDataUnchanged,
  readAdventureArtworkState,
  type ArtworkAssociation,
} from "schema";
import {
  currentVisualContextCues,
  type VisibleEnvironment,
  resolveSubjectArtwork,
  type ArtworkDecision,
  type ArtworkSubjectResolution,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { describeVisiblePlace } from "./artwork-resolver";

type Place = {
  id: string;
  name: string;
  sourceRecordId?: string;
  cues?: string[];
  aliases?: readonly string[];
};
export type ArtworkPlaceSession = {
  vaultId: string;
  currentPlaceId?: string;
  places?: readonly Place[];
  artwork?: unknown;
  visibleState?: VisibleEnvironment;
};
export type ArtworkPlaceEntity = {
  id: string;
  image?: string;
  adventureArtwork?: unknown;
};

export type PlaceSelectionResult =
  | {
      kind: "vault" | "snapshot";
      image: string;
      subjectKey: string;
      alt: string;
    }
  | {
      kind: "catalogue";
      asset: ArtworkAsset;
      subjectKey: string;
      alt: string;
    };

function readRawAssociation(
  session: ArtworkPlaceSession,
  placeId: string,
  entity: ArtworkPlaceEntity | undefined,
): { ok: true; raw: unknown } | { ok: false } {
  if (entity?.adventureArtwork !== undefined) {
    return { ok: true, raw: entity.adventureArtwork };
  }
  const state = readAdventureArtworkState(session.artwork);
  if (state.kind === "opaque") return { ok: false };
  const raw =
    state.kind === "known"
      ? state.value.associations.find(
          (entry) =>
            entry.subject.kind === "place" && entry.subject.id === placeId,
        )?.association
      : undefined;
  return { ok: true, raw };
}

function findEligibleLocationAsset(
  catalogue: readonly ArtworkAsset[],
  id: string,
  hash?: string,
): ArtworkAsset | undefined {
  return catalogue.find(
    (asset) =>
      asset.id === id &&
      asset.type === "location" &&
      !asset.withdrawn &&
      asset.review.status === "approved" &&
      (!hash || asset.variants.display.sha256 === hash),
  );
}

function findCurrentPlace(
  session: ArtworkPlaceSession | null,
  activeVaultId: string | null | undefined,
): Place | null {
  if (!session || session.vaultId !== activeVaultId) return null;
  return (
    session.places?.find((item) => item.id === session.currentPlaceId) ?? null
  );
}

function resolvePlaceEntity(
  place: Place,
  entities: Readonly<Record<string, ArtworkPlaceEntity>>,
): { ok: true; entity?: ArtworkPlaceEntity } | { ok: false } {
  if (!place.sourceRecordId) return { ok: true, entity: undefined };
  const entity = entities[place.sourceRecordId];
  if (!entity || entity.id !== place.sourceRecordId) return { ok: false };
  return { ok: true, entity };
}

function parsePlaceAssociation(
  session: ArtworkPlaceSession,
  placeId: string,
  entity: ArtworkPlaceEntity | undefined,
): { ok: true; association: ArtworkAssociation | undefined } | { ok: false } {
  const rawState = readRawAssociation(session, placeId, entity);
  if (!rawState.ok) return { ok: false };
  if (rawState.raw === undefined) return { ok: true, association: undefined };
  const parsed = ArtworkAssociationSchema.safeParse(rawState.raw);
  if (!parsed.success || !artworkDataUnchanged(parsed.data, rawState.raw)) {
    return { ok: false };
  }
  return { ok: true, association: parsed.data };
}

function toCatalogueResult(
  asset: ArtworkAsset | undefined,
  subjectKey: string,
): PlaceSelectionResult | null {
  return asset
    ? { kind: "catalogue", asset, subjectKey, alt: asset.alt }
    : null;
}

function resolveSnapshotResult(
  association: ArtworkAssociation | undefined,
  placeName: string,
  subjectKey: string,
): PlaceSelectionResult | null {
  const override = association?.override;
  if (override?.kind !== "snapshot") return null;
  return {
    kind: "snapshot",
    image: override.path,
    subjectKey,
    alt: `Illustration of ${placeName}`,
  };
}

function resolveImageResult(
  association: ArtworkAssociation | undefined,
  entity: ArtworkPlaceEntity | undefined,
  place: Place,
  subjectKey: string,
): PlaceSelectionResult | null {
  const snapshot = resolveSnapshotResult(association, place.name, subjectKey);
  if (snapshot) return snapshot;
  if (!entity?.image) return null;
  return {
    kind: "vault",
    image: entity.image,
    subjectKey,
    alt: `Illustration of ${place.name}`,
  };
}

function resolveSavedCatalogue(
  association: ArtworkAssociation,
  catalogue: readonly ArtworkAsset[],
  subjectKey: string,
): ArtworkDecision<PlaceSelectionResult> {
  const override = association.override;
  const saved =
    override?.kind === "catalogue" ? override : association.automatic;
  const asset =
    saved &&
    findEligibleLocationAsset(
      catalogue,
      saved.assetId,
      override?.kind === "catalogue" ? override.sha256 : undefined,
    );
  const selection = toCatalogueResult(asset, subjectKey);
  return {
    selection,
    reason: !selection
      ? "saved-asset-unavailable"
      : override?.kind === "catalogue"
        ? "saved-override"
        : "saved-automatic",
  };
}

function selectFallbackArtwork(
  association: ArtworkAssociation | undefined,
  entity: ArtworkPlaceEntity | undefined,
  place: Place,
  candidate: ArtworkAsset | null,
  subjectKey: string,
  catalogue: readonly ArtworkAsset[],
): ArtworkDecision<PlaceSelectionResult> {
  const direct = resolveImageResult(association, entity, place, subjectKey);
  if (direct)
    return {
      selection: direct,
      reason: direct.kind === "snapshot" ? "snapshot" : "vault-image",
    };
  if (association?.automatic)
    return resolveSavedCatalogue(association, catalogue, subjectKey);
  const selection = toCatalogueResult(candidate ?? undefined, subjectKey);
  return { selection, reason: selection ? "catalogue" : "no-match" };
}

function selectPlaceArtwork(
  association: ArtworkAssociation | undefined,
  entity: ArtworkPlaceEntity | undefined,
  place: Place,
  candidate: ArtworkAsset | null,
  subjectKey: string,
  catalogue: readonly ArtworkAsset[],
): ArtworkDecision<PlaceSelectionResult> {
  if (association?.override?.kind === "dismissed")
    return { selection: null, reason: "dismissed" };
  if (association?.override?.kind === "catalogue")
    return resolveSavedCatalogue(association, catalogue, subjectKey);
  return selectFallbackArtwork(
    association,
    entity,
    place,
    candidate,
    subjectKey,
    catalogue,
  );
}

function resolvePlaceDecision(
  session: ArtworkPlaceSession,
  place: Place,
  entities: Readonly<Record<string, ArtworkPlaceEntity>>,
  enabled: boolean,
  candidate: ArtworkAsset | null,
  subjectKey: string,
  catalogue: readonly ArtworkAsset[],
): ArtworkDecision<PlaceSelectionResult> {
  if (!enabled) return { selection: null, reason: "disabled" };
  const entityState = resolvePlaceEntity(place, entities);
  if (!entityState.ok)
    return {
      selection: null,
      reason:
        place.sourceRecordId && entities[place.sourceRecordId]
          ? "invalid-source"
          : "missing-source",
    };
  const assocState = parsePlaceAssociation(
    session,
    place.id,
    entityState.entity,
  );
  if (!assocState.ok) return { selection: null, reason: "invalid-association" };
  return selectPlaceArtwork(
    assocState.association,
    entityState.entity,
    place,
    candidate,
    subjectKey,
    catalogue,
  );
}

/** Project the visible place and keep the candidate distinct from saved intent. */
export function resolveCurrentPlaceArtwork(
  session: ArtworkPlaceSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkPlaceEntity>>,
  enabled: boolean,
  catalogue: readonly ArtworkAsset[] = [],
  theme?: string,
): ArtworkSubjectResolution<PlaceSelectionResult> | null {
  const place = findCurrentPlace(session, activeVaultId);
  if (!place || !session) return null;
  const projection = describeVisiblePlace(
    place,
    theme,
    currentVisualContextCues(place.id, session.visibleState),
  );
  if (!projection) return null;
  return resolveSubjectArtwork(projection, catalogue, (candidate, subjectKey) =>
    resolvePlaceDecision(
      session,
      place,
      entities,
      enabled,
      candidate,
      subjectKey,
      catalogue,
    ),
  );
}

/** Resolve saved selections; unknown artwork data fails closed. */
export function currentPlaceSelection(
  session: ArtworkPlaceSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkPlaceEntity>>,
  enabled: boolean,
  catalogue: readonly ArtworkAsset[] = [],
  theme?: string,
): PlaceSelectionResult | null {
  if (!enabled) return null;
  return (
    resolveCurrentPlaceArtwork(
      session,
      activeVaultId,
      entities,
      enabled,
      catalogue,
      theme,
    )?.selection ?? null
  );
}
