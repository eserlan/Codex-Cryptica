import {
  parseCatalogue,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  readyArtworkCatalogue,
  type ArtworkCatalogueReadiness,
} from "@codex/adventure-artwork-engine/demand";
import {
  getBundledArtworkVocabulary,
  withArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";

/**
 * What a loader may return. A bare array is the catalogue itself. An object
 * names the effective assets (the seed with a release's tag overrides) and the
 * seed they came from, which is what `catalogueVersion` hashes.
 */
interface LoadedCatalogue {
  assets: unknown;
  fingerprintAssets: unknown;
}

const isLoaded = (raw: unknown): raw is LoadedCatalogue =>
  !!raw &&
  typeof raw === "object" &&
  !Array.isArray(raw) &&
  "assets" in raw &&
  "fingerprintAssets" in raw;

/** Lazily loads reviewed metadata; invalid or unavailable data is retryable. */
export class ArtworkCatalogueService {
  private cached: readonly ArtworkAsset[] | null = null;
  private fingerprint: readonly ArtworkAsset[] | null = null;
  private inFlight: Promise<readonly ArtworkAsset[] | null> | null = null;
  constructor(private readonly loadMetadata: () => Promise<unknown>) {}
  peek(): readonly ArtworkAsset[] | null {
    return this.cached;
  }
  get(): Promise<readonly ArtworkAsset[] | null> {
    if (this.cached) return Promise.resolve(this.cached);
    if (!this.inFlight) {
      this.inFlight = Promise.resolve()
        .then(() => this.loadMetadata())
        .then((raw) => {
          const loaded = isLoaded(raw)
            ? raw
            : { assets: raw, fingerprintAssets: undefined };
          const parsed = parseCatalogue(loaded.assets);
          // The version hashes the seed as the bundled vocabulary reads it, so
          // release tags can never change the pair production released.
          this.fingerprint =
            loaded.fingerprintAssets === undefined
              ? parsed
              : withArtworkVocabulary(getBundledArtworkVocabulary(), () =>
                  parseCatalogue(loaded.fingerprintAssets),
                );
          this.cached = parsed;
          return parsed;
        })
        .catch(() => null)
        .finally(() => {
          this.inFlight = null;
        });
    }
    return this.inFlight;
  }
  /** The catalogue's readiness: the effective assets, the seed's version. */
  async readiness(): Promise<ArtworkCatalogueReadiness | null> {
    const assets = await this.get();
    if (!assets) return null;
    return readyArtworkCatalogue(assets, undefined, this.fingerprint ?? assets);
  }
}
