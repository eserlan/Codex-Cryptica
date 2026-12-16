import {
  ARTWORK_GENRES,
  artworkGenreForThemeId,
  extractVisualCueTokens,
  normalizeArtworkCues,
  normalizeKnownArtworkCues,
  partitionVisualCues,
  projectPersonVisualCues,
  hasUnmappedPersonCue,
  isTransientArtworkCue,
  applyCurrentVisualContext,
  type ArtworkCues,
  type ArtworkGenre,
  type TypedVisualCues,
} from "@codex/adventure-artwork-engine";

export type ArtworkCatalogueGenre = (typeof ARTWORK_GENRES)[number];

/** The vault's semantic world theme (not display/preview appearance).
 * A themed style with no reviewed art of its own is not neutral: it keeps its genre.
 */
export function artworkGenreForTheme(theme: string | undefined): ArtworkGenre {
  return artworkGenreForThemeId(theme);
}

/** Explicit offline genre input uses the same semantic theme mapping as live. */
export const artworkThemeForGenre: Record<ArtworkCatalogueGenre, string> = {
  neutral: "workspace",
  fantasy: "fantasy",
  contemporary: "modern",
  "urban-noir": "vampire",
  "science-fiction": "scifi",
  horror: "horror",
  pirate: "pirate",
  cyberpunk: "cyberpunk",
  "post-apocalyptic": "apocalyptic",
  western: "western",
  steampunk: "steampunk",
  superhero: "superhero",
  mecha: "lancer",
  "space-western": "space-western",
};

function projectedFields(
  typed: TypedVisualCues,
): Pick<
  ArtworkCues,
  | "primaryCues"
  | "settingCues"
  | "moodCues"
  | "timeCues"
  | "demographicCues"
  | "featureCues"
> {
  const {
    primaryCues,
    settingCues,
    moodCues,
    timeCues,
    demographicCues,
    featureCues,
  } = typed;
  return {
    primaryCues,
    ...(settingCues.length ? { settingCues } : {}),
    ...(moodCues.length ? { moodCues } : {}),
    ...(timeCues.length ? { timeCues } : {}),
    ...(demographicCues.length ? { demographicCues } : {}),
    ...(featureCues?.length ? { featureCues } : {}),
  };
}

/** Accept only an explicitly player-visible place projection, never a full session. */
export function describeVisiblePlace(
  place:
    | {
        id: string;
        name: string;
        sourceRecordId?: string;
        cues?: readonly string[];
      }
    | undefined,
  theme: string | undefined,
  contextCues?: readonly string[],
):
  | (ArtworkCues & { subject: { kind: "entity" | "place"; id: string } })
  | null {
  if (!place?.id) return null;
  const tokens = [
    ...normalizeArtworkCues(place.cues ?? []),
    ...normalizeKnownArtworkCues(extractVisualCueTokens([place.name])),
  ];
  const fields = partitionVisualCues(
    "location",
    applyCurrentVisualContext(
      tokens,
      contextCues?.filter(isTransientArtworkCue),
    ),
  );
  return {
    subject: place.sourceRecordId
      ? { kind: "entity", id: place.sourceRecordId }
      : { kind: "place", id: place.id },
    type: "location",
    genre: artworkGenreForTheme(theme),
    ...projectedFields(fields),
  };
}

export interface VisiblePersonEntity {
  id?: string;
  title?: string;
  type?: string;
  kind?: string;
  labels?: readonly string[];
  aliases?: readonly string[];
}

export interface DescribeVisiblePersonContext {
  entity?: VisiblePersonEntity;
  facts?: readonly string[];
  structuredCues?: readonly string[];
}

/** Accept only an explicitly player-visible person projection, never a full session. */
export function describeVisiblePerson(
  person:
    | {
        id: string;
        name: string;
        aliases?: readonly string[];
        sourceRecordId?: string;
      }
    | undefined,
  theme: string | undefined,
  context?: DescribeVisiblePersonContext,
):
  | (ArtworkCues & { subject: { kind: "entity" | "person"; id: string } })
  | null {
  if (!person?.id) return null;
  const fields = projectPersonVisualCues({
    structuredCues: context?.structuredCues,
    labels: [
      context?.entity?.kind,
      context?.entity?.type,
      ...(context?.entity?.labels ?? []),
    ].filter((label): label is string => Boolean(label)),
    names: [
      person.name,
      ...(person.aliases ?? []),
      context?.entity?.title,
      ...(context?.entity?.aliases ?? []),
    ],
    facts: context?.facts,
  });
  return {
    subject: person.sourceRecordId
      ? { kind: "entity", id: person.sourceRecordId }
      : { kind: "person", id: person.id },
    type: "npc",
    genre: artworkGenreForTheme(theme),
    ...projectedFields(fields),
    ...(hasUnmappedPersonCue(context?.structuredCues ?? [])
      ? { hasUnmappedPersonCue: true }
      : {}),
  };
}
