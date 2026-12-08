import type { SearchEntry } from "schema";

export type SearchField = "title" | "aliases" | "content" | "keywords";

const SEARCH_STOP_WORDS = new Set([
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

const FIELD_WEIGHT: Record<SearchField, number> = {
  title: 3.0,
  aliases: 2.5,
  keywords: 2.0,
  content: 1.0,
};

const FIELD_BASE_SCORE: Record<SearchField, number> = {
  title: 1.0,
  aliases: 0.9,
  keywords: 0.8,
  content: 0.5,
};

const BM25_K1 = 1.2;
const BM25_B = 0.75;

/** Strips diacritics and lowercases text for language-agnostic token matching. */
function normalizeForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Extracts normalized whole word/number tokens (Unicode-aware, diacritic-insensitive). */
function tokenizeText(text: string): string[] {
  if (!text) return [];
  return normalizeForSearch(text).match(/[\p{L}\p{N}+]+/gu) ?? [];
}

export function stripStopWords(query: string): string {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return query.trim();
  const kept = words.filter((word) => {
    const cleaned = normalizeForSearch(word).replace(
      /^[^\p{L}\p{N}+]+|[^\p{L}\p{N}+]+$/gu,
      "",
    );
    return Boolean(cleaned) && !SEARCH_STOP_WORDS.has(cleaned);
  });
  return kept.length > 0 ? kept.join(" ") : query.trim();
}

export function extractSignificantTokens(query: string): string[] {
  const raw = tokenizeText(query);
  const filtered = raw.filter(
    (token) => token.length >= 2 && !SEARCH_STOP_WORDS.has(token),
  );
  if (filtered.length > 0) return [...new Set(filtered)];
  return [...new Set(raw.filter((token) => token.length >= 2))];
}

function containsWholePhrase(haystack: string, phrase: string): boolean {
  const trimmed = normalizeForSearch(phrase.trim());
  if (trimmed.length < 3) return false;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    "u",
  ).test(normalizeForSearch(haystack));
}

function aliasList(entry: SearchEntry | undefined): string[] {
  if (!entry?.aliases) return [];
  return Array.isArray(entry.aliases) ? entry.aliases : [entry.aliases];
}

function fieldTextForEntry(
  entry: SearchEntry | undefined,
  field: SearchField,
): string {
  if (!entry) return "";
  if (field === "title") return entry.title || "";
  if (field === "aliases") return aliasList(entry).join(" ");
  if (field === "keywords") {
    const keywords: unknown = entry.keywords;
    if (Array.isArray(keywords)) {
      return keywords
        .filter((keyword): keyword is string => typeof keyword === "string")
        .join(" ");
    }
    return typeof keywords === "string" ? keywords : "";
  }
  return entry.content || "";
}

function matchesQueryPhrase(candidate: string, rawQueryLower: string): boolean {
  const normalized = normalizeForSearch(candidate.trim());
  const normalizedQuery = normalizeForSearch(rawQueryLower);
  return (
    Boolean(normalized) &&
    (normalized === normalizedQuery ||
      containsWholePhrase(normalized, normalizedQuery) ||
      containsWholePhrase(normalizedQuery, normalized))
  );
}

const TITLE_PREFIX =
  /^(?:the\s+)?(?:kingdom|empire|realm|city|town|village|duchy|republic|barony|principality|house|clan|order|guild|church|temple|cult|isle|island|land|lands|region|province)\s+of\s+/i;

function computeExactBonus(
  field: SearchField,
  entry: SearchEntry | undefined,
  rawQueryLower: string,
): number {
  if (field === "title" && entry?.title) {
    if (matchesQueryPhrase(entry.title, rawQueryLower)) return 4.0;
    const stripped = entry.title.trim().replace(TITLE_PREFIX, "").trim();
    if (
      stripped !== entry.title.trim() &&
      stripped.length >= 3 &&
      matchesQueryPhrase(stripped, rawQueryLower)
    ) {
      return 2.0;
    }
    return 0;
  }
  if (field === "aliases") {
    return aliasList(entry).some((a) => matchesQueryPhrase(a, rawQueryLower))
      ? 3.5
      : 0;
  }
  return 0;
}

/**
 * In-memory corpus document-frequency (`df`) statistics for BM25/IDF scoring.
 * Maintained incrementally on add/remove/clear/import without extra persistence.
 */
export class CorpusIndexStats {
  private docTokens = new Map<string, Set<string>>();
  private docLengths = new Map<string, number>();
  private df = new Map<string, number>();
  private totalLength = 0;

  get avgDocLength(): number {
    return this.docTokens.size > 0
      ? Math.max(this.totalLength / this.docTokens.size, 1)
      : 1;
  }

  rebuildFromStore(storedDocs: unknown): void {
    this.clear();
    if (!storedDocs || typeof storedDocs !== "object") return;
    const docs =
      storedDocs instanceof Map
        ? storedDocs.values()
        : Object.values(storedDocs);
    for (const doc of docs as Iterable<SearchEntry>) {
      if (doc && typeof doc === "object" && doc.id) {
        this.addDoc(doc);
      }
    }
  }

  addDoc(doc: SearchEntry): void {
    if (!doc?.id) return;
    if (this.docTokens.has(doc.id)) {
      this.removeDoc(doc.id);
    }

    const allTokens = [
      ...tokenizeText(doc.title || ""),
      ...tokenizeText(aliasList(doc).join(" ")),
      ...tokenizeText(fieldTextForEntry(doc, "keywords")),
      ...tokenizeText(doc.content || ""),
    ];

    const unique = new Set(allTokens);
    this.docTokens.set(doc.id, unique);
    this.docLengths.set(doc.id, allTokens.length);
    this.totalLength += allTokens.length;

    for (const token of unique) {
      this.df.set(token, (this.df.get(token) ?? 0) + 1);
    }
  }

  removeDoc(id: string): void {
    const unique = this.docTokens.get(id);
    if (!unique) return;
    for (const token of unique) {
      const next = (this.df.get(token) ?? 0) - 1;
      if (next <= 0) {
        this.df.delete(token);
      } else {
        this.df.set(token, next);
      }
    }
    this.totalLength = Math.max(
      0,
      this.totalLength - (this.docLengths.get(id) ?? 0),
    );
    this.docTokens.delete(id);
    this.docLengths.delete(id);
  }

  clear(): void {
    this.docTokens.clear();
    this.docLengths.clear();
    this.df.clear();
    this.totalLength = 0;
  }

  /**
   * Lucene-style smoothed BM25 IDF: always > 0, even for 0-doc or 1-doc vaults.
   */
  idf(token: string, fallbackDocCount = 0): number {
    const n = Math.max(this.docTokens.size, fallbackDocCount, 1);
    const docFreq = Math.min(this.df.get(token) ?? 0, n);
    return Math.log(1 + (n - docFreq + 0.5) / (docFreq + 0.5));
  }

  /**
   * Checks whether an indexed entity has entity-wide whole-token evidence (any length)
   * or full-prefix coverage (length >= 3) across its pre-tokenized corpus set.
   */
  hasEntityTokenEvidence(
    docId: string,
    significantTokens: readonly string[],
  ): boolean {
    const tokens = this.docTokens.get(docId);
    if (!tokens || significantTokens.length === 0) return false;
    let hasWholeToken = false;
    let allCovered = true;
    for (const qToken of significantTokens) {
      if (tokens.has(qToken)) {
        hasWholeToken = true;
        continue;
      }
      if (qToken.length < 3 || !hasPrefixInSet(tokens, qToken)) {
        allCovered = false;
      }
    }
    return hasWholeToken || allCovered;
  }
}

function hasPrefixInSet(tokens: Set<string>, prefix: string): boolean {
  for (const token of tokens) {
    if (token.startsWith(prefix)) return true;
  }
  return false;
}

export interface Bm25FieldScoreInput {
  field: SearchField;
  entry: SearchEntry | undefined;
  rawQueryLower: string;
  significantTokens: readonly string[];
  isStrict: boolean;
  rankIndex: number;
  stats: CorpusIndexStats;
  corpusDocCount: number;
}

function scorePartialToken(
  field: SearchField,
  fieldTokens: readonly string[],
  qToken: string,
  idf: number,
  fieldWeight: number,
): number {
  if (qToken.length < 3) return 0;
  if (fieldTokens.some((ft) => ft.startsWith(qToken))) {
    return idf * 0.25 * fieldWeight;
  }
  if (field !== "content" && fieldTokens.some((ft) => ft.includes(qToken))) {
    return idf * 0.1 * fieldWeight;
  }
  return 0;
}

function accumulateFieldTokenScores(
  field: SearchField,
  fieldTokens: readonly string[],
  significantTokens: readonly string[],
  stats: CorpusIndexStats,
  corpusDocCount: number,
): {
  wholeTokenScore: number;
  partialScore: number;
  prefixMatchedCount: number;
} {
  const tfMap = new Map<string, number>();
  for (const token of fieldTokens) {
    tfMap.set(token, (tfMap.get(token) ?? 0) + 1);
  }

  const fieldWeight = FIELD_WEIGHT[field];
  const dl = fieldTokens.length;
  const avgdl = field === "content" ? Math.max(stats.avgDocLength, 1) : 4;

  let wholeTokenScore = 0;
  let partialScore = 0;
  let prefixMatchedCount = 0;

  for (const qToken of significantTokens) {
    const idf = stats.idf(qToken, corpusDocCount);
    const tf = tfMap.get(qToken) ?? 0;

    if (tf > 0) {
      const tfNorm =
        (tf * (BM25_K1 + 1)) /
        (tf + BM25_K1 * (1 - BM25_B + BM25_B * (dl / avgdl)));
      wholeTokenScore += idf * tfNorm * fieldWeight;
    } else {
      if (
        qToken.length >= 3 &&
        fieldTokens.some((ft) => ft.startsWith(qToken))
      ) {
        prefixMatchedCount += 1;
      }
      partialScore += scorePartialToken(
        field,
        fieldTokens,
        qToken,
        idf,
        fieldWeight,
      );
    }
  }

  return { wholeTokenScore, partialScore, prefixMatchedCount };
}

/**
 * Computes an IDF-weighted BM25 + whole-token score for a single field match.
 * Returns `0` when the candidate only matched via noisy 2-char substrings or
 * has no whole-token, exact, or all-terms-prefix match on a multi-token query.
 */
export function computeBm25FieldScore({
  field,
  entry,
  rawQueryLower,
  significantTokens,
  isStrict,
  rankIndex,
  stats,
  corpusDocCount,
}: Bm25FieldScoreInput): number {
  const rankAdjustment = Math.min(rankIndex * 0.0001, 0.05);

  // Stale index entries without cached text fall back safely to field base scores.
  if (!entry) {
    return FIELD_BASE_SCORE[field] * (isStrict ? 1.5 : 0.5) - rankAdjustment;
  }

  const text = fieldTextForEntry(entry, field);
  if (!text) return 0;

  const exactBonus = computeExactBonus(field, entry, rawQueryLower);
  const fieldTokens = tokenizeText(text);
  if (fieldTokens.length === 0) {
    return exactBonus > 0 ? exactBonus - rankAdjustment : 0;
  }

  const { wholeTokenScore, partialScore, prefixMatchedCount } =
    accumulateFieldTokenScores(
      field,
      fieldTokens,
      significantTokens,
      stats,
      corpusDocCount,
    );

  const hasMultiTokenEvidence =
    wholeTokenScore > 0 ||
    exactBonus > 0 ||
    prefixMatchedCount === significantTokens.length ||
    stats.hasEntityTokenEvidence(entry.id, significantTokens);

  // On multi-token queries, suppress candidates that have zero whole-token, exact,
  // or full-prefix matches so accidental substrings cannot crowd out real entity matches.
  if (significantTokens.length >= 2 && !hasMultiTokenEvidence) {
    return 0;
  }

  const totalMatchScore = wholeTokenScore + partialScore + exactBonus;
  if (totalMatchScore <= 0) return 0;

  const strictBonus = isStrict && wholeTokenScore > 0 ? 1.0 : 0;
  return Math.max(0, totalMatchScore + strictBonus - rankAdjustment);
}
