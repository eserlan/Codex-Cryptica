import {
  BUNDLED_ARTWORK_VOCABULARY,
  compileArtworkVocabulary,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  setActiveArtworkVocabulary,
  type ArtworkVocabulary,
  type ArtworkVocabularyDocument,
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
  maxCacheAgeMs: number;
  now: () => number;
  parse: (raw: unknown) => Promise<ParsedArtworkVocabulary>;
}

export interface ResolveOptions {
  /** Whether a release fits this build's catalogue. A false answer means bundled. */
  validate?: (vocabulary: ArtworkVocabulary) => boolean;
}

export const DEFAULT_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const CACHE_PREFIX = "codex-artwork-vocabulary:";

interface StoredVocabularyEnvelope {
  document: ArtworkVocabularyDocument;
  fetchedAt: number;
  etag?: string;
}

interface CachedVocabulary {
  document: ArtworkVocabularyDocument;
  vocabulary: ArtworkVocabulary;
  fetchedAt: number | undefined;
  etag: string;
}

type FetchSnapshotOutcome =
  | { kind: "remote"; vocabulary: ArtworkVocabulary }
  | { kind: "not-modified"; vocabulary: ArtworkVocabulary }
  | { kind: "not-found" }
  | { kind: "unavailable" };

function fallbackEtag(document: ArtworkVocabularyDocument): string {
  return `"${document.fingerprint}"`;
}

/**
 * Chooses the artwork vocabulary once per page load: a fresh cached snapshot,
 * else a revalidated/published one fetched within a short timeout, else the
 * bundled one. It never rejects and never swaps the vocabulary after it has
 * resolved, so matching, readiness and reports agree for the whole session.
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
      maxCacheAgeMs: deps.maxCacheAgeMs ?? DEFAULT_CACHE_MAX_AGE_MS,
      now: deps.now ?? (() => Date.now()),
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

  private isFresh(fetchedAt: number | undefined): boolean {
    if (typeof fetchedAt !== "number" || !Number.isFinite(fetchedAt)) {
      return false;
    }
    const age = this.deps.now() - fetchedAt;
    return age >= 0 && age < this.deps.maxCacheAgeMs;
  }

  private async choose(options: ResolveOptions): Promise<ResolvedVocabulary> {
    try {
      const cached = await this.readCache();
      if (cached && this.isFresh(cached.fetchedAt)) {
        // The next load benefits from a newer snapshot; this one keeps its own.
        void this.fetchSnapshot(cached).catch(() => {});
        return this.fits(cached.vocabulary, options)
          ? { source: "cached", vocabulary: cached.vocabulary }
          : this.bundled();
      }
      const outcome = await this.fetchSnapshot(cached);
      if (outcome.kind === "remote") {
        return this.fits(outcome.vocabulary, options)
          ? { source: "remote", vocabulary: outcome.vocabulary }
          : this.bundled();
      }
      if (outcome.kind === "not-modified") {
        return this.fits(outcome.vocabulary, options)
          ? { source: "cached", vocabulary: outcome.vocabulary }
          : this.bundled();
      }
      return this.bundled();
    } catch {
      return this.bundled();
    }
  }

  private cacheKey() {
    return CACHE_PREFIX + this.deps.envName();
  }

  private async decodeCachedValue(
    raw: unknown,
  ): Promise<CachedVocabulary | null> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (!("document" in raw)) {
      const parsed = await this.deps.parse(raw);
      return parsed.ok
        ? {
            document: parsed.document,
            vocabulary: compileArtworkVocabulary(parsed.document),
            fetchedAt: undefined,
            etag: fallbackEtag(parsed.document),
          }
        : null;
    }
    const envelope = raw as Record<string, unknown>;
    const parsed = await this.deps.parse(envelope.document);
    if (!parsed.ok) return null;
    const fetchedAt =
      typeof envelope.fetchedAt === "number" &&
      Number.isFinite(envelope.fetchedAt)
        ? envelope.fetchedAt
        : undefined;
    const rawEtag =
      typeof envelope.etag === "string" ? envelope.etag.trim() : "";
    return {
      document: parsed.document,
      vocabulary: compileArtworkVocabulary(parsed.document),
      fetchedAt,
      etag: rawEtag || fallbackEtag(parsed.document),
    };
  }

  private async readCache(): Promise<CachedVocabulary | null> {
    try {
      const text = this.deps.storage?.getItem(this.cacheKey());
      return text ? await this.decodeCachedValue(JSON.parse(text)) : null;
    } catch {
      return null;
    }
  }

  private persistEnvelope(
    document: ArtworkVocabularyDocument,
    etag: string | undefined,
  ) {
    const envelope: StoredVocabularyEnvelope = {
      document,
      fetchedAt: this.deps.now(),
      ...(etag ? { etag } : {}),
    };
    this.writeCache(JSON.stringify(envelope));
  }

  private async handleResponse(
    response: Response,
    cached: CachedVocabulary | null,
  ): Promise<FetchSnapshotOutcome> {
    if (response.status === 304) {
      if (!cached) return { kind: "unavailable" };
      const etag = response.headers.get("ETag")?.trim() || cached.etag;
      this.persistEnvelope(cached.document, etag);
      return { kind: "not-modified", vocabulary: cached.vocabulary };
    }
    if (response.status === 404) {
      this.writeCache(null);
      return { kind: "not-found" };
    }
    if (!response.ok) return { kind: "unavailable" };
    const parsed = await this.deps.parse((await response.json()) as unknown);
    if (!parsed.ok) return { kind: "unavailable" };
    const etag =
      response.headers.get("ETag")?.trim() || fallbackEtag(parsed.document);
    this.persistEnvelope(parsed.document, etag);
    return {
      kind: "remote",
      vocabulary: compileArtworkVocabulary(parsed.document),
    };
  }

  /** Fetches or revalidates the active snapshot within `timeoutMs`. */
  private async fetchSnapshot(
    cached: CachedVocabulary | null,
  ): Promise<FetchSnapshotOutcome> {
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
          ...(cached ? { headers: { "If-None-Match": cached.etag } } : {}),
        },
      );
      return await this.handleResponse(response, cached);
    } catch {
      return { kind: "unavailable" };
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
