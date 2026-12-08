import FlexSearch from "flexsearch";
import type { SearchEntry, SearchResult, SearchOptions } from "schema";
import * as Comlink from "comlink";
import { compressSync, decompressSync, strFromU8, strToU8 } from "fflate";

/**
 * Rebuilds bytes from a JSON-serialised typed array (`{ "0": 12, "1": 34 }`)
 * without materialising an intermediate `Object.values()` array.
 */
export function bytesFromIndexedObject(source: unknown): Uint8Array {
  if (!source || typeof source !== "object") return new Uint8Array(0);
  const record = source as Record<string, number>;
  const bytes = new Uint8Array(Object.keys(record).length);
  let i = 0;
  for (const key in record) {
    if (Object.prototype.hasOwnProperty.call(record, key)) {
      bytes[i++] = record[key];
    }
  }
  return bytes;
}

export const SEARCH_INDEX_COMPRESSION_FORMAT = "fflate-json-v1" as const;

export interface CompressedSearchIndex {
  format: typeof SEARCH_INDEX_COMPRESSION_FORMAT;
  data: Uint8Array;
  keyCount: number;
}

export type SearchIndexStatus =
  | "idle"
  | "restoring"
  | "rebuilding"
  | "partial"
  | "ready"
  | "cancelled"
  | "failed";

export interface SearchIndexProgress {
  status: SearchIndexStatus;
  vaultId: string | null;
  runId: string | null;
  indexedCount: number;
  totalCount: number | null;
  isPartial: boolean;
  canRetry: boolean;
  message: string;
  error: string | null;
}

export interface ProgressiveBatchOptions {
  runId: string;
  vaultId: string;
  batchIndex: number;
  indexedBefore: number;
  totalCount: number | null;
}

export interface ProgressiveBatchResult {
  runId: string;
  vaultId: string;
  acceptedCount: number;
  failedIds: string[];
}

// Helper extracted from apps/web/src/lib/utils/search-utils.ts
export function extractIdAndDoc(item: any): { id: string | null; doc: any } {
  if (item.doc || item.d) {
    return {
      id: item.id || item.doc?.id || item.d?.id,
      doc: item.doc || item.d,
    };
  }
  return { id: item.id || item, doc: item.doc || item };
}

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

function stripStopWords(query: string): string {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return query.trim();
  const kept = words.filter((word) => {
    const cleaned = word
      .toLowerCase()
      .replace(/^[^a-z0-9+]+|[^a-z0-9+]+$/g, "");
    return Boolean(cleaned) && !SEARCH_STOP_WORDS.has(cleaned);
  });
  return kept.length > 0 ? kept.join(" ") : query.trim();
}

function extractSignificantTokens(query: string): string[] {
  const raw = query.toLowerCase().match(/[a-z0-9+]+/g) ?? [];
  const filtered = raw.filter(
    (token) => token.length >= 2 && !SEARCH_STOP_WORDS.has(token),
  );
  return [...new Set(filtered.length > 0 ? filtered : raw)];
}

function containsWholePhrase(haystack: string, phrase: string): boolean {
  const trimmed = phrase.trim().toLowerCase();
  if (trimmed.length < 3) return false;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(haystack);
}

function aliasList(entry: SearchEntry | undefined): string[] {
  if (!entry?.aliases) return [];
  return Array.isArray(entry.aliases) ? entry.aliases : [entry.aliases];
}

