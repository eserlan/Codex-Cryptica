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

function tokenizeGuestText(text: string): string[] {
  if (!text) return [];
  return normalizeGuestText(text).match(/[\p{L}\p{N}+]+/gu) ?? [];
}

function extractGuestQueryTokens(query: string): string[] {
  const raw = tokenizeGuestText(query);
  const filtered = raw.filter(
    (token) => token.length >= 2 && !GUEST_STOP_WORDS.has(token),
  );
  return [...new Set(filtered)];
}

function scoreGuestFieldBm25(
  fieldTokens: string[],
  queryTokens: readonly string[],
  df: Map<string, number>,
  docCount: number,
  avgFieldLen: number,
  fieldWeight: number,
  allowSubstring: boolean,
): { wholeScore: number; partialScore: number } {
  if (fieldTokens.length === 0) return { wholeScore: 0, partialScore: 0 };

  const tfMap = new Map<string, number>();
  for (const token of fieldTokens) {
    tfMap.set(token, (tfMap.get(token) ?? 0) + 1);
  }

  const dl = fieldTokens.length;
  const n = Math.max(docCount, 1);
  let wholeScore = 0;
  let partialScore = 0;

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
      } else if (
        allowSubstring &&
        fieldTokens.some((ft) => ft.includes(qToken))
      ) {
        partialScore += idf * 0.1 * fieldWeight;
      }
    }
  }

  return { wholeScore, partialScore };
}

function scoreGuestEntity(
  entity: Entity,
  queryTokens: readonly string[],
  df: Map<string, number>,
  docCount: number,
  avgContentLen: number,
) {
  const titleTokens = tokenizeGuestText(entity.title || "");
  const aliasTokens = tokenizeGuestText((entity.aliases || []).join(" "));
  const contentTokens = tokenizeGuestText(entity.content || "");

  const titleRes = scoreGuestFieldBm25(
    titleTokens,
    queryTokens,
    df,
    docCount,
    4,
    3.0,
    true,
  );
  const aliasRes = scoreGuestFieldBm25(
    aliasTokens,
    queryTokens,
    df,
    docCount,
    4,
    2.5,
    true,
  );
  const contentRes = scoreGuestFieldBm25(
    contentTokens,
    queryTokens,
    df,
    docCount,
    avgContentLen,
    1.0,
    false,
  );

  const totalWhole =
    titleRes.wholeScore + aliasRes.wholeScore + contentRes.wholeScore;
  const totalPartial =
    titleRes.partialScore + aliasRes.partialScore + contentRes.partialScore;

  // On multi-token queries, suppress candidates with zero whole-token matches.
  if (queryTokens.length >= 2 && totalWhole === 0) {
    return { id: entity.id, score: 0, matchType: "content" as const };
  }

  const titleScore = titleRes.wholeScore + titleRes.partialScore;
  const aliasScore = aliasRes.wholeScore + aliasRes.partialScore;
  const contentScore = contentRes.wholeScore + contentRes.partialScore;
  const totalScore = totalWhole + totalPartial;

  let matchType: "title" | "aliases" | "content" = "content";
  if (
    titleScore > 0 &&
    titleScore >= aliasScore &&
    titleScore >= contentScore
  ) {
    matchType = "title";
  } else if (aliasScore > 0 && aliasScore >= contentScore) {
    matchType = "aliases";
  }

  return { id: entity.id, score: totalScore, matchType };
}

/** Guest bundles never populate the host's worker-backed search index. */
function guestSearch(query: string, vault: VaultMinimal, limit?: number) {
  const terms = extractGuestQueryTokens(query);
  if (terms.length === 0) return [];
  const entities = vault.allEntities || Object.values(vault.entities || {});
  if (entities.length === 0) return [];

  const df = new Map<string, number>();
  let totalContentLen = 0;
  for (const entity of entities) {
    const contentTokens = tokenizeGuestText(entity.content || "");
    totalContentLen += contentTokens.length;
    const unique = new Set([
      ...tokenizeGuestText(entity.title || ""),
      ...tokenizeGuestText((entity.aliases || []).join(" ")),
      ...contentTokens,
    ]);
    for (const token of unique) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  const avgContentLen = Math.max(totalContentLen / entities.length, 1);

  const results = entities
    .map((entity) =>
      scoreGuestEntity(entity, terms, df, entities.length, avgContentLen),
    )
    .filter((result) => result.score > 0);
  results.sort((a, b) => b.score - a.score);
  return limit ? results.slice(0, limit) : results;
}

export async function searchVault(
  query: string,
  vault: VaultMinimal,
  searchService: AISearchService,
  options: { limit?: number; includeDrafts?: boolean } = {},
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
