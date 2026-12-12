import { seedArtwork } from "../src/catalogue/seed";
import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  computeArtworkVocabularyFingerprint,
  type ArtworkAssetTagOverride,
  type ArtworkVocabularyDocumentV2,
  type ArtworkVocabularyEntry,
} from "../src/vocabulary";

const SCARRED: ArtworkVocabularyEntry = {
  word: "scarred",
  facets: ["feature"],
  synonyms: ["scar-faced"],
};

/** The seed's tags for an asset, as an override that adds nothing. */
export function tagsOf(
  id: string,
  change: (tags: ArtworkAssetTagOverride) => void = () => undefined,
): ArtworkAssetTagOverride {
  const a = seedArtwork.find((asset) => asset.id === id)!;
  const tags: ArtworkAssetTagOverride = {
    id: a.id,
    version: a.version,
    primaryCues: [...a.primaryCues],
    settingCues: [...a.settingCues],
    moodCues: [...a.moodCues],
    timeCues: [...a.timeCues],
    excludes: [...a.excludes],
    ...(a.demographicCues ? { demographicCues: [...a.demographicCues] } : {}),
  };
  change(tags);
  return tags;
}

/** A signed v2 release built from the bundled entries. */
export async function release(
  change: (doc: ArtworkVocabularyDocumentV2) => void = () => undefined,
): Promise<ArtworkVocabularyDocumentV2> {
  const doc: ArtworkVocabularyDocumentV2 = {
    kind: BUNDLED_ARTWORK_VOCABULARY.kind,
    schemaVersion: 2,
    label: "admin-r1",
    fingerprint: "0".repeat(64),
    entries: structuredClone(BUNDLED_ARTWORK_VOCABULARY.entries),
    retired: [],
    assetTags: [],
  };
  change(doc);
  doc.fingerprint = await computeArtworkVocabularyFingerprint(doc);
  return doc;
}

export const scarredRelease = (tagged: string[] = ["npc-fantasy-guard-03"]) =>
  release((doc) => {
    doc.entries.push(structuredClone(SCARRED));
    doc.assetTags = tagged.map((id) =>
      tagsOf(id, (tags) => {
        tags.featureCues = ["scarred"];
      }),
    );
  });

export const compiled = (doc: ArtworkVocabularyDocumentV2) =>
  compileArtworkVocabulary(doc);
