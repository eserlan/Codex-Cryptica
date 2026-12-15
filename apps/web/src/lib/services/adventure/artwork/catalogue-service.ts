import {
  buildArtworkCatalogueReadiness,
  parseArtworkAliases,
  parseCatalogue,
  type ArtworkAsset,
  type ReadyArtworkCatalogue,
} from "@codex/adventure-artwork-engine";

export type ArtworkCatalogueReadiness =
  | ReadyArtworkCatalogue
  | { status: "loading" | "failed" | "disabled" };

interface LoadedCatalogue {
  assets: unknown;
  fingerprintAssets?: unknown;
  catalogueVersion?: string;
  aliases?: unknown;
}

const isLoaded = (raw: unknown): raw is LoadedCatalogue =>
  !!raw && typeof raw === "object" && !Array.isArray(raw) && "assets" in raw;

/** Lazily loads reviewed metadata; invalid or unavailable data is retryable. */
export class ArtworkCatalogueService {
  private cached: readonly ArtworkAsset[] | null = null;
  private cachedAliases: Readonly<Record<string, string>> | null = null;
  private fingerprint: readonly ArtworkAsset[] | null = null;
  private catalogueVersionOverride: string | undefined = undefined;
  private inFlight: Promise<readonly ArtworkAsset[] | null> | null = null;
  constructor(private readonly loadMetadata: () => Promise<unknown>) {}

  peek(): readonly ArtworkAsset[] | null {
    return this.cached;
  }

  peekAliases(): Readonly<Record<string, string>> | null {
    return this.cachedAliases;
  }

  async getAliases(): Promise<Readonly<Record<string, string>>> {
    await this.get();
    return this.cachedAliases ?? {};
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
          const aliases = isLoaded(raw) ? parseArtworkAliases(raw.aliases) : {};
          this.catalogueVersionOverride =
            typeof loaded.catalogueVersion === "string" &&
            loaded.catalogueVersion.trim()
              ? loaded.catalogueVersion.trim()
              : undefined;
          this.fingerprint =
            loaded.fingerprintAssets === undefined
              ? parsed
              : parseCatalogue(loaded.fingerprintAssets);
          this.cachedAliases = aliases;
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

  /** The catalogue's readiness: active assets and deterministic catalogue digest. */
  async readiness(): Promise<ArtworkCatalogueReadiness | null> {
    const assets = await this.get();
    if (!assets) return null;
    return buildArtworkCatalogueReadiness(assets, {
      fingerprintAssets: this.fingerprint ?? assets,
      catalogueVersion: this.catalogueVersionOverride,
      aliases: this.cachedAliases ?? {},
    });
  }
}
