import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { isNpcAncestryCue } from "@codex/adventure-artwork-engine/cues";
import {
  PORTRAIT_GALLERY_TYPES,
  extractGalleryFacets,
  reconcileGalleryFilters,
  selectGalleryAssets,
  type ActivePortraitFilters,
  type ArtworkAssetType,
  type GalleryFacets,
} from "#lib/components/portraits/portrait-gallery.js";

export function defaultPortraitFilters(
  entityType: string | null | undefined,
  facets: GalleryFacets,
): ActivePortraitFilters {
  let type: ArtworkAssetType | "all" = "all";
  if (facets.showTypeFilter) {
    const kind = entityType?.trim().toLowerCase();
    const preferred: ArtworkAssetType =
      kind === "creature" || kind === "monster" ? "monster" : "npc";
    if (facets.types.some((item) => item.value === preferred)) {
      type = preferred;
    }
  }
  return {
    searchQuery: "",
    type,
    genre: "all",
    role: "all",
    ancestry: "all",
    demographic: "all",
  };
}

export function reconcileHydratedCatalogue(
  loaded: readonly ArtworkAsset[],
  entityType: string | null | undefined,
  currentFilters: ActivePortraitFilters,
): { assets: readonly ArtworkAsset[]; filters: ActivePortraitFilters } | null {
  const portraits = selectGalleryAssets(loaded, PORTRAIT_GALLERY_TYPES);
  if (!portraits.length) return null;
  const nextFacets = extractGalleryFacets(portraits, isNpcAncestryCue);
  const seeded =
    currentFilters.type === "all"
      ? {
          ...currentFilters,
          type: defaultPortraitFilters(entityType, nextFacets).type,
        }
      : currentFilters;
  return {
    assets: loaded,
    filters: reconcileGalleryFilters(seeded, nextFacets),
  };
}

export function portraitApplyErrorMessage(
  reason:
    | "offline"
    | "fetch-failed"
    | "aborted"
    | "save-failed"
    | "vault-changed",
): string | null {
  if (reason === "aborted" || reason === "vault-changed") return null;
  return reason === "offline" || reason === "fetch-failed"
    ? "Could not download this portrait. Check your connection and try again."
    : "Could not save this portrait. Please try again.";
}
