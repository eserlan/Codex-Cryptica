import {
  VISUAL_CHARACTER_SUBJECTS,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { isNpcAncestryCue } from "@codex/adventure-artwork-engine/cues";

export type ArtworkAssetType = ArtworkAsset["type"];

/** Default subject types surfaced in the public `/portraits` gallery. */
export const PORTRAIT_GALLERY_TYPES: readonly ArtworkAssetType[] =
  VISUAL_CHARACTER_SUBJECTS;

export interface GalleryFacetOption {
  value: string;
  label: string;
  count: number;
}

export interface GalleryFacets {
  types: GalleryFacetOption[];
  showTypeFilter: boolean;
  genres: GalleryFacetOption[];
  roles: GalleryFacetOption[];
  ancestries: GalleryFacetOption[];
  demographics: GalleryFacetOption[];
}

export interface PortraitGalleryFilters {
  searchQuery?: string;
  type?: ArtworkAssetType | "all";
  genre?: string;
  role?: string;
  ancestry?: string;
  demographic?: string;
}

export type AncestryCuePredicate = (cue: string) => boolean;

export interface ActivePortraitFilters {
  searchQuery: string;
  type: ArtworkAssetType | "all";
  genre: string;
  role: string;
  ancestry: string;
  demographic: string;
}

const TYPE_LABELS: Record<ArtworkAssetType, string> = {
  npc: "Characters",
  monster: "Monsters",
  location: "Locations",
  scene: "Scenes",
  atmosphere: "Atmospheres",
};

const GENRE_LABELS: Record<string, string> = {
  fantasy: "Fantasy",
  contemporary: "Contemporary",
  "science-fiction": "Sci-Fi",
  horror: "Horror",
  pirate: "Pirate",
  cyberpunk: "Cyberpunk",
  "post-apocalyptic": "Post-Apocalyptic",
  western: "Western",
  steampunk: "Steampunk",
  superhero: "Superhero",
  mecha: "Mecha",
  "space-western": "Space Western",
  neutral: "Neutral",
};

const HYPHENATED_CUES = new Set(["half-elf", "half-orc"]);

function capitaliseWord(word: string): string {
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : "";
}

/** Formats an artwork cue identifier into a plain British English label. */
export function formatCueLabel(cue: string): string {
  const separator = HYPHENATED_CUES.has(cue) ? "-" : " ";
  return cue.split("-").map(capitaliseWord).join(separator);
}

/** Formats a catalogue genre slug into a reader-friendly display label. */
export function formatGenreLabel(genre: string): string {
  return GENRE_LABELS[genre] ?? formatCueLabel(genre);
}

/** Formats an artwork asset type into a plural filter label. */
export function formatTypeLabel(type: ArtworkAssetType): string {
  return TYPE_LABELS[type] ?? formatCueLabel(type);
}

/** Builds a concise, human-readable title from an asset's primary cues. */
export function formatPortraitTitle(
  asset: ArtworkAsset,
  isAncestryCue: AncestryCuePredicate = isNpcAncestryCue,
): string {
  const ancestries = asset.primaryCues.filter(isAncestryCue);
  const roles = asset.primaryCues.filter((cue) => !isAncestryCue(cue));
  const ordered = [...ancestries, ...roles];
  if (ordered.length > 0) {
    return ordered.map(formatCueLabel).join(" ");
  }
  return formatTypeLabel(asset.type);
}

/** Selects approved, non-withdrawn assets matching the allowed gallery types. */
export function selectGalleryAssets(
  assets: readonly ArtworkAsset[],
  allowedTypes: readonly ArtworkAssetType[] = PORTRAIT_GALLERY_TYPES,
): ArtworkAsset[] {
  const allowed = new Set(allowedTypes);
  return assets.filter(
    (asset) =>
      !asset.withdrawn &&
      asset.review.status === "approved" &&
      allowed.has(asset.type),
  );
}

function buildSortedFacets(
  counts: Map<string, number>,
  formatLabel: (value: string) => string,
): GalleryFacetOption[] {
  return [...counts.entries()]
    .map(([value, count]) => ({
      value,
      label: formatLabel(value),
      count,
    }))
    .sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label, "en-GB"),
    );
}

