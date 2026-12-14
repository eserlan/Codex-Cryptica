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
 * names the effective assets and either the seed they came from (`#5923`) or
 * an explicit `catalogueVersion` (`#5924` full-catalogue releases).
 */
interface LoadedCatalogue {
  assets: unknown;
  fingerprintAssets?: unknown;
  catalogueVersion?: string;
}

const isLoaded = (raw: unknown): raw is LoadedCatalogue =>
  !!raw &&
  typeof raw === "object" &&
  !Array.isArray(raw) &&
  "assets" in raw &&
  ("fingerprintAssets" in raw || "catalogueVersion" in raw);

/** Lazily loads reviewed metadata; invalid or unavailable data is retryable. */
export class ArtworkCatalogueService {
  private cached: readonly ArtworkAsset[] | null = null;
  private fingerprint: readonly ArtworkAsset[] | null = null;
  private catalogueVersionOverride: string | undefined = undefined;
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
          this.catalogueVersionOverride =
            typeof loaded.catalogueVersion === "string" &&
            loaded.catalogueVersion.trim()
              ? loaded.catalogueVersion.trim()
              : undefined;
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
  /** The catalogue's readiness: the effective assets, and the active catalogue version. */
  async readiness(): Promise<ArtworkCatalogueReadiness | null> {
    const assets = await this.get();
    if (!assets) return null;
    return readyArtworkCatalogue(
      assets,
      undefined,
      this.fingerprint ?? assets,
      this.catalogueVersionOverride,
    );
  }
}
