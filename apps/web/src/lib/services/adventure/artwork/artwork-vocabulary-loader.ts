import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  setActiveArtworkVocabulary,
  type ArtworkVocabulary,
  type ParsedArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import { IS_STAGING } from "#lib/config/index.js";
import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";
import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";

export interface ResolvedVocabulary {
  source: "remote" | "cached" | "bundled";
  vocabulary: ArtworkVocabulary;
}

export interface ArtworkVocabularyLoaderDeps {
  fetchFn: typeof fetch;
  storage: StorageLike | null;
  url: () => string;
  envName: () => "staging" | "prod";
  timeoutMs: number;
  parse: (raw: unknown) => Promise<ParsedArtworkVocabulary>;
}

export interface ResolveOptions {
  /** Whether a release fits this build's catalogue. A false answer means bundled. */
  validate?: (vocabulary: ArtworkVocabulary) => boolean;
}

const CACHE_PREFIX = "codex-artwork-vocabulary:";

/**
 * Chooses the artwork vocabulary once per page load: a valid cached snapshot,
 * else a published one fetched within a short timeout, else the bundled one.
 * It never rejects and never swaps the vocabulary after it has resolved, so
 * matching, readiness and reports agree for the whole session.
 */
export class ArtworkVocabularyLoader {
  private resolved: Promise<ResolvedVocabulary> | null = null;
  private readonly deps: ArtworkVocabularyLoaderDeps;

  constructor(deps: Partial<ArtworkVocabularyLoaderDeps> = {}) {
    this.deps = {
      fetchFn: deps.fetchFn ?? ((input, init) => globalThis.fetch(input, init)),
      storage: deps.storage !== undefined ? deps.storage : browserStorage,
      url: deps.url ?? (() => resolveOracleProxyUrl()),
      envName: deps.envName ?? (() => (IS_STAGING ? "staging" : "prod")),
      timeoutMs: deps.timeoutMs ?? 1500,
      parse:
        deps.parse ??
        ((raw) =>
          parseArtworkVocabulary(raw, {
            baseline: BUNDLED_ARTWORK_VOCABULARY,
          })),
    };
  }

  resolve(options: ResolveOptions = {}): Promise<ResolvedVocabulary> {
    this.resolved ??= this.choose(options).then((result) => {
      setActiveArtworkVocabulary(result.vocabulary);
      return result;
    });
    return this.resolved;
  }

  private bundled(): ResolvedVocabulary {
    return { source: "bundled", vocabulary: getBundledArtworkVocabulary() };
  }

  /** A release that does not fit this build is not used, and not discarded. */
  private fits(
    vocabulary: ArtworkVocabulary,
    { validate }: ResolveOptions,
  ): boolean {
    try {
      return validate ? validate(vocabulary) : true;
    } catch {
      return false;
    }
  }

  private async choose(options: ResolveOptions): Promise<ResolvedVocabulary> {
    try {
      const cached = await this.readCache();
      if (cached) {
        // The next load benefits from a newer snapshot; this one keeps its own.
        void this.fetchSnapshot().catch(() => {});
        return this.fits(cached, options)
          ? { source: "cached", vocabulary: cached }
          : this.bundled();
      }
      const fetched = await this.fetchSnapshot();
      return fetched && this.fits(fetched, options)
        ? { source: "remote", vocabulary: fetched }
        : this.bundled();
    } catch {
      return this.bundled();
    }
  }

  private cacheKey() {
    return CACHE_PREFIX + this.deps.envName();
  }

  private async readCache(): Promise<ArtworkVocabulary | null> {
    try {
      const text = this.deps.storage?.getItem(this.cacheKey());
      if (!text) return null;
      const parsed = await this.deps.parse(JSON.parse(text));
      return parsed.ok ? compileArtworkVocabulary(parsed.document) : null;
    } catch {
      return null;
    }
  }

  /** A valid published snapshot (also cached), or null. A 404 clears the cache. */
  private async fetchSnapshot(): Promise<ArtworkVocabulary | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.deps.timeoutMs);
    try {
      const base = this.deps.url().replace(/\/+$/, "");
      const response = await this.deps.fetchFn(
        `${base}/api/artwork-vocabulary?env=${this.deps.envName()}`,
        {
          signal: controller.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
        },
      );
      if (response.status === 404) {
        this.writeCache(null);
        return null;
      }
      if (!response.ok) return null;
      const raw: unknown = await response.json();
      const parsed = await this.deps.parse(raw);
      if (!parsed.ok) return null;
      this.writeCache(JSON.stringify(parsed.document));
      return compileArtworkVocabulary(parsed.document);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private writeCache(value: string | null) {
    try {
      if (value === null) this.deps.storage?.removeItem(this.cacheKey());
      else this.deps.storage?.setItem(this.cacheKey(), value);
    } catch {
      /* A full or blocked store only costs the next load a fetch. */
    }
  }
}

export const artworkVocabularyLoader = new ArtworkVocabularyLoader();
