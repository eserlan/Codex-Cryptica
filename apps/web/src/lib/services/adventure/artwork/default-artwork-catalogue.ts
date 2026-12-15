import { ArtworkCatalogueService } from "./catalogue-service";
import { artworkCatalogueLoader } from "./artwork-catalogue-loader";

/**
 * Metadata is loaded only when the flagged Adventure artwork view or public
 * generator artwork resolves. It fetches `GET /api/artwork-catalogue` once per
 * page load with automatic offline fallback to `seedArtwork`.
 */
export const defaultArtworkCatalogue = new ArtworkCatalogueService(async () => {
  const { assets, aliases } = await artworkCatalogueLoader.resolve();
  return {
    assets,
    ...(aliases ? { aliases } : {}),
  };
});
