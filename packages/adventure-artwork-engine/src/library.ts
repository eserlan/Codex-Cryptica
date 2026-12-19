import type { ArtworkAsset } from "./catalogue";
import { isCreatureAnchor, normalizeCreatureCue } from "./creature-cues";
import {
  isNpcDemographicCue,
  normalizeArtworkCue,
  normalizeKnownArtworkCue,
  normalizeKnownArtworkCues,
  type ArtworkAliases,
} from "./cues";
import { artworkGenreForTheme } from "./genres";
import {
  hashSeed,
  matchArtwork,
  type ArtworkGenre,
  type NpcIdentityQuery,
} from "./matching";
import { classifyMonsterCue, isOpenMonsterCue } from "./monster-anatomy";
import { projectPersonVisualCues } from "./person-visual-cues";
import { extractVisualCueTokens, partitionVisualCues } from "./visual-cues";

export interface LibrarySubject {
  type?: string;
  title?: string;
  seed?: string;
  labels?: readonly string[];
  cues?: readonly string[];
  demographicCues?: readonly string[];
  featureCues?: readonly string[];
  settingCues?: readonly string[];
  moodCues?: readonly string[];
  timeCues?: readonly string[];
  illustrationId?: string;
  silhouette?: string;
  image?: string;
  npcIdentity?: NpcIdentityQuery;
}

/** Library surfaces pass a theme id, a theme display name or the bare `default` (neutral workspace). */
function genreFor(theme: string): ArtworkGenre {
  const id = theme.trim().toLowerCase();
  return artworkGenreForTheme(id === "default" ? "workspace" : id);
}

function normalizeStructuredCues(
  values: readonly string[] | undefined,
  aliases?: ArtworkAliases,
): string[] {
  if (!values?.length) return [];
  return values.slice(0, 24).flatMap((raw) => {
    const trimmed = raw.slice(0, 120).trim();
    if (!trimmed) return [];
    const creature = normalizeCreatureCue(trimmed);
    if (creature.length) return creature;
    const artwork = normalizeArtworkCue(trimmed, aliases);
    return artwork ? [artwork] : [];
  });
}

function hasSpecificMonsterAnchor(cues: readonly string[]): boolean {
  return cues.some(
    (cue) =>
      (isCreatureAnchor(cue) && cue !== "creature") ||
      (isOpenMonsterCue(cue) && classifyMonsterCue(cue) === "required"),
  );
}

/** Only structured, visible identity cues. Never extract subjects from lore. */
export function selectIllustration(
  assets: readonly ArtworkAsset[],
  subject: LibrarySubject,
  theme: string,
  aliases?: ArtworkAliases,
) {
  const type = (subject.type?.toLowerCase() ?? "").replace(
    /^dnd-|-generator$/g,
    "",
  );
  const genre = genreFor(theme);
  const labels =
    subject.labels?.slice(0, 24).map((label) => label.slice(0, 120)) ?? [];
  const structuredCues = normalizeStructuredCues(subject.cues, aliases);
  const title = subject.title?.slice(0, 240);
  const seed = subject.seed?.trim() || title?.trim() || undefined;
  if (["character", "npc", "person", "villain", "bbeg"].includes(type)) {
    const projected = projectPersonVisualCues({
      structuredCues,
      labels,
      names: [title],
      featureCues: subject.featureCues,
      settingCues: subject.settingCues,
      moodCues: subject.moodCues,
      timeCues: subject.timeCues,
      aliases,
    });
    const demographicCues = [
      ...new Set([
        ...projected.demographicCues,
        ...normalizeStructuredCues(subject.demographicCues, aliases).filter(
          isNpcDemographicCue,
        ),
      ]),
    ].slice(0, 24);
    return matchArtwork(assets, {
      type: "npc",
      genre,
      ...projected,
      demographicCues,
      ...(subject.npcIdentity ? { npcIdentity: subject.npcIdentity } : {}),
      ...(seed ? { seed } : {}),
    });
  }
  if (["creature", "monster", "alien-race"].includes(type)) {
    const extracted = extractVisualCueTokens(
      [title, ...labels],
      aliases,
    ).flatMap((token) => {
      const creature = normalizeCreatureCue(token);
      if (creature.length) return creature;
      const known = normalizeKnownArtworkCue(token, aliases);
      return known ? [known] : [];
    });
    const cues = partitionVisualCues(
      "monster",
      [
        ...structuredCues,
        ...normalizeStructuredCues(labels, aliases),
        ...extracted,
      ],
      aliases,
    );
    if (!hasSpecificMonsterAnchor(cues.primaryCues)) return null;
    return matchArtwork(assets, {
      type: "monster",
      genre,
      ...cues,
      ...(seed ? { seed } : {}),
    });
  }
  if (
    ![
      "location",
      "place",
      "settlement",
      "tavern",
      "inn",
      "city",
      "town",
      "village",
      "dungeon",
      "castle",
      "shop",
      "business",
      "temple",
      "forest",
      "region",
      "social-hub",
      "ship",
      // An adventure's cover shows its defining place (#6072).
      "adventure",
      "adventure-idea",
    ].includes(type)
  )
    return null;
  const cues = partitionVisualCues("location", [
    ...structuredCues,
    ...normalizeKnownArtworkCues(
      extractVisualCueTokens([type, title, ...labels], aliases),
      24,
      aliases,
    ),
  ]);
  return matchArtwork(assets, {
    type: "location",
    genre,
    ...cues,
    ...(seed ? { seed } : {}),
  });
}

/**
 * A wide cover for an adventure that matched no specific art (#6092): a
 * landscape atmosphere image for the theme's genre, else a neutral one.
 * The pick is stable for a given seed (the adventure title) and does not
 * depend on catalogue order.
 */
export function selectFallbackCover(
  assets: readonly ArtworkAsset[],
  theme: string,
  seed: string,
): ArtworkAsset | null {
  const genre = genreFor(theme);
  const wide = assets.filter((asset) => {
    const { width, height } = asset.variants.display;
    return asset.type === "atmosphere" && width > height;
  });
  for (const wanted of [genre, "neutral"]) {
    const pool = wide
      .filter((asset) => asset.genres.some((g) => g === wanted))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (pool.length)
      return pool[hashSeed(seed.trim() || "cover") % pool.length]!;
  }
  return null;
}