function incrementCount(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/** Derives dynamic filter facets from the available gallery assets. */
export function extractGalleryFacets(
  assets: readonly ArtworkAsset[],
  isAncestryCue: AncestryCuePredicate = isNpcAncestryCue,
): GalleryFacets {
  const typeCounts = new Map<ArtworkAssetType, number>();
  const genreCounts = new Map<string, number>();
  const roleCounts = new Map<string, number>();
  const ancestryCounts = new Map<string, number>();
  const demographicCounts = new Map<string, number>();

  for (const asset of assets) {
    typeCounts.set(asset.type, (typeCounts.get(asset.type) ?? 0) + 1);

    for (const genre of asset.genres) {
      incrementCount(genreCounts, genre);
    }
    for (const cue of asset.primaryCues) {
      if (isAncestryCue(cue)) {
        incrementCount(ancestryCounts, cue);
      } else {
        incrementCount(roleCounts, cue);
      }
    }
    for (const demographic of asset.demographicCues ?? []) {
      incrementCount(demographicCounts, demographic);
    }
  }

  const types = buildSortedFacets(typeCounts, (value) =>
    formatTypeLabel(value as ArtworkAssetType),
  );

  return {
    types,
    showTypeFilter: types.length > 1,
    genres: buildSortedFacets(genreCounts, formatGenreLabel),
    roles: buildSortedFacets(roleCounts, formatCueLabel),
    ancestries: buildSortedFacets(ancestryCounts, formatCueLabel),
    demographics: buildSortedFacets(demographicCounts, formatCueLabel),
  };
}

function matchesSearchQuery(
  asset: ArtworkAsset,
  query: string,
  isAncestryCue: AncestryCuePredicate,
): boolean {
  if (!query) return true;
  const haystacks = [
    asset.id,
    asset.alt,
    formatPortraitTitle(asset, isAncestryCue),
    ...asset.genres,
    ...asset.genres.map(formatGenreLabel),
    ...asset.primaryCues,
    ...asset.settingCues,
    ...asset.moodCues,
    ...(asset.demographicCues ?? []),
    ...(asset.featureCues ?? []),
  ];
  return haystacks.some((value) => value.toLowerCase().includes(query));
}

function matchesFacetCue(
  cues: readonly string[],
  selected: string,
  predicate: (cue: string) => boolean,
): boolean {
  return (
    selected === "all" || cues.some((cue) => cue === selected && predicate(cue))
  );
}

interface NormalizedPortraitFilters {
  query: string;
  type: ArtworkAssetType | "all";
  genre: string;
  role: string;
  ancestry: string;
  demographic: string;
}

function matchesFacetValue(
  values: readonly string[] | undefined,
  selected: string,
): boolean {
  return selected === "all" || Boolean(values?.includes(selected));
}

function matchesPortraitFilters(
  asset: ArtworkAsset,
  filters: NormalizedPortraitFilters,
  isAncestryCue: AncestryCuePredicate,
): boolean {
  if (filters.type !== "all" && asset.type !== filters.type) return false;
  return (
    matchesFacetValue(asset.genres, filters.genre) &&
    matchesFacetValue(asset.demographicCues, filters.demographic) &&
    matchesFacetCue(
      asset.primaryCues,
      filters.role,
      (c) => !isAncestryCue(c),
    ) &&
    matchesFacetCue(asset.primaryCues, filters.ancestry, isAncestryCue) &&
    matchesSearchQuery(asset, filters.query, isAncestryCue)
  );
}

/** Filters gallery assets deterministically across all active facets and search text. */
export function filterGalleryAssets(
  assets: readonly ArtworkAsset[],
  filters: PortraitGalleryFilters,
  isAncestryCue: AncestryCuePredicate = isNpcAncestryCue,
): ArtworkAsset[] {
  const normalized: NormalizedPortraitFilters = {
    query: (filters.searchQuery ?? "").trim().toLowerCase(),
    type: filters.type ?? "all",
    genre: filters.genre ?? "all",
    role: filters.role ?? "all",
    ancestry: filters.ancestry ?? "all",
    demographic: filters.demographic ?? "all",
  };
  return assets.filter((asset) =>
    matchesPortraitFilters(asset, normalized, isAncestryCue),
  );
}

function hasFacetOption(
  options: readonly GalleryFacetOption[],
  selected: string,
): boolean {
  return (
    selected === "all" || options.some((option) => option.value === selected)
  );
}

/**
 * Preserves valid user filter selections when the runtime catalogue resolves
 * and safely resets any selection whose facet option no longer exists.
 */
export function reconcileGalleryFilters(
  filters: ActivePortraitFilters,
  facets: GalleryFacets,
): ActivePortraitFilters {
  return {
    searchQuery: filters.searchQuery,
    type:
      facets.showTypeFilter && hasFacetOption(facets.types, filters.type)
        ? filters.type
        : "all",
    genre: hasFacetOption(facets.genres, filters.genre) ? filters.genre : "all",
    role: hasFacetOption(facets.roles, filters.role) ? filters.role : "all",
    ancestry: hasFacetOption(facets.ancestries, filters.ancestry)
      ? filters.ancestry
      : "all",
    demographic: hasFacetOption(facets.demographics, filters.demographic)
      ? filters.demographic
      : "all",
  };
}

/**
 * Fetches an asset's display WebP and triggers a local `<id>.webp` file download.
 * Accepts an injected `fetchImpl` and optional `AbortSignal` for testability and modal cleanup.
 */
export async function downloadPortraitAsset(
  asset: ArtworkAsset,
  fetchImpl: typeof fetch = globalThis.fetch,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetchImpl(asset.variants.display.url, { signal });
  if (!response.ok) {
    throw new Error(`Portrait download failed with status ${response.status}.`);
  }

  const blob = await response.blob();
  if (signal?.aborted) {
    throw new DOMException("Download aborted", "AbortError");
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = `${asset.id}.webp`;
  anchor.style.display = "none";

  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(objectUrl);
  }
}