function fieldTextForEntry(
  entry: SearchEntry | undefined,
  field: string,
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

type SearchField = "title" | "aliases" | "content" | "keywords";

const FIELD_BASE_SCORE: Record<SearchField, number> = {
  title: 1.0,
  aliases: 0.9,
  keywords: 0.8,
  content: 0.5,
};

function matchesQueryPhrase(candidate: string, rawQueryLower: string): boolean {
  const normalized = candidate.trim().toLowerCase();
  return (
    Boolean(normalized) &&
    (normalized === rawQueryLower ||
      containsWholePhrase(normalized, rawQueryLower) ||
      containsWholePhrase(rawQueryLower, normalized))
  );
}

function computeExactBonus(
  field: SearchField,
  entry: SearchEntry | undefined,
  rawQueryLower: string,
): number {
  if (field === "title" && entry?.title) {
    return matchesQueryPhrase(entry.title, rawQueryLower) ? 2.0 : 0;
  }
  if (field === "aliases") {
    return aliasList(entry).some((a) => matchesQueryPhrase(a, rawQueryLower))
      ? 1.8
      : 0;
  }
  return 0;
}

function computeTokenCoverage(
  text: string,
  significantTokens: readonly string[],
): number {
  if (!text || significantTokens.length === 0) return 0;
  const matched = significantTokens.filter((t) => text.includes(t)).length;
  return matched / significantTokens.length;
}

function computeFieldScore(
  field: SearchField,
  entry: SearchEntry | undefined,
  rawQueryLower: string,
  significantTokens: readonly string[],
  isStrict: boolean,
  rankIndex: number,
): number {
  const baseScore = FIELD_BASE_SCORE[field];
  const strictBonus = isStrict ? 1.0 : 0;
  const exactBonus = computeExactBonus(field, entry, rawQueryLower);
  const text = fieldTextForEntry(entry, field).toLowerCase();
  const coverage = computeTokenCoverage(text, significantTokens);
  const rankAdjustment = Math.min(rankIndex * 0.0001, 0.05);
  return (
    baseScore + strictBonus + exactBonus + coverage * 0.08 - rankAdjustment
  );
}

export class SearchEngine {
  private index: any = null;
  private docIds = new Set<string>();
  private taskQueue: Promise<void> = Promise.resolve();
  private onLog:
    | ((level: "info" | "warn" | "error", msg: string, data?: any) => void)
    | null = null;
  private onChange: (() => void) | null = null;

  get docCount() {
    return this.docIds.size;
  }

  constructor() {
    // Index initialization is deferred to explicit initIndex() calls
    // from the service layer or lazy-initialized during first write.
  }

  setLogger(
    callback: (
      level: "info" | "warn" | "error",
      msg: string,
      data?: any,
    ) => void,
  ) {
    this.onLog = callback;
    this.log("info", "Logger attached to SearchEngine");
  }

  setChangeCallback(callback: () => void) {
    this.onChange = callback;
  }

  private log(level: "info" | "warn" | "error", msg: string, data?: any) {
    console[level](`[SearchEngine] ${msg}`, data || "");
    if (this.onLog) {
      try {
        this.onLog(level, msg, data);
      } catch (err) {
        console.error("Failed to send log to main thread", err);
      }
    }
  }

  private notifyChange() {
    if (this.onChange) {
      try {
        this.onChange();
      } catch (err) {
        console.error("Failed to notify index change", err);
      }
    }
  }

  initIndex() {
    this.log("info", "Initializing FlexSearch index...");
    const config: any = {
      id: "id",
      index: [
        {
          field: "title",
          tokenize: "full",
          optimize: true,
          // resolution 9 is the FlexSearch maximum; resolution 6 uses ~40%
          // less index memory with no practical recall difference for short
          // fields like titles (typically < 60 chars).
          resolution: 6,
        },
        {
          field: "aliases",
          tokenize: "full",
          optimize: true,
          resolution: 6,
        },
        {
          field: "keywords",
          tokenize: "full",
          optimize: true,
          resolution: 6,
        },
        {
          field: "content",
          tokenize: "forward",
          optimize: true,
          resolution: 5,
          minlength: 2,
        },
      ],
      store: [
        "id",
        "title",
        "aliases",
        "keywords",
        "path",
        "content",
        "type",
        "status",
      ],
    };

    this.index = new FlexSearch.Document(config);
  }

  async add(doc: SearchEntry) {
    this.taskQueue = this.taskQueue.then(async () => {
      if (!this.index) {
        this.log("warn", "Index was null during add(), re-initializing.");
        this.initIndex();
      }
      try {
        this.index.add(doc);
        this.docIds.add(doc.id);
        this.notifyChange();
      } catch (err) {
        this.log("error", `Failed to add document ${doc.id}`, err);
      }
    });
    return this.taskQueue;
  }

  async addBatch(docs: SearchEntry[]) {
    await this.addBatchProgressive(docs, {
      runId: "legacy",
      vaultId: "legacy",
      batchIndex: 0,
      indexedBefore: this.docCount,
      totalCount: null,
    });
  }

  async addBatchProgressive(
    docs: SearchEntry[],
    options: ProgressiveBatchOptions,
  ): Promise<ProgressiveBatchResult> {
    let result: ProgressiveBatchResult = {
      runId: options.runId,
      vaultId: options.vaultId,
      acceptedCount: 0,
      failedIds: [],
    };

    const task = this.taskQueue.then(async () => {
      if (!this.index) {
        this.log(
          "warn",
          "Index was null during addBatchProgressive(), re-initializing.",
        );
        this.initIndex();
      }
      let count = 0;
      const errors: string[] = [];
      for (const doc of docs) {
        try {
          this.index.add(doc);
          this.docIds.add(doc.id);
          count++;
        } catch (err) {
          this.log("error", `Failed to add document ${doc.id}`, err);
          errors.push(doc.id);
        }
      }
      if (errors.length > 0) {
        this.log(
          "warn",
          `Batch complete with ${errors.length} errors: ${errors.join(", ")}`,
        );
      }
      if (count > 0) {
        this.notifyChange();
      }
      result = {
        runId: options.runId,
        vaultId: options.vaultId,
        acceptedCount: count,
        failedIds: errors,
      };
    });
    this.taskQueue = task;
    await task;
    return result;
  }

  async remove(id: string) {
    this.taskQueue = this.taskQueue.then(async () => {
      if (!this.index) return;
      this.log("info", `Removing document: ${id}`);
      this.index.remove(id);
      this.docIds.delete(id);
      this.notifyChange();
    });
    return this.taskQueue;
  }

  private upsertFieldMatch(
    field: SearchField,
    item: any,
    rankIndex: number,
    resultsMap: Map<string, SearchResult>,
    rawQuery: string,
    rawQueryLower: string,
    significantTokens: readonly string[],
    options: SearchOptions,
    isStrict: boolean,
  ): void {
    const { id, doc: entry } = extractIdAndDoc(item);
    if (!id) {
      this.log("warn", `Could not extract ID from item:`, item);
      return;
    }
    if (entry?.status === "draft" && !options.includeDrafts) return;

    const currentScore = computeFieldScore(
      field,
      entry,
      rawQueryLower,
      significantTokens,
      isStrict,
      rankIndex,
    );
    const existing = resultsMap.get(id);
    if (!existing || currentScore > existing.score) {
      resultsMap.set(id as string, {
        id: id as string,
        title: entry?.title || id,
        type: entry?.type,
        path: entry?.path || "",
        matchType: field === "keywords" ? "content" : (field as any),
        score: currentScore,
        excerpt:
          field === "content"
            ? this.getExcerpt(entry?.content || "", rawQuery)
            : existing?.excerpt,
      });
    }
  }

  private collectFieldResults(
    rawResults: any[],
    resultsMap: Map<string, SearchResult>,
    rawQuery: string,
    rawQueryLower: string,
    significantTokens: readonly string[],
    options: SearchOptions,
    isStrict: boolean,
  ): void {
    for (const fieldResult of rawResults) {
      const field = fieldResult.field as SearchField;
      this.log(
        "info",
        `Field "${field}" returned ${fieldResult.result.length} matches.`,
      );
      for (let i = 0; i < fieldResult.result.length; i++) {
        this.upsertFieldMatch(
          field,
          fieldResult.result[i],
          i,
          resultsMap,
          rawQuery,
          rawQueryLower,
          significantTokens,
          options,
          isStrict,
        );
      }
    }
  }

  async search(
    query: string,
    options: SearchOptions = {},
  ): Promise<SearchResult[]> {
    if (!this.index) {
      this.log("warn", "Search called but index is null.");
      return [];
    }

    const limit = options.limit || 20;
    const fetchLimit = Math.max(limit * 4, 40);
    const effectiveQuery = stripStopWords(query);
    const rawQueryLower = query.trim().toLowerCase();
    const significantTokens = extractSignificantTokens(effectiveQuery);
    this.log(
      "info",
      `Searching ${this.docCount} documents for: "${effectiveQuery}" (limit: ${limit})`,
    );

    const resultsMap = new Map<string, SearchResult>();
    const strictResults = await this.index.searchAsync(effectiveQuery, {
      limit: fetchLimit,
      enrich: true,
      suggest: false,
    });
    this.log("info", `Raw field results count: ${strictResults.length}`);
    this.collectFieldResults(
      strictResults,
      resultsMap,
      query,
      rawQueryLower,
      significantTokens,
      options,
      true,
    );

    if (resultsMap.size < limit) {
      const suggestResults = await this.index.searchAsync(effectiveQuery, {
        limit: fetchLimit,
        enrich: true,
        suggest: true,
      });
      this.collectFieldResults(
        suggestResults,
        resultsMap,
        query,
        rawQueryLower,
        significantTokens,
        options,
        false,
      );
    }

    const processedResults = Array.from(resultsMap.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    this.log("info", `Total processed results: ${processedResults.length}`);
    return processedResults;
  }

  /**
   * Search and return results. If more than 100 results, returns a Transferable ArrayBuffer.
   */
  async searchOptimized(
    query: string,
    options: SearchOptions = {},
  ): Promise<SearchResult[] | { data: Uint8Array; isEncoded: true }> {
    const results = await this.search(query, options);

    if (results.length > 100) {
      const encoder = new TextEncoder();
      const encoded = encoder.encode(JSON.stringify(results));
      return Comlink.transfer({ data: encoded, isEncoded: true }, [
        encoded.buffer,
      ]) as any;
    }

    return results;
  }

  private getExcerpt(content: string, query: string): string {
    const lowerContent = content.toLowerCase();
    const lowerQuery = query.toLowerCase();
    const index = lowerContent.indexOf(lowerQuery);

    if (index === -1) return content.slice(0, 100);

    const start = Math.max(0, index - 40);
    const end = Math.min(content.length, index + query.length + 40);
    return (
      (start > 0 ? "..." : "") +
      content.slice(start, end) +
      (end < content.length ? "..." : "")
    );
  }

  clear() {
    this.taskQueue = this.taskQueue.then(async () => {
      this.log("info", "Clearing index...");
      this.docIds.clear();
      this.initIndex();
      this.notifyChange();
    });
    return this.taskQueue;
  }

  /**
   * Exports the index data as a set of key-value pairs.
   * FlexSearch exports are fragmented, so we collect them into an object.
   */
  async exportIndex(): Promise<Record<string, any>> {
    // Wait for all pending indexing tasks to finish
    await this.taskQueue;

    if (!this.index) return {};

    const data: Record<string, any> = { _docIds: Array.from(this.docIds) };
    let count = 0;

    // FlexSearch.Document.export is synchronous.
    this.index.export((key: any, value: any) => {
      if (key !== undefined && key !== null && value !== undefined) {
        data[key] = value;
        count++;
        // Periodic progress logging for large indexes
        if (count % 100 === 0) {
          this.log("info", `Exporting segments... (${count} so far)`);
        }
      }
    });

    this.log(
      "info",
      `Export complete. ${count} segments collected. Encoding...`,
    );

    const segments: Record<string, ArrayBuffer> = {};
    const transferables: ArrayBuffer[] = [];
    const encoder = new TextEncoder();
    let processed = 0;

    // Process segments individually to prevent massive V8 string allocation
    for (const [k, v] of Object.entries(data)) {
      const jsonStr = typeof v === "string" ? v : JSON.stringify(v);
      const buffer = encoder.encode(jsonStr).buffer;
      segments[k] = buffer;
      transferables.push(buffer);
      processed++;

      // Yield back to event loop every 50 segments so the worker can process search queries!
      if (processed % 50 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    this.log("info", `Encoding complete. Transferring binary payload...`);
    return Comlink.transfer(
      { isSegmented: true, segments, keyCount: count },
      transferables,
    );
  }

  /**
   * Serializes and compresses the index inside the worker. The compressed
   * bytes are transferred so the main thread only handles the DB write.
   */
  async exportIndexCompressed(): Promise<CompressedSearchIndex> {
    const segmented = await this.exportIndex();
    const keyCount = segmented.keyCount ?? 0;
    if (keyCount <= 1) {
      return {
        format: SEARCH_INDEX_COMPRESSION_FORMAT,
        data: new Uint8Array(),
        keyCount,
      };
    }

    const decoder = new TextDecoder();
    const segments: Record<string, string> = {};
    for (const [key, value] of Object.entries(segmented.segments ?? {})) {
      segments[key] =
        typeof value === "string" ? value : decoder.decode(value as any);
    }
    const serializable = {
      ...segmented,
      segments,
    };
    const compressed = compressSync(strToU8(JSON.stringify(serializable)));
    return Comlink.transfer(
      {
        format: SEARCH_INDEX_COMPRESSION_FORMAT,
        data: compressed,
        keyCount,
      },
      [compressed.buffer],
    );
  }

  /** Imports a worker-compressed index payload. */
  async importIndexCompressed(payload: CompressedSearchIndex): Promise<void> {
    if (
      !payload ||
      payload.format !== SEARCH_INDEX_COMPRESSION_FORMAT ||
      !payload.data
    ) {
      throw new Error("Unsupported search index compression format");
    }

    try {
      const parsed = JSON.parse(strFromU8(decompressSync(payload.data)));
      const docIds =
        parsed?.segments?._docIds === undefined
          ? null
          : JSON.parse(String(parsed.segments._docIds));
      if (!parsed?.isSegmented || !parsed.segments || !Array.isArray(docIds)) {
        throw new Error("invalid segmented payload");
      }
      await this.importIndex(parsed);
    } catch {
      throw new Error("Corrupt segmented search index payload");
    }
  }

  /**
   * Imports a previously exported index.
   */
  async importIndex(data: any): Promise<void> {
    this.taskQueue = this.taskQueue.then(async () => {
      let parsedData = data;

      if (
        data &&
        typeof data === "object" &&
        data.isSegmented &&
        data.segments
      ) {
        try {
          parsedData = {};
          const decoder = new TextDecoder();
          let processed = 0;

          // ⚡ Bolt Optimization: Replace Object.entries() with an imperative loop over keys to avoid allocating an intermediate array of tuples
          for (const k in data.segments) {
            if (!Object.prototype.hasOwnProperty.call(data.segments, k))
              continue;
            const value = data.segments[k];
            let buffer: any = value;
            let str: string;
            if (typeof buffer === "string") {
              str = buffer;
            } else {
              const isBinary =
                buffer &&
                typeof buffer === "object" &&
                (buffer instanceof ArrayBuffer ||
                  ArrayBuffer.isView(buffer) ||
                  buffer.constructor?.name === "ArrayBuffer" ||
                  buffer.constructor?.name === "Uint8Array" ||
                  "byteLength" in buffer);

              if (!isBinary) {
                if (Array.isArray(buffer)) {
                  buffer = new Uint8Array(buffer);
                } else {
                  buffer = bytesFromIndexedObject(buffer);
                }
              }
              str = decoder.decode(buffer);
            }
            if (k === "_docIds") {
              const docIdsJson = str.trim();
              if (!docIdsJson) {
                this.log(
                  "warn",
                  "Segmented index data is missing document IDs; skipping import.",
                );
                return;
              }
              parsedData[k] = JSON.parse(docIdsJson);
            } else {
              parsedData[k] = str;
            }
            processed++;

            // Yield back to event loop every 50 segments during heavy imports
            if (processed % 50 === 0) {
              await new Promise((r) => setTimeout(r, 0));
            }
          }
        } catch (e) {
          this.log("error", "Failed to decode segmented index data", e);
          return;
        }
      } else if (
        data &&
        typeof data === "object" &&
        data.isEncoded &&
        data.data
      ) {
        // Fallback for previous monolithic encoded format
        try {
          let buffer: any = data.data;
          let decoded: string;
          if (typeof buffer === "string") {
            decoded = buffer;
          } else {
            const isBinary =
              buffer &&
              typeof buffer === "object" &&
              (buffer instanceof ArrayBuffer ||
                ArrayBuffer.isView(buffer) ||
                buffer.constructor?.name === "ArrayBuffer" ||
                buffer.constructor?.name === "Uint8Array" ||
                "byteLength" in buffer);

            if (!isBinary) {
              if (Array.isArray(buffer)) {
                buffer = new Uint8Array(buffer);
              } else {
                buffer = bytesFromIndexedObject(buffer);
              }
            }
            decoded = new TextDecoder().decode(buffer);
          }
          parsedData = JSON.parse(decoded);
        } catch (e) {
          this.log("error", "Failed to decode imported index data", e);
          return;
        }
      }

      if (!this.index) this.initIndex();
      if (parsedData._docIds !== undefined) {
        this.docIds = new Set(parsedData._docIds);
      }

      let count = 0;
      for (const [key, value] of Object.entries(parsedData)) {
        if (key === "_docIds") continue;
        // FlexSearch import is synchronous
        this.index.import(key, value);
        count++;
      }
      this.log(
        "info",
        `Index imported with ${this.docCount} documents (${count} segments).`,
      );
      this.notifyChange();
    });
    return this.taskQueue;
  }
}

// Expose the worker interface
export function exposeSearchEngine(engine: SearchEngine) {
  Comlink.expose(engine);
}
