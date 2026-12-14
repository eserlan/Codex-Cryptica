import type { ArtworkAsset } from "../catalogue";
import {
  ARTWORK_VOCABULARY_FACETS,
  type ArtworkAssetTagOverride,
  CREATURE_VOCABULARY_FACETS,
  type ArtworkVocabularyDocument,
  type ArtworkVocabularyFacet,
} from "./schema";

export interface ArtworkVocabulary {
  readonly label: string;
  readonly fingerprint: string;
  /** True only for the document shipped in the code. */
  readonly bundled: boolean;
  /** Every non-creature word in document order (the old `ARTWORK_CUES`). */
  readonly words: readonly string[];
  readonly facets: Readonly<
    Record<ArtworkVocabularyFacet, ReadonlySet<string>>
  >;
  readonly sets: {
    readonly artwork: ReadonlySet<string>;
    readonly person: ReadonlySet<string>;
    readonly time: ReadonlySet<string>;
    readonly demographic: ReadonlySet<string>;
    readonly creatureAnchor: ReadonlySet<string>;
    readonly creature: ReadonlySet<string>;
  };
  /** Tag overrides by `id@version`. Empty unless the document is a release. */
  readonly assetTags: ReadonlyMap<string, ArtworkAssetTagOverride>;
  /**
   * Catalogue entries the release adds to the seed, unparsed. Read them only
   * through `effectiveArtworkAssets` after `fitsCatalogue` accepted the release.
   */
  readonly assets: readonly ArtworkAsset[];
  /**
   * Complete catalogue shipped by a `#5924` release, unparsed, or `null` for
   * bundled / `#5923` delta releases.
   */
  readonly catalogue: readonly ArtworkAsset[] | null;
  /** Words a release removed on purpose. */
  readonly retired: ReadonlySet<string>;
  readonly artworkSynonyms: ReadonlyMap<string, string>;
  readonly creatureAliases: ReadonlyMap<string, string>;
  /** Matches multi-word synonyms in visible text, longest first. */
  readonly phrasePattern: RegExp;
  /** The facet lists the NPC prompt is built from. */
  readonly promptFacets: {
    readonly ancestry: readonly string[];
    readonly role: readonly string[];
    readonly presentation: readonly string[];
    readonly age: readonly string[];
    readonly place: readonly string[];
    readonly scene: readonly string[];
    readonly mood: readonly string[];
    readonly lighting: readonly string[];
    readonly weather: readonly string[];
    readonly time: readonly string[];
    readonly feature: readonly string[];
  };
  readonly creatureFacets: {
    readonly species: readonly string[];
    readonly family: readonly string[];
    readonly size: readonly string[];
    readonly form: readonly string[];
  };
}

const union = (...sets: ReadonlySet<string>[]): ReadonlySet<string> =>
  new Set(sets.flatMap((s) => [...s]));

/** Pure and synchronous: the matcher helpers read the result on every call. */
export function compileArtworkVocabulary(
  doc: ArtworkVocabularyDocument,
  options: { bundled?: boolean } = {},
): ArtworkVocabulary {
  const creatureFacets = CREATURE_VOCABULARY_FACETS as readonly string[];
  const isCreature = (facets: readonly string[]) =>
    facets.some((f) => creatureFacets.includes(f));
  const facets = Object.fromEntries(
    ARTWORK_VOCABULARY_FACETS.map((facet) => [facet, new Set<string>()]),
  ) as Record<ArtworkVocabularyFacet, Set<string>>;
  const lists = Object.fromEntries(
    ARTWORK_VOCABULARY_FACETS.map((facet) => [facet, [] as string[]]),
  ) as Record<ArtworkVocabularyFacet, string[]>;
  for (const entry of doc.entries)
    for (const facet of entry.facets) {
      facets[facet].add(entry.word);
      lists[facet].push(entry.word);
    }
  const artworkEntries = doc.entries.filter((e) => !isCreature(e.facets));
  const creatureEntries = doc.entries.filter((e) => isCreature(e.facets));
  const words = artworkEntries.map((e) => e.word);
  const artworkSynonyms = new Map(
    artworkEntries.flatMap((e) => e.synonyms.map((s) => [s, e.word] as const)),
  );
  const creatureAliases = new Map(
    creatureEntries.flatMap((e) => e.synonyms.map((s) => [s, e.word] as const)),
  );
  const person = union(
    facets.ancestry,
    facets["specific-role"],
    facets["generic-role"],
  );
  const time = union(
    facets.daypart,
    facets.weather,
    facets.season,
    facets.lighting,
  );
  const pick = (test: (word: string) => boolean) => words.filter(test);
  const transient = (w: string) => facets.mood.has(w) || time.has(w);
  const phrasePattern = new RegExp(
    `(?<![a-z-])(?:${[...artworkSynonyms.keys()]
      .filter((key) => /[\s-]/.test(key))
      .sort((a, b) => b.length - a.length)
      .map((key) => key.replace(/[\s-]+/g, "[\\s-]+"))
      .join("|")})(?![a-z-])`,
    "g",
  );
  return Object.freeze({
    label: doc.label,
    fingerprint: doc.fingerprint,
    bundled: options.bundled === true,
    words,
    facets,
    sets: {
      artwork: new Set(words),
      person,
      time,
      demographic: union(facets.gender, facets.age),
      creatureAnchor: union(
        facets["creature-species"],
        facets["creature-family"],
      ),
      creature: union(
        facets["creature-species"],
        facets["creature-family"],
        facets["creature-size"],
        facets["creature-form"],
      ),
    },
    assetTags: new Map(
      (doc.schemaVersion === 2 ? doc.assetTags : []).map(
        (tags) => [`${tags.id}@${tags.version}`, tags] as const,
      ),
    ),
    assets: Object.freeze(
      doc.schemaVersion === 2
        ? ([...(doc.assets ?? [])] as unknown as ArtworkAsset[])
        : [],
    ),
    catalogue:
      doc.schemaVersion === 2 && doc.catalogue !== undefined
        ? Object.freeze([...(doc.catalogue as unknown as ArtworkAsset[])])
        : null,
    retired: new Set(doc.schemaVersion === 2 ? doc.retired : []),
    artworkSynonyms,
    creatureAliases,
    phrasePattern,
    promptFacets: {
      ancestry: pick((w) => facets.ancestry.has(w)),
      role: pick((w) => person.has(w) && !facets.ancestry.has(w)),
      presentation: pick((w) => facets.gender.has(w)),
      age: pick((w) => facets.age.has(w)),
      place: pick((w) => facets.setting.has(w) && !transient(w)),
      scene: pick((w) => facets.scene.has(w)),
      mood: pick((w) => facets.mood.has(w)),
      lighting: pick((w) => facets.lighting.has(w)),
      weather: pick((w) => facets.weather.has(w)),
      time: pick((w) => facets.daypart.has(w) || facets.season.has(w)),
      feature: pick((w) => facets.feature.has(w)),
    },
    creatureFacets: {
      species: lists["creature-species"],
      family: lists["creature-family"],
      size: lists["creature-size"],
      form: lists["creature-form"],
    },
  });
}
