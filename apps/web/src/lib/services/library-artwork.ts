import type {
  ArtworkAsset,
  LibrarySubject,
} from "@codex/adventure-artwork-engine";
import { resolveEntitySilhouette } from "@codex/adventure-artwork-engine/silhouettes";
import { SILHOUETTE_MAP, type SilhouetteDefinition } from "schema";

export const modes = {
  "illustrations-first": "Illustrations first",
  "silhouettes-first": "Silhouettes first",
  "illustrations-only": "Illustrations only",
  "silhouettes-only": "Silhouettes only",
  off: "Off",
};
export type ArtworkMode = keyof typeof modes;
export interface LibraryArt {
  asset?: ArtworkAsset;
  glyph?: SilhouetteDefinition;
}
export async function libraryCatalogue() {
  const { defaultArtworkCatalogue } =
    await import("./adventure/artwork/default-artwork-catalogue");
  return (await defaultArtworkCatalogue.get()) ?? [];
}

async function libraryAliases(): Promise<Readonly<Record<string, string>>> {
  const { defaultArtworkCatalogue } =
    await import("./adventure/artwork/default-artwork-catalogue");
  return (await defaultArtworkCatalogue.getAliases?.()) ?? {};
}

// Generator route slugs can describe a place without using the vault category.
function glyphSubject(subject: LibrarySubject) {
  const type = subject.type?.replace(/^dnd-|-generator$/g, "");
  const location = [
    "tavern",
    "inn",
    "city",
    "town",
    "village",
    "castle",
    "shop",
    "business",
    "temple",
    "forest",
    "region",
  ].includes(type ?? "");
  return {
    type: location ? "location" : type === "villain" ? "character" : type,
    title: subject.title,
    labels: subject.labels,
  };
}
export async function resolveLibraryArt(
  subject: LibrarySubject,
  theme: string,
  mode: ArtworkMode,
): Promise<LibraryArt> {
  if (subject.image) return {};
  const manual = subject.silhouette && SILHOUETTE_MAP.get(subject.silhouette);
  if (manual) return { glyph: manual };
  const glyph =
    mode === "off" || mode === "illustrations-only"
      ? undefined
      : resolveEntitySilhouette(
          mode === "silhouettes-only" ? subject : glyphSubject(subject),
          { worldTheme: theme },
        );
  const fallback = glyph ? { glyph } : {};
  const preferGlyph =
    mode === "silhouettes-first" &&
    glyph?.tags.some((tag) =>
      [subject.title, ...(subject.labels ?? [])].some((value) =>
        value?.toLowerCase().split(/\s+/).includes(tag.toLowerCase()),
      ),
    );
  if (
    !subject.illustrationId &&
    (mode === "off" || mode === "silhouettes-only" || preferGlyph)
  )
    return fallback;
  try {
    const [assets, aliases, { selectIllustration }] = await Promise.all([
      libraryCatalogue(),
      libraryAliases(),
      import("@codex/adventure-artwork-engine"),
    ]);
    const asset = subject.illustrationId
      ? assets.find((a) => a.id === subject.illustrationId)
      : selectIllustration(assets, subject, theme, aliases);
    return asset ? { asset, ...fallback } : fallback;
  } catch {
    return fallback;
  }
}

/**
 * The wide cover an adventure share shows (#6092): its stored illustration
 * when that is non-portrait landscape art, otherwise a fallback atmosphere
 * image for the theme's genre, picked stably from the title.
 */
export async function resolveAdventureCover(
  illustrationId: string | undefined,
  theme: string,
  title: string,
): Promise<ArtworkAsset | undefined> {
  try {
    const [assets, { selectFallbackCover }] = await Promise.all([
      libraryCatalogue(),
      import("@codex/adventure-artwork-engine"),
    ]);
    const stored = illustrationId
      ? assets.find((asset) => asset.id === illustrationId)
      : undefined;
    if (stored && stored.type !== "npc") {
      const { width, height } = stored.variants.display;
      if (width > height) return stored;
    }
    return selectFallbackCover(assets, theme, title) ?? undefined;
  } catch {
    return undefined;
  }
}
