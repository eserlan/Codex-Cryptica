import {
  effectiveArtworkAssets,
  fitsCatalogue,
} from "@codex/adventure-artwork-engine/vocabulary";
import { ArtworkCatalogueService } from "./catalogue-service";
import { artworkVocabularyLoader } from "./artwork-vocabulary-loader";

/**
 * Metadata is loaded only when the flagged Adventure artwork view is used. The
 * vocabulary is chosen first, and only if the seed plus its tag overrides is a
 * valid catalogue, so the catalogue is always parsed against the vocabulary
 * that stays active for the whole page load. Otherwise it is the bundled pair.
 */
export const defaultArtworkCatalogue = new ArtworkCatalogueService(async () => {
  const { seedArtwork } = await import("@codex/adventure-artwork-engine/seed");
  const { vocabulary } = await artworkVocabularyLoader.resolve({
    validate: (candidate) => fitsCatalogue(seedArtwork, candidate),
  });
  return vocabulary.catalogue !== null
    ? {
        assets: effectiveArtworkAssets(seedArtwork, vocabulary),
        catalogueVersion: vocabulary.fingerprint,
      }
    : {
        assets: effectiveArtworkAssets(seedArtwork, vocabulary),
        fingerprintAssets: seedArtwork,
      };
});
