import { ShareModerationStatusSchema } from "schema";
import { buildAbsoluteUrl } from "#lib/seo/site.js";
import type { Clock, StorageLike } from "#lib/utils/runtime-deps.js";
import type { SharedGeneratorItem } from "./types";

export const LOCAL_SHARES_KEY = "codex_local_generator_shares";
export const MANAGEMENT_TOKENS_KEY = "codex_generator_share_management_tokens";

function readTrimmedString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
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

function readExplicitStoredShares(
  storage: StorageLike,
  clock: Clock,
  seenShareIds: Set<string>,
): SharedGeneratorItem[] {
  const rawShares = storage.getItem(LOCAL_SHARES_KEY);
  if (!rawShares) return [];
  try {
    const parsed = JSON.parse(rawShares);
    if (!Array.isArray(parsed)) return [];
    const items: SharedGeneratorItem[] = [];
    for (const entry of parsed) {
      const share = parseStoredShare(entry, clock);
      if (!share) continue;
      items.push(share);
      seenShareIds.add(share.shareId);
    }
    return items;
  } catch {
    return [];
  }
}

function readTokenFallbackShares(
  storage: StorageLike,
  clock: Clock,
  seenShareIds: Set<string>,
): SharedGeneratorItem[] {
  const rawTokens = storage.getItem(MANAGEMENT_TOKENS_KEY);
  if (!rawTokens) return [];
  try {
    const parsedTokens = JSON.parse(rawTokens);
    if (!parsedTokens || typeof parsedTokens !== "object") return [];
    const items: SharedGeneratorItem[] = [];
    for (const [shareId, token] of Object.entries(parsedTokens)) {
      if (seenShareIds.has(shareId) || typeof token !== "string") continue;
      seenShareIds.add(shareId);
      items.push({
        shareId,
        title: "Shared Result",
        generatorId: "generator",
        hasDescriptiveMetadata: false,
        createdAt: new Date(clock.now()).toISOString(),
        url: buildAbsoluteUrl(`/share/${shareId}`),
        managementToken: token,
      });
    }
    return items;
  } catch {
    return [];
  }
}

/** Reads local share records and backfills legacy management-token-only shares. */
export function readStoredSharedGenerators(
  storage: StorageLike,
  clock: Clock,
): SharedGeneratorItem[] {
  const seenShareIds = new Set<string>();
  const items = [
    ...readExplicitStoredShares(storage, clock, seenShareIds),
    ...readTokenFallbackShares(storage, clock, seenShareIds),
  ];
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Records a newly created generator share into local browser storage without duplicating by shareId. */
export function recordSharedGeneratorInStorage(
  storage: StorageLike,
  clock: Clock,
  item: SharedGeneratorItem,
): void {
  const shares = readStoredSharedGenerators(storage, clock).filter(
    (existing) => existing.shareId !== item.shareId,
  );
  shares.unshift(item);
  try {
    storage.setItem(LOCAL_SHARES_KEY, JSON.stringify(shares));
  } catch {
    // Ignore quota error
  }
}
