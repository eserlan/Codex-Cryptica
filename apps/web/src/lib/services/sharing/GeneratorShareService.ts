import {
  PublicShareGalleryResponseSchema,
  PublicShareGeneratorCountsResponseSchema,
  type GeneratorShare,
  type GeneratorShareCreate,
  type GeneratorShareVisibilityResponse,
  type PublicShareGalleryResponse,
} from "schema";
import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";
import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";
import { buildAbsoluteUrl } from "#lib/seo/site.js";

const MANAGEMENT_TOKENS_KEY = "codex_generator_share_management_tokens";

export type GeneratorShareCreateInput = GeneratorShareCreate;

export interface PublicShareGalleryFilters {
  generatorId?: string;
  theme?: string;
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface CreatedGeneratorShare {
  share: GeneratorShare;
  managementToken: string;
  url: string;
}

export interface GeneratorShareServiceDeps {
  fetch?: typeof fetch;
  baseUrl?: string;
  storage?: StorageLike;
}

type StoredTokens = Record<string, string>;

function readTokens(storage: StorageLike): StoredTokens {
  try {
    const value = storage.getItem(MANAGEMENT_TOKENS_KEY);
    if (!value) return {};
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeTokens(storage: StorageLike, tokens: StoredTokens): boolean {
  try {
    const serialised = JSON.stringify(tokens);
    storage.setItem(MANAGEMENT_TOKENS_KEY, serialised);
    return storage.getItem(MANAGEMENT_TOKENS_KEY) === serialised;
  } catch {
    return false;
  }
}

export class GeneratorShareService {
  private readonly fetcher: typeof fetch;
  private readonly storage: StorageLike;
  private readonly baseUrl: string;

  constructor(deps: GeneratorShareServiceDeps = {}) {
    this.fetcher = deps.fetch ?? fetch;
    this.storage = deps.storage ?? browserStorage;
    this.baseUrl = deps.baseUrl ?? resolveOracleProxyUrl();
  }

  async create(
    input: GeneratorShareCreateInput,
  ): Promise<CreatedGeneratorShare> {
    const response = await this.fetcher(
      `${this.baseUrl}/api/generator-shares`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(
        detail?.error?.message || "Could not create a share link.",
      );
    }

    const result = (await response.json()) as {
      share: GeneratorShare;
      managementToken: string;
    };
    const tokens = readTokens(this.storage);
    tokens[result.share.shareId] = result.managementToken;
    if (!writeTokens(this.storage, tokens)) {
      try {
        await this.deleteWithToken(
          result.share.shareId,
          result.managementToken,
        );
      } catch (cleanupError) {
        console.warn(
          "[GeneratorShareService] Failed to clean up an unmanaged share",
          cleanupError,
        );
      }
      throw new Error(
        "Could not store the share management token; the share was not created.",
      );
    }

    return {
      ...result,
      url: buildAbsoluteUrl(`/share/${result.share.shareId}`),
    };
  }

  async get(
    shareId: string,
    options?: { preview?: boolean },
  ): Promise<GeneratorShare | null> {
    const query = options?.preview ? "?preview=1" : "";
    const response = await this.fetcher(
      `${this.baseUrl}/api/generator-shares/${encodeURIComponent(shareId)}${query}`,
    );
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Could not load this shared result.");
    return (await response.json()) as GeneratorShare;
  }

  async updateVisibility(
    shareId: string,
    isPublic: boolean,
  ): Promise<GeneratorShareVisibilityResponse> {
    const token = readTokens(this.storage)[shareId];
    if (!token) {
      throw new Error("This share cannot be updated on this device.");
    }
    const response = await this.fetcher(
      `${this.baseUrl}/api/generator-shares/${encodeURIComponent(shareId)}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isPublic }),
      },
    );
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(
        detail?.error?.message || "Could not update share visibility.",
      );
    }
    return (await response.json()) as GeneratorShareVisibilityResponse;
  }

  async listPublic(
    filters: PublicShareGalleryFilters = {},
  ): Promise<PublicShareGalleryResponse> {
    const params = new URLSearchParams();
    if (filters.generatorId?.trim()) {
      params.set("generatorId", filters.generatorId.trim());
    }
    if (filters.theme?.trim()) {
      params.set("theme", filters.theme.trim());
    }
    if (filters.q?.trim()) {
      params.set("q", filters.q.trim());
    }
    if (filters.cursor?.trim()) {
      params.set("cursor", filters.cursor.trim());
    }
    if (filters.limit !== undefined) {
      params.set("limit", String(filters.limit));
    }
    const query = params.toString();
    const response = await this.fetcher(
      `${this.baseUrl}/api/generator-shares/public${query ? `?${query}` : ""}`,
    );
    if (!response.ok) {
      throw new Error("Could not load shared results.");
    }
    return PublicShareGalleryResponseSchema.parse(await response.json());
  }

  async getPublicGeneratorCounts(): Promise<Record<string, number>> {
    const response = await this.fetcher(
      `${this.baseUrl}/api/generator-shares/public/counts`,
    );
    if (!response.ok) {
      throw new Error("Could not load public share counts.");
    }
    return PublicShareGeneratorCountsResponseSchema.parse(await response.json())
      .counts;
  }

  async revoke(shareId: string): Promise<void> {
    const token = readTokens(this.storage)[shareId];
    if (!token) throw new Error("This share cannot be revoked on this device.");
    await this.deleteWithToken(shareId, token);
    const tokens = readTokens(this.storage);
    delete tokens[shareId];
    writeTokens(this.storage, tokens);
  }

  private async deleteWithToken(shareId: string, token: string): Promise<void> {
    const response = await this.fetcher(
      `${this.baseUrl}/api/generator-shares/${encodeURIComponent(shareId)}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) throw new Error("Could not revoke this share link.");
  }

  hasManagementToken(shareId: string): boolean {
    return Boolean(readTokens(this.storage)[shareId]);
  }
}

export const generatorShareService = new GeneratorShareService();

export interface PublicShareCountsCacheOptions {
  ttlMs?: number;
  errorTtlMs?: number;
  now?: () => number;
}

/**
 * Session-scoped in-memory cache for public generator share counts with
 * in-flight deduplication and short failure backoff.
 */
export function createPublicShareCountsCache(
  service: Pick<GeneratorShareService, "getPublicGeneratorCounts">,
  options: PublicShareCountsCacheOptions = {},
) {
  const ttlMs = options.ttlMs ?? 300_000;
  const errorTtlMs = options.errorTtlMs ?? 60_000;
  const now = options.now ?? Date.now;

  let cachedCounts: Record<string, number> | null = null;
  let expiresAt = 0;
  let inFlight: Promise<Record<string, number>> | null = null;

  return {
    get(): Promise<Record<string, number>> {
      const currentTime = now();
      if (cachedCounts !== null && currentTime < expiresAt) {
        return Promise.resolve(cachedCounts);
      }
      if (inFlight) {
        return inFlight;
      }

      let fetchPromise: Promise<Record<string, number>>;
      try {
        fetchPromise = service.getPublicGeneratorCounts();
      } catch (error) {
        fetchPromise = Promise.reject(error);
      }

      const requestPromise = fetchPromise
        .then((counts) => {
          cachedCounts = counts;
          expiresAt = now() + ttlMs;
          return counts;
        })
        .catch(() => {
          const fallback: Record<string, number> = {};
          cachedCounts = fallback;
          expiresAt = now() + errorTtlMs;
          return fallback;
        })
        .finally(() => {
          if (inFlight === requestPromise) {
            inFlight = null;
          }
        });

      inFlight = requestPromise;
      return requestPromise;
    },
  };
}

export const publicShareCountsCache = createPublicShareCountsCache(
  generatorShareService,
);
