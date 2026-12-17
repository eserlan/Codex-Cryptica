import { getAnswerSummary } from "#lib/content/answers/metadata-registry.js";
import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";
import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";
import {
  ShareModerationStatusSchema,
  type GeneratorShare,
  type GeneratorShareVisibilityResponse,
  type ShareModerationStatus,
} from "schema";
import {
  browserStorage,
  systemClock,
  type StorageLike,
  type Clock,
} from "#lib/utils/runtime-deps.js";
import { buildAbsoluteUrl } from "#lib/seo/site.js";
import type { LikedAnswerItem, SharedGeneratorItem } from "./types";

export const ANSWER_FEEDBACK_PREFIX = "codex_answer_feedback_";
export const LOCAL_SHARES_KEY = "codex_local_generator_shares";
export const MANAGEMENT_TOKENS_KEY = "codex_generator_share_management_tokens";

const CATEGORY_LABELS: Record<string, string> = {
  "getting-started": "Getting Started",
  "session-prep": "Session Prep",
  "adventure-design": "Adventure Design",
  "running-the-game": "Running at the Table",
  worldbuilding: "Worldbuilding",
  "campaign-notes": "Campaign Notes",
};

export interface MyStuffServiceDeps {
  clock?: Clock;
  storage?: StorageLike;
  getAnswerFn?: typeof getAnswerSummary;
  fetch?: typeof fetch;
  baseUrl?: string;
}

function getAllStorageKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  if (typeof storage.length === "number" && typeof storage.key === "function") {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k) keys.push(k);
    }
    return keys;
  }
  if (typeof (storage as any).keys === "function") {
    return (storage as any).keys();
  }
  return [];
}

function readTrimmedString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function readStoredShareUrl(url: unknown, shareId: string): string {
  return typeof url === "string" && /^https?:\/\//i.test(url)
    ? url
    : buildAbsoluteUrl(`/share/${encodeURIComponent(shareId)}`);
}

function resolveDescriptiveMetadataFlag(
  record: Record<string, unknown>,
  generatorTitle: string | undefined,
): boolean {
  if (record.hasDescriptiveMetadata === false) return false;
  const hasTitle = Boolean(readTrimmedString(record.title));
  const hasGenerator =
    Boolean(generatorTitle) || Boolean(readTrimmedString(record.generatorId));
  return hasTitle && hasGenerator;
}

