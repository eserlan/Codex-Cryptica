import { getAnswerSummary } from "#lib/content/answers/metadata-registry.js";
import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";
import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";
import type {
  GeneratorShare,
  GeneratorShareVisibilityResponse,
  ShareModerationStatus,
} from "schema";
import {
  browserStorage,
  systemClock,
  type StorageLike,
  type Clock,
} from "#lib/utils/runtime-deps.js";
import {
  LOCAL_SHARES_KEY,
  MANAGEMENT_TOKENS_KEY,
  readStoredSharedGenerators,
  recordSharedGeneratorInStorage,
} from "./local-shares-storage";
import type { LikedAnswerItem, SharedGeneratorItem } from "./types";

export const ANSWER_FEEDBACK_PREFIX = "codex_answer_feedback_";
export { LOCAL_SHARES_KEY, MANAGEMENT_TOKENS_KEY };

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

function pickDefined<T>(...candidates: (T | undefined)[]): T | undefined {
  return candidates.find((value) => value !== undefined);
}

function needsMetadataHydration(item: SharedGeneratorItem): boolean {
  return (
    item.hasDescriptiveMetadata === false ||
    item.isPublic === undefined ||
    item.moderationStatus === undefined
  );
}

function sharesSyncFieldsDiffer(
  current: SharedGeneratorItem,
  next: SharedGeneratorItem,
): boolean {
  return (
    current.title !== next.title ||
    current.generatorId !== next.generatorId ||
    current.generatorTitle !== next.generatorTitle ||
    current.hasDescriptiveMetadata !== next.hasDescriptiveMetadata ||
    current.excerpt !== next.excerpt ||
    current.isPublic !== next.isPublic ||
    current.moderationStatus !== next.moderationStatus
  );
}

function selectSharesToSync(
  shares: SharedGeneratorItem[],
): SharedGeneratorItem[] {
  const incomplete = shares.filter(needsMetadataHydration);
  const complete = shares.filter((item) => !needsMetadataHydration(item));
  return [...incomplete, ...complete].slice(0, 25);
}

function mergeSyncedShare(
  item: SharedGeneratorItem,
  remote: GeneratorShare,
  preserveLocalVisibility = false,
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
    isPublic: preserveLocalVisibility
      ? item.isPublic
      : pickDefined(remote.isPublic, item.isPublic),
    moderationStatus: preserveLocalVisibility
      ? item.moderationStatus
      : pickDefined(remote.moderationStatus, item.moderationStatus),
  };
}

const visibilityWriteEpochs = new WeakMap<StorageLike, Map<string, number>>();

function getStorageWriteEpochs(storage: StorageLike): Map<string, number> {
  let map = visibilityWriteEpochs.get(storage);
  if (!map) {
    map = new Map<string, number>();
    visibilityWriteEpochs.set(storage, map);
  }
  return map;
}

function readVisibilityWriteEpoch(
  storage: StorageLike,
  shareId: string,
): number {
  return getStorageWriteEpochs(storage).get(shareId) ?? 0;
}

function bumpVisibilityWriteEpoch(storage: StorageLike, shareId: string): void {
  const map = getStorageWriteEpochs(storage);
  map.set(shareId, (map.get(shareId) ?? 0) + 1);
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
    return readStoredSharedGenerators(this.storage, this.clock);
  }

  recordSharedGenerator(item: SharedGeneratorItem): void {
    bumpVisibilityWriteEpoch(this.storage, item.shareId);
    recordSharedGeneratorInStorage(this.storage, this.clock, item);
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

    bumpVisibilityWriteEpoch(this.storage, shareId);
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
    const toSync = selectSharesToSync(this.getSharedGenerators());
    if (toSync.length === 0) return false;

    const initialVisibilityById = new Map(
      toSync.map((item) => [
        item.shareId,
        {
          isPublic: item.isPublic,
          moderationStatus: item.moderationStatus,
          writeEpoch: readVisibilityWriteEpoch(this.storage, item.shareId),
        },
      ]),
    );

    const updates = await this.fetchSharePreviews(toSync);
    if (updates.size === 0) return false;

    const latestShares = this.getSharedGenerators();
    let changed = false;
    const nextShares = latestShares.map((item) => {
      const remote = updates.get(item.shareId);
      if (!remote) return item;
      const snapshot = initialVisibilityById.get(item.shareId);
      // Do not let an in-flight preview overwrite a local toggle/record committed meanwhile.
      const preserveLocalVisibility =
        snapshot !== undefined &&
        (readVisibilityWriteEpoch(this.storage, item.shareId) !==
          snapshot.writeEpoch ||
          item.isPublic !== snapshot.isPublic ||
          item.moderationStatus !== snapshot.moderationStatus);
      const merged = mergeSyncedShare(item, remote, preserveLocalVisibility);
      if (!sharesSyncFieldsDiffer(item, merged)) return item;
      changed = true;
      return merged;
    });

    if (!changed) return false;
    try {
      this.storage.setItem(LOCAL_SHARES_KEY, JSON.stringify(nextShares));
    } catch {
      return false;
    }
    return true;
  }

  private async fetchSharePreviews(
    toSync: SharedGeneratorItem[],
  ): Promise<Map<string, GeneratorShare>> {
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
    return updates;
  }
}

export const myStuffService = new MyStuffService();
