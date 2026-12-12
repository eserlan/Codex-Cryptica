import type { ArtworkAsset } from "./catalogue";
import { artworkGenreForTheme } from "./genres";
import { matchArtwork, type ArtworkGenre } from "./matching";
import { projectPersonVisualCues } from "./person-visual-cues";
import { extractVisualCueTokens, partitionVisualCues } from "./visual-cues";

export interface LibrarySubject {
  type?: string;
  title?: string;
  labels?: readonly string[];
  illustrationId?: string;
  silhouette?: string;
  image?: string;
}

/** Library surfaces pass a theme id, a theme display name or the bare `default` (neutral workspace). */
function genreFor(theme: string): ArtworkGenre {
  const id = theme.trim().toLowerCase();
  return artworkGenreForTheme(id === "default" ? "workspace" : id);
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
  const title = subject.title?.slice(0, 240);
  if (["character", "npc", "person", "villain"].includes(type)) {
    return matchArtwork(assets, {
      type: "npc",
      genre,
      ...projectPersonVisualCues({ names: [title], labels }),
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
    ].includes(type)
  )
    return null;
  const cues = partitionVisualCues(
    "location",
    extractVisualCueTokens([type, title, ...labels]),
  );
  return matchArtwork(assets, { type: "location", genre, ...cues });
}