function readStoredShareVisibility(
  record: Record<string, unknown>,
): Pick<SharedGeneratorItem, "isPublic" | "moderationStatus"> {
  const modParsed = ShareModerationStatusSchema.safeParse(
    record.moderationStatus,
  );
  return {
    ...(typeof record.isPublic === "boolean"
      ? { isPublic: record.isPublic }
      : {}),
    ...(modParsed.success ? { moderationStatus: modParsed.data } : {}),
  };
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function parseStoredShare(
  item: unknown,
  clock: Clock,
): SharedGeneratorItem | null {
  if (!item || typeof item !== "object") return null;

  const record = item as Record<string, unknown>;
  const shareId = readTrimmedString(record.shareId);
  if (!shareId) return null;

  const generatorTitle = readTrimmedString(record.generatorTitle);
  return {
    shareId,
    title: readTrimmedString(record.title) ?? "Shared Generator Snapshot",
    generatorId: readTrimmedString(record.generatorId) ?? "generator",
    generatorTitle,
    hasDescriptiveMetadata: resolveDescriptiveMetadataFlag(
      record,
      generatorTitle,
    ),
    createdAt:
      readTrimmedString(record.createdAt) ??
      new Date(clock.now()).toISOString(),
    url: readStoredShareUrl(record.url, shareId),
    excerpt: readOptionalString(record.excerpt),
    managementToken: readOptionalString(record.managementToken),
    ...readStoredShareVisibility(record),
  };
}

function pickDefined<T>(...candidates: (T | undefined)[]): T | undefined {
  return candidates.find((value) => value !== undefined);
}

function mergeSyncedShare(
  item: SharedGeneratorItem,
  remote: GeneratorShare,
): SharedGeneratorItem {
  const cataloguedTitle =
    item.generatorTitle ??
    GENERATOR_CATALOGUE.find((entry) => entry.slug === remote.generatorId)
      ?.label;
  return {
    ...item,
    title: remote.title,
    generatorId: remote.generatorId,
    generatorTitle: cataloguedTitle,
    hasDescriptiveMetadata: true,
    createdAt: remote.createdAt || item.createdAt,
    excerpt: pickDefined(remote.metadata.description, item.excerpt),
    isPublic: pickDefined(remote.isPublic, item.isPublic) ?? false,
    moderationStatus:
      pickDefined(remote.moderationStatus, item.moderationStatus) ?? "none",
  };
}

function readStoredToken(
  storage: StorageLike,
  shareId: string,
  shares: SharedGeneratorItem[],
): string | undefined {
  const rawTokens = storage.getItem(MANAGEMENT_TOKENS_KEY);
  if (rawTokens) {
    try {
      const parsed = JSON.parse(rawTokens);
      if (parsed && typeof parsed[shareId] === "string") {
        return parsed[shareId];
      }
    } catch {
      // Ignore
    }
  }
  return shares.find((s) => s.shareId === shareId)?.managementToken;
}

export type ToggleShareVisibilityResult =
  | {
      ok: true;
      isPublic: boolean;
      moderationStatus: ShareModerationStatus;
    }
  | {
      ok: false;
      error: string;
    };

export class MyStuffService {
  private readonly clock: Clock;
  private readonly storage: StorageLike;
  private readonly getAnswerFn: typeof getAnswerSummary;
  private readonly fetcher: typeof fetch;
  private readonly baseUrl: string;

  constructor(deps: MyStuffServiceDeps = {}) {
    this.storage = deps.storage ?? browserStorage;
    this.clock = deps.clock ?? systemClock;
    this.getAnswerFn = deps.getAnswerFn ?? getAnswerSummary;
    this.fetcher =
      deps.fetch ??
      (typeof fetch !== "undefined"
        ? fetch
        : ((() => Promise.reject(new Error("fetch unavailable"))) as any));
    this.baseUrl = deps.baseUrl ?? resolveOracleProxyUrl();
  }

  getLikedAnswers(): LikedAnswerItem[] {
    const keys = getAllStorageKeys(this.storage);
    const items: LikedAnswerItem[] = [];

    for (const key of keys) {
      if (!key.startsWith(ANSWER_FEEDBACK_PREFIX)) continue;
      const slug = key.slice(ANSWER_FEEDBACK_PREFIX.length);
      const raw = this.storage.getItem(key);
      if (!raw) continue;

      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.value === "yes") {
          const answer = this.getAnswerFn(slug);
          if (answer) {
            items.push({
              slug,
              question: answer.question,
              summary: answer.seo.description,
              category: answer.category,
              categoryLabel:
                CATEGORY_LABELS[answer.category] ?? answer.category,
              href: answer.seo.canonical ?? `/answers/${slug}`,
            });
          }
        }
      } catch {
        // Skip unparseable values
      }
    }

    // Sort alphabetically by question for stable presentation
    return items.sort((a, b) => a.question.localeCompare(b.question));
  }

  removeLikedAnswer(slug: string): void {
    this.storage.removeItem(`${ANSWER_FEEDBACK_PREFIX}${slug}`);
  }

  getSharedGenerators(): SharedGeneratorItem[] {
    const items: SharedGeneratorItem[] = [];
    const seenShareIds = new Set<string>();

    // 1. Read explicitly stored generator share records
    const rawShares = this.storage.getItem(LOCAL_SHARES_KEY);
    if (rawShares) {
      try {
        const parsed = JSON.parse(rawShares);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            const share = parseStoredShare(item, this.clock);
            if (!share) continue;
            items.push(share);
            seenShareIds.add(share.shareId);
          }
        }
      } catch {
        // Ignore unparseable records
      }
    }

    // 2. Cross-reference management tokens (from #2916) that may not be in local shares
    const rawTokens = this.storage.getItem(MANAGEMENT_TOKENS_KEY);
    if (rawTokens) {
      try {
        const parsedTokens = JSON.parse(rawTokens);
        if (parsedTokens && typeof parsedTokens === "object") {
          for (const [shareId, token] of Object.entries(parsedTokens)) {
            if (!seenShareIds.has(shareId) && typeof token === "string") {
              items.push({
                shareId,
                title: "Shared Result",
                generatorId: "generator",
                hasDescriptiveMetadata: false,
                createdAt: new Date(this.clock.now()).toISOString(),
                url: buildAbsoluteUrl(`/share/${shareId}`),
                managementToken: token,
              });
              seenShareIds.add(shareId);
            }
          }
        }
      } catch {
        // Ignore unparseable tokens
      }
    }

    // Sort newest first
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  recordSharedGenerator(item: SharedGeneratorItem): void {
    const shares = this.getSharedGenerators().filter(
      (s) => s.shareId !== item.shareId,
    );
    shares.unshift(item);
    try {
      this.storage.setItem(LOCAL_SHARES_KEY, JSON.stringify(shares));
    } catch {
      // Ignore quota error
    }
  }

  async revokeSharedGenerator(shareId: string): Promise<boolean> {
    // 1. Retrieve management token if available
    let token: string | undefined;
    const rawTokens = this.storage.getItem(MANAGEMENT_TOKENS_KEY);
    if (rawTokens) {
      try {
        const parsed = JSON.parse(rawTokens);
        if (parsed && typeof parsed[shareId] === "string") {
          token = parsed[shareId];
        }
      } catch {
        // Ignore
      }
    }

    if (!token) {
      const shares = this.getSharedGenerators();
      const existing = shares.find((s) => s.shareId === shareId);
      token = existing?.managementToken;
    }

    // 2. Confirm remote revoke before removing the local entry.
    if (!token) return false;

    try {
      const response = await this.fetcher(
        `${this.baseUrl}/api/generator-shares/${encodeURIComponent(shareId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      // A missing remote object is already revoked, so local cleanup is safe.
      if (!response.ok && response.status !== 404) {
        console.warn(
          `[MyStuffService] Remote revoke returned ${response.status}`,
        );
        return false;
      }
    } catch (error) {
      console.warn("[MyStuffService] Remote revoke request failed", error);
      return false;
    }

    // 3. Remove locally from shares and management tokens
    const shares = this.getSharedGenerators().filter(
      (s) => s.shareId !== shareId,
    );
    try {
      this.storage.setItem(LOCAL_SHARES_KEY, JSON.stringify(shares));
    } catch {
      // Ignore
    }

    if (rawTokens) {
      try {
        const parsed = JSON.parse(rawTokens);
        if (parsed && typeof parsed === "object") {
          delete parsed[shareId];
          this.storage.setItem(MANAGEMENT_TOKENS_KEY, JSON.stringify(parsed));
        }
      } catch {
        // Ignore
      }
    }

    return true;
  }

  async toggleShareVisibility(
    shareId: string,
    nextIsPublic: boolean,
  ): Promise<ToggleShareVisibilityResult> {
    const token = readStoredToken(
      this.storage,
      shareId,
      this.getSharedGenerators(),
    );
    if (!token) {
      return {
        ok: false,
        error: "This share cannot be updated from this device.",
      };
    }

    let updated: GeneratorShareVisibilityResponse;
    try {
      const response = await this.fetcher(
        `${this.baseUrl}/api/generator-shares/${encodeURIComponent(shareId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ isPublic: nextIsPublic }),
        },
      );
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        return {
          ok: false,
          error: detail?.error?.message || "Could not update share visibility.",
        };
      }
      updated = (await response.json()) as GeneratorShareVisibilityResponse;
    } catch {
      return {
        ok: false,
        error: "Could not reach the sharing service.",
      };
    }

    const latestShares = this.getSharedGenerators();
    const nextShares = latestShares.map((item) =>
      item.shareId === shareId
        ? {
            ...item,
            isPublic: updated.isPublic,
            moderationStatus: updated.moderationStatus,
          }
        : item,
    );
    try {
      this.storage.setItem(LOCAL_SHARES_KEY, JSON.stringify(nextShares));
    } catch {
      // Ignore storage quota errors
    }

    return {
      ok: true,
      isPublic: updated.isPublic,
      moderationStatus: updated.moderationStatus,
    };
  }

  async syncSharedMetadata(): Promise<boolean> {
    const initialShares = this.getSharedGenerators();
    const toSync = initialShares
      .filter(
        (item) =>
          item.hasDescriptiveMetadata === false ||
          item.isPublic === undefined ||
          item.moderationStatus === undefined,
      )
      .slice(0, 25);
    if (toSync.length === 0) return false;

    const updates = new Map<string, GeneratorShare>();
    const concurrency = 4;
    for (let index = 0; index < toSync.length; index += concurrency) {
      const batch = toSync.slice(index, index + concurrency);
      const settled = await Promise.allSettled(
        batch.map(async (item) => {
          const response = await this.fetcher(
            `${this.baseUrl}/api/generator-shares/${encodeURIComponent(item.shareId)}?preview=1`,
          );
          if (!response.ok) return null;
          return (await response.json()) as GeneratorShare;
        }),
      );
      for (const result of settled) {
        if (result.status === "fulfilled" && result.value) {
          updates.set(result.value.shareId, result.value);
        }
      }
    }

    if (updates.size === 0) return false;

    const latestShares = this.getSharedGenerators();
    let changed = false;
    const nextShares = latestShares.map((item) => {
      const remote = updates.get(item.shareId);
      if (!remote) return item;
      changed = true;
      return mergeSyncedShare(item, remote);
    });

    if (!changed) return false;
    try {
      this.storage.setItem(LOCAL_SHARES_KEY, JSON.stringify(nextShares));
    } catch {
      return false;
    }
    return true;
  }
}

export const myStuffService = new MyStuffService();
