import {
  parseArtworkAliases,
  parseCatalogueResilient,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";

export interface ResolvedCatalogue {
  source: "remote" | "seed";
  assets: readonly ArtworkAsset[];
  aliases?: Readonly<Record<string, string>>;
}

export interface ArtworkCatalogueLoaderDeps {
  fetchFn: typeof fetch;
  url: () => string;
  timeoutMs: number;
}

const DEFAULT_CATALOGUE_TIMEOUT_MS = 2500;

async function loadSeedAssets(): Promise<readonly ArtworkAsset[]> {
  const { seedArtwork } = await import("@codex/adventure-artwork-engine/seed");
  return seedArtwork;
}

/**
 * Loads the active approved artwork catalogue from `GET /api/artwork-catalogue`
 * once per page load (2.5s timeout, no credentials or referrer), falling back
 * to bundled `seedArtwork` when offline, slow, or invalid.
 */
export class ArtworkCatalogueLoader {
  private resolved: Promise<ResolvedCatalogue> | null = null;
  private readonly deps: ArtworkCatalogueLoaderDeps;

  constructor(deps: Partial<ArtworkCatalogueLoaderDeps> = {}) {
    this.deps = {
      fetchFn: deps.fetchFn ?? ((input, init) => globalThis.fetch(input, init)),
      url: deps.url ?? (() => resolveOracleProxyUrl()),
      timeoutMs: deps.timeoutMs ?? DEFAULT_CATALOGUE_TIMEOUT_MS,
    };
  }

  resolve(): Promise<ResolvedCatalogue> {
    if (!this.resolved) {
      this.resolved = this.load().catch(async () => ({
        source: "seed" as const,
        assets: await loadSeedAssets(),
      }));
    }
    return this.resolved;
  }

  private async load(): Promise<ResolvedCatalogue> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.deps.timeoutMs);
    try {
      const base = this.deps.url().replace(/\/+$/, "");
      const response = await this.deps.fetchFn(
        `${base}/api/artwork-catalogue`,
        {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        },
      );
      if (!response.ok) {
        return { source: "seed", assets: await loadSeedAssets() };
      }
      const payload = (await response.json()) as
        | { assets?: unknown; aliases?: unknown }
        | unknown[]
        | null;
      const rawAssets = Array.isArray(payload) ? payload : payload?.assets;
      const { assets } = parseCatalogueResilient(rawAssets);
      if (assets.length === 0) {
        return { source: "seed", assets: await loadSeedAssets() };
      }
      const aliases = Array.isArray(payload)
        ? {}
        : parseArtworkAliases(payload?.aliases);
      return Object.keys(aliases).length > 0
        ? { source: "remote", assets, aliases }
        : { source: "remote", assets };
    } catch {
      return { source: "seed", assets: await loadSeedAssets() };
    } finally {
      clearTimeout(timer);
    }
  }
}

export const artworkCatalogueLoader = new ArtworkCatalogueLoader();
