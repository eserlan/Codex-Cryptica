import type { ArtworkAsset } from "./catalogue";
import { isCreatureAnchor, normalizeCreatureCue } from "./creature-cues";
import { normalizeArtworkCue } from "./cues";
import { GENERATOR_FIELD_ALIASES } from "./generator-aliases";
import { artworkGenreForTheme } from "./genres";
import {
  matchArtwork,
  type ArtworkGenre,
  type NpcIdentityQuery,
} from "./matching";
import { projectPersonVisualCues } from "./person-visual-cues";
import { extractVisualCueTokens, partitionVisualCues } from "./visual-cues";

export interface LibrarySubject {
  type?: string;
  title?: string;
  labels?: readonly string[];
  cues?: readonly string[];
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
): string[] {
  if (!values?.length) return [];
  return values.slice(0, 24).flatMap((raw) => {
    const lower = raw.slice(0, 120).trim().toLowerCase().replace(/\s+/g, " ");
    if (!lower) return [];
    const aliased = GENERATOR_FIELD_ALIASES.get(lower) ?? lower;
    const creature = normalizeCreatureCue(aliased);
    if (creature.length) return creature;
    const artwork = normalizeArtworkCue(aliased);
    return artwork ? [artwork] : [aliased];
  });
}

/** Only structured, visible identity cues. Never extract subjects from lore. */
export function selectIllustration(
  assets: readonly ArtworkAsset[],
  subject: LibrarySubject,
  theme: string,
) {
  const type = (subject.type?.toLowerCase() ?? "").replace(
    /^dnd-|-generator$/g,
    "",
  );
  const genre = genreFor(theme);
  const labels =
    subject.labels?.slice(0, 24).map((label) => label.slice(0, 120)) ?? [];
  const structuredCues = normalizeStructuredCues(subject.cues);
  const title = subject.title?.slice(0, 240);
  if (["character", "npc", "person", "villain"].includes(type)) {
    return matchArtwork(assets, {
      type: "npc",
      genre,
      ...projectPersonVisualCues({ structuredCues, labels, names: [title] }),
      ...(subject.npcIdentity ? { npcIdentity: subject.npcIdentity } : {}),
    });
  }
  if (["creature", "monster", "alien-race"].includes(type)) {
    const cues = partitionVisualCues("monster", [
      ...structuredCues,
      ...normalizeStructuredCues(labels),
      ...extractVisualCueTokens([title, ...labels]),
    ]);
    if (
      !cues.primaryCues.some(
        (cue) => isCreatureAnchor(cue) && cue !== "creature",
      )
    )
      return null;
    return matchArtwork(assets, { type: "monster", genre, ...cues });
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
    ].includes(type)
  )
    return null;
  const cues = partitionVisualCues("location", [
    ...structuredCues,
    ...extractVisualCueTokens([type, title, ...labels]),
  ]);
  return matchArtwork(assets, { type: "location", genre, ...cues });
}
