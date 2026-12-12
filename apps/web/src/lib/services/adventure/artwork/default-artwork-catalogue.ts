import { ArtworkCatalogueService } from "./catalogue-service";
import { artworkVocabularyLoader } from "./artwork-vocabulary-loader";

/**
 * Metadata is loaded only when the flagged Adventure artwork view is used. The
 * vocabulary is chosen first, so the catalogue is always parsed against the
 * vocabulary that stays active for the whole page load.
 */
export const defaultArtworkCatalogue = new ArtworkCatalogueService(async () => {
  await artworkVocabularyLoader.resolve();
  const { seedArtwork } = await import("@codex/adventure-artwork-engine/seed");
  return seedArtwork;
});
