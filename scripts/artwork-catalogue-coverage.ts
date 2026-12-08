import {
  parseCatalogue,
  type ArtworkAsset,
} from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import {
  ARTWORK_CUES,
  isNpcAgeCue,
  isNpcAncestryCue,
  isNpcGenderCue,
  isNpcPersonCue,
} from "../packages/adventure-artwork-engine/src/cues";

const GENRES = [
  "fantasy",
  "contemporary",
  "science-fiction",
  "horror",
  "neutral",
] as const;

function counts(assets: readonly ArtworkAsset[]) {
  return {
    location: assets.filter((asset) => asset.type === "location").length,
    monster: assets.filter((asset) => asset.type === "monster").length,
    npc: assets.filter((asset) => asset.type === "npc").length,
    scene: assets.filter((asset) => asset.type === "scene").length,
    atmosphere: assets.filter((asset) => asset.type === "atmosphere").length,
  };
}

function tally(values: readonly string[], vocabulary: readonly string[]) {
  const counts: Record<string, number> = Object.fromEntries(
    vocabulary.map((cue) => [cue, 0]),
  );
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(
    Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
  );
}

function dimension(
  assets: readonly ArtworkAsset[],
  cues: (asset: ArtworkAsset) => readonly string[],
  predicate: (cue: string) => boolean,
) {
  return tally(
    assets.flatMap((asset) => {
      const known = cues(asset).filter(predicate);
      return known.length ? known : ["unspecified"];
    }),
    [...ARTWORK_CUES.filter(predicate), "unspecified"],
  );
}

function roles(asset: ArtworkAsset) {
  return asset.primaryCues.filter(
    (cue) => isNpcPersonCue(cue) && !isNpcAncestryCue(cue),
  );
}

function npcCounts(assets: readonly ArtworkAsset[]) {
  return {
    total: assets.length,
    roles: tally(
      assets.flatMap(roles),
      ARTWORK_CUES.filter(
        (cue) => isNpcPersonCue(cue) && !isNpcAncestryCue(cue),
      ),
    ),
    ancestry: dimension(assets, (a) => a.primaryCues, isNpcAncestryCue),
    presentation: dimension(
      assets,
      (a) => a.demographicCues ?? [],
      isNpcGenderCue,
    ),
    age: dimension(assets, (a) => a.demographicCues ?? [], isNpcAgeCue),
  };
}

/** Deterministic inventory of validated approved seed metadata, not a claim of delivery. */
export function catalogueCoverage(
  catalogue: readonly ArtworkAsset[] = seedArtwork,
) {
  const assets = parseCatalogue(catalogue).filter((asset) => !asset.withdrawn);
  const npcs = assets.filter((asset) => asset.type === "npc");
  return {
    total: assets.length,
    byType: counts(assets),
    byGenre: Object.fromEntries(
      GENRES.map((genre) => [
        genre,
        counts(assets.filter((a) => a.genres.includes(genre))),
      ]),
    ),
    npc: {
      ...npcCounts(npcs),
      byGenre: Object.fromEntries(
        GENRES.map((genre) => [
          genre,
          npcCounts(npcs.filter((a) => a.genres.includes(genre))),
        ]),
      ),
      portraits: npcs
        .map((a) => ({
          id: a.id,
          genres: a.genres,
          ancestry: a.primaryCues.filter(isNpcAncestryCue),
          roles: roles(a),
          demographicCues: a.demographicCues ?? [],
          excludes: a.excludes,
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    },
  };
}

/** Render the same seed inventory for documentation without maintaining a second asset list. */
export function catalogueInventoryMarkdown(
  catalogue: readonly ArtworkAsset[] = seedArtwork,
): string {
  const assets = parseCatalogue(catalogue).filter((asset) => !asset.withdrawn);
  const header = [
    "| Preview | Asset ID | Type / genre | Primary cues | Presentation / age | Setting / mood / time / exclusions | Description |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  const cells = (values: readonly string[]) => values.join(", ") || "—";
  const rows = assets.map((asset) =>
    [
      `<img src="${asset.variants.preview.url}" width="100" alt="${asset.id}" />`,
      `[${asset.id}](${asset.variants.display.url})`,
      `${asset.type} / ${cells(asset.genres)}`,
      cells(asset.primaryCues),
      cells(asset.demographicCues ?? []),
      [asset.settingCues, asset.moodCues, asset.timeCues, asset.excludes]
        .map(cells)
        .join(" · "),
      asset.alt.replaceAll("|", "\\|"),
    ].join(" | "),
  );
  return [...header, ...rows.map((row) => `| ${row} |`)].join("\n");
}

if (import.meta.main) {
  console.log(
    process.argv.includes("--markdown")
      ? catalogueInventoryMarkdown()
      : JSON.stringify(catalogueCoverage(), null, 2),
  );
}
