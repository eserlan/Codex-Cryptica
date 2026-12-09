import type { Entity, VaultMinimal } from "schema";
import type { AISearchService } from "./config";
import { isRetrievalEntityVisible } from "./context-retrieval-records";

export type RetrievalSearchResults = Awaited<
  ReturnType<AISearchService["search"]>
>;

const GUEST_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "how",
  "in",
  "is",
  "it",
  "its",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "was",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "will",
  "with",
]);

const GUEST_BM25_K1 = 1.2;
const GUEST_BM25_B = 0.75;

function normalizeGuestText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function tokenizeGuestText(text: string): string[] {
  if (!text) return [];
  return normalizeGuestText(text).match(/[\p{L}\p{N}+]+/gu) ?? [];
}

export function extractGuestQueryTokens(query: string): string[] {
  const raw = tokenizeGuestText(query);
  const filtered = raw.filter(
    (token) => token.length >= 2 && !GUEST_STOP_WORDS.has(token),
  );
  return [...new Set(filtered)];
}

function appendNonNullishStrings(target: string[], value: unknown): void {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (item !== null && item !== undefined) {
        target.push(typeof item === "string" ? item : String(item));
      }
    }
    return;
  }
  target.push(typeof value === "string" ? value : String(value));
}

function buildGuestKeywords(entity: Entity): string {
  const parts: string[] = [];
  const rawEntity = entity as Entity & { tags?: unknown };
  appendNonNullishStrings(parts, rawEntity.labels || rawEntity.tags);
  appendNonNullishStrings(parts, entity.lore);
  if (entity.metadata && typeof entity.metadata === "object") {
    for (const val of Object.values(entity.metadata)) {
      appendNonNullishStrings(parts, val);
    }
  }
  return parts.join(" ");
}

export function buildTermFrequencies(
  tokens: readonly string[],
): Map<string, number> {
  const tfMap = new Map<string, number>();
  for (const token of tokens) {
    tfMap.set(token, (tfMap.get(token) ?? 0) + 1);
  }
  return tfMap;
}

interface PretokenizedGuestRecord {
  entity: Entity;
  id: string;
  titleTokens: string[];
  titleTf: Map<string, number>;
  aliasTokens: string[];
  aliasTf: Map<string, number>;
  keywordTokens: string[];
  keywordTf: Map<string, number>;
  contentTokens: string[];
  contentTf: Map<string, number>;
}

interface CachedGuestIndex {
  records: PretokenizedGuestRecord[];
  df: Map<string, number>;
  avgKeywordLen: number;
  avgContentLen: number;
}

const guestIndexCache = new WeakMap<VaultMinimal, CachedGuestIndex>();

function isGuestCacheValid(
  cached: CachedGuestIndex | undefined,
  entities: Entity[],
): cached is CachedGuestIndex {
  return Boolean(
    cached &&
    cached.records.length === entities.length &&
    entities.every((entity, idx) => cached.records[idx]?.entity === entity),
  );
}

function pretokenizeGuestEntity(entity: Entity): {
  record: PretokenizedGuestRecord;
  uniqueTokens: Set<string>;
} {
  const titleTokens = tokenizeGuestText(entity.title || "");
  const aliasTokens = tokenizeGuestText((entity.aliases || []).join(" "));
  const keywordTokens = tokenizeGuestText(buildGuestKeywords(entity));
  const contentTokens = tokenizeGuestText(entity.content || "");
  const uniqueTokens = new Set([
    ...titleTokens,
    ...aliasTokens,
    ...keywordTokens,
    ...contentTokens,
  ]);
  return {
    record: {
      entity,
      id: entity.id,
      titleTokens,
      titleTf: buildTermFrequencies(titleTokens),
      aliasTokens,
      aliasTf: buildTermFrequencies(aliasTokens),
      keywordTokens,
      keywordTf: buildTermFrequencies(keywordTokens),
      contentTokens,
      contentTf: buildTermFrequencies(contentTokens),
    },
    uniqueTokens,
  };
}

function getOrBuildGuestIndex(
  vault: VaultMinimal,
  entities: Entity[],
): CachedGuestIndex {
  const cached = guestIndexCache.get(vault);
  if (isGuestCacheValid(cached, entities)) return cached;

  const df = new Map<string, number>();
  const records: PretokenizedGuestRecord[] = [];
  let totalKeywordLen = 0;
  let totalContentLen = 0;

  for (const entity of entities) {
    const { record, uniqueTokens } = pretokenizeGuestEntity(entity);
    totalKeywordLen += record.keywordTokens.length;
    totalContentLen += record.contentTokens.length;
    for (const token of uniqueTokens) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
    records.push(record);
  }

  const index: CachedGuestIndex = {
    records,
    df,
    avgKeywordLen: Math.max(totalKeywordLen / Math.max(entities.length, 1), 1),
    avgContentLen: Math.max(totalContentLen / Math.max(entities.length, 1), 1),
  };
  guestIndexCache.set(vault, index);
  return index;
}

export function scoreGuestFieldBm25(
  fieldTokens: readonly string[],
  tfMap: Map<string, number>,
  queryTokens: readonly string[],
  df: Map<string, number>,
  docCount: number,
  avgFieldLen: number,
  fieldWeight: number,
  allowSubstring: boolean,
): { wholeScore: number; partialScore: number; prefixMatches: string[] } {
  if (fieldTokens.length === 0) {
    return { wholeScore: 0, partialScore: 0, prefixMatches: [] };
  }

  const dl = fieldTokens.length;
  const n = Math.max(docCount, 1);
  let wholeScore = 0;
  let partialScore = 0;
  const prefixMatches: string[] = [];

  for (const qToken of queryTokens) {
    const docFreq = Math.min(df.get(qToken) ?? 0, n);
    const idf = Math.log(1 + (n - docFreq + 0.5) / (docFreq + 0.5));
    const tf = tfMap.get(qToken) ?? 0;

    if (tf > 0) {
      const tfNorm =
        (tf * (GUEST_BM25_K1 + 1)) /
        (tf +
          GUEST_BM25_K1 *
            (1 - GUEST_BM25_B + GUEST_BM25_B * (dl / avgFieldLen)));
      wholeScore += idf * tfNorm * fieldWeight;
    } else if (qToken.length >= 3) {
      if (fieldTokens.some((ft) => ft.startsWith(qToken))) {
        partialScore += idf * 0.25 * fieldWeight;
        prefixMatches.push(qToken);
      } else if (
        allowSubstring &&
        fieldTokens.some((ft) => ft.includes(qToken))
      ) {
        partialScore += idf * 0.1 * fieldWeight;
      }
    }
  }

  return { wholeScore, partialScore, prefixMatches };
}

function scoreGuestRecord(
  record: PretokenizedGuestRecord,
  queryTokens: readonly string[],
  index: CachedGuestIndex,
) {
  const docCount = index.records.length;

  const titleRes = scoreGuestFieldBm25(
    record.titleTokens,
    record.titleTf,
    queryTokens,
    index.df,
    docCount,
    4,
    3.0,
    true,
  );
  const aliasRes = scoreGuestFieldBm25(
    record.aliasTokens,
    record.aliasTf,
    queryTokens,
    index.df,
    docCount,
    4,
    2.5,
    true,
  );
  const keywordRes = scoreGuestFieldBm25(
    record.keywordTokens,
    record.keywordTf,
    queryTokens,
    index.df,
    docCount,
    index.avgKeywordLen,
    1.8,
    true,
  );
  const contentRes = scoreGuestFieldBm25(
    record.contentTokens,
    record.contentTf,
    queryTokens,
    index.df,
    docCount,
    index.avgContentLen,
    1.0,
    false,
  );

  const totalWhole =
    titleRes.wholeScore +
    aliasRes.wholeScore +
    keywordRes.wholeScore +
    contentRes.wholeScore;
  const totalPartial =
    titleRes.partialScore +
    aliasRes.partialScore +
    keywordRes.partialScore +
    contentRes.partialScore;

  const prefixMatchedTokens = new Set([
    ...titleRes.prefixMatches,
    ...aliasRes.prefixMatches,
    ...keywordRes.prefixMatches,
    ...contentRes.prefixMatches,
  ]);
  const allTermsPrefixMatched =
    queryTokens.length > 0 &&
    queryTokens.every((token) => prefixMatchedTokens.has(token));

  // On multi-token queries, suppress candidates with zero whole-token or full-prefix matches.
  if (queryTokens.length >= 2 && totalWhole === 0 && !allTermsPrefixMatched) {
    return { id: record.id, score: 0, matchType: "content" as const };
  }

  const titleScore = titleRes.wholeScore + titleRes.partialScore;
  const aliasScore = aliasRes.wholeScore + aliasRes.partialScore;
  const bodyScore =
    keywordRes.wholeScore +
    keywordRes.partialScore +
    contentRes.wholeScore +
    contentRes.partialScore;
  const totalScore = totalWhole + totalPartial;

  let matchType: "title" | "aliases" | "content" = "content";
  if (titleScore > 0 && titleScore >= aliasScore && titleScore >= bodyScore) {
    matchType = "title";
  } else if (aliasScore > 0 && aliasScore >= bodyScore) {
    matchType = "aliases";
  }

  return { id: record.id, score: totalScore, matchType };
}

/** Guest bundles never populate the host's worker-backed search index. */
function guestSearch(query: string, vault: VaultMinimal, limit?: number) {
  const terms = extractGuestQueryTokens(query);
  if (terms.length === 0) return [];
  const entities = vault.allEntities || Object.values(vault.entities || {});
  if (entities.length === 0) return [];

  const index = getOrBuildGuestIndex(vault, entities);

  const results = index.records
    .map((record) => scoreGuestRecord(record, terms, index))
    .filter((result) => result.score > 0);
  results.sort((a, b) => b.score - a.score);
  return limit ? results.slice(0, limit) : results;
}

export async function searchVault(
  query: string,
  vault: VaultMinimal,
  searchService: AISearchService,
  options: {
    limit?: number;
    includeDrafts?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<RetrievalSearchResults> {
  return vault.isGuest
    ? guestSearch(query, vault, options.limit)
    : searchService.search(query, options);
}

function queryKeywords(query: string): string {
  const stopWords = [
    "the",
    "and",
    "was",
    "for",
    "who",
    "how",
    "did",
    "his",
    "her",
    "they",
    "with",
    "from",
  ];
  return query
    .toLowerCase()
    .replace(/[^\w\s']/g, "")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.includes(word))
    .join(" ");
}

export async function searchContextCandidates(
  query: string,
  vault: VaultMinimal,
  searchService: AISearchService,
): Promise<RetrievalSearchResults> {
  const search = async (text: string) => {
    const results = await searchVault(text, vault, searchService, {
      limit: 8,
      includeDrafts: true,
    });
    return vault.isGuest
      ? results.filter((result) =>
          isRetrievalEntityVisible(vault.entities[result.id], vault),
        )
      : results;
  };
  const results = await search(query);
  if (results.length > 0) return results;
  const keywords = queryKeywords(query);
  return keywords ? search(keywords) : results;
}
