import { normalizeEntityLabel, normalizeEntityLabels } from "schema";
import { MAX_REPLY_CHARS, type VaultNoteSummary } from "./types";

export const DEFAULT_SEARCH_LIMIT = 10;
const MAX_SEARCH_PAGE_LIMIT = 50;
const MAX_SEARCH_FILTER_LABELS = 20;
const MAX_ENTITY_TYPE_CHARS = 64;
const MAX_SEARCH_QUERY_CHARS = 300;
export const READ_BATCH_SIZE = 16;
export const MAX_UNFILTERED_CANDIDATES = 200;

const CURSOR_RE = /^(0|[1-9]\d{0,5})$/;
const CONTROL_CHAR_RE = /[\r\n\0]/;
const ALLOWED_SEARCH_KEYS = new Set([
  "query",
  "labels",
  "labelMatch",
  "type",
  "limit",
  "cursor",
]);

export interface SearchEntitiesRequest {
  query: string;
  labels?: string[];
  labelMatch: "all" | "any";
  type?: string;
  limit: number;
  offset: number;
  structured: boolean;
}

const legacyRequest = (query: string): SearchEntitiesRequest => ({
  query,
  labelMatch: "all",
  limit: DEFAULT_SEARCH_LIMIT,
  offset: 0,
  structured: false,
});

function parseJsonPlainObject(value: string): Record<string, unknown> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function parseQueryField(obj: Record<string, unknown>): string | null {
  if (!Object.hasOwn(obj, "query")) return "";
  const val = obj.query;
  return typeof val === "string" && val.length <= MAX_SEARCH_QUERY_CHARS
    ? val
    : null;
}

function parseLabelsField(
  obj: Record<string, unknown>,
): string[] | undefined | null {
  if (!Object.hasOwn(obj, "labels")) return undefined;
  const raw = obj.labels;
  if (
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > MAX_SEARCH_FILTER_LABELS
  ) {
    return null;
  }
  if (raw.some((item) => normalizeEntityLabel(item) === null)) return null;
  return normalizeEntityLabels(raw);
}

function parseLabelMatchField(
  obj: Record<string, unknown>,
  hasLabels: boolean,
): "all" | "any" | null {
  if (!Object.hasOwn(obj, "labelMatch")) return "all";
  if (!hasLabels) return null;
  return obj.labelMatch === "all" || obj.labelMatch === "any"
    ? obj.labelMatch
    : null;
}

function parseTypeField(
  obj: Record<string, unknown>,
): string | undefined | null {
  if (!Object.hasOwn(obj, "type")) return undefined;
  const raw = obj.type;
  if (
    typeof raw !== "string" ||
    CONTROL_CHAR_RE.test(raw) ||
    raw.length > MAX_ENTITY_TYPE_CHARS
  ) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed ? trimmed.toLowerCase() : null;
}

function parseLimitField(obj: Record<string, unknown>): number | null {
  if (!Object.hasOwn(obj, "limit")) return DEFAULT_SEARCH_LIMIT;
  const raw = obj.limit;
  return typeof raw === "number" &&
    Number.isInteger(raw) &&
    raw >= 1 &&
    raw <= MAX_SEARCH_PAGE_LIMIT
    ? raw
    : null;
}

function parseOffsetField(obj: Record<string, unknown>): number | null {
  if (!Object.hasOwn(obj, "cursor")) return 0;
  const raw = obj.cursor;
  return typeof raw === "string" && CURSOR_RE.test(raw) ? Number(raw) : null;
}

/**
 * Parses a `search_entities` command value. Raw non-JSON strings (including
 * brace-prefixed literal text that is not valid JSON) are treated as legacy
 * text queries; valid JSON objects are strictly validated and return `null` on
 * any schema or range violation.
 */
export function parseSearchEntitiesArgs(
  value: string,
): SearchEntitiesRequest | null {
  if (!value.trimStart().startsWith("{")) return legacyRequest(value);
  const obj = parseJsonPlainObject(value);
  if (!obj) return legacyRequest(value);
  if (Object.keys(obj).some((key) => !ALLOWED_SEARCH_KEYS.has(key))) {
    return null;
  }
  const query = parseQueryField(obj);
  const labels = parseLabelsField(obj);
  const type = parseTypeField(obj);
  const limit = parseLimitField(obj);
  const offset = parseOffsetField(obj);
  const labelMatch = parseLabelMatchField(obj, Array.isArray(labels));
  if (
    query === null ||
    labels === null ||
    type === null ||
    limit === null ||
    offset === null ||
    labelMatch === null
  ) {
    return null;
  }
  if (!query.trim() && !labels && !type) return null;

  const structured = Boolean(
    labels ||
    type ||
    Object.hasOwn(obj, "limit") ||
    Object.hasOwn(obj, "cursor"),
  );
  return { query, labels, labelMatch, type, limit, offset, structured };
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Deterministic code-unit ordering: lowercased title, raw title, then id. */
export function compareByTitleAndId(
  a: { title: string; id: string },
  b: { title: string; id: string },
): number {
  return (
    compareCodeUnits(a.title.toLowerCase(), b.title.toLowerCase()) ||
    compareCodeUnits(a.title, b.title) ||
    compareCodeUnits(a.id, b.id)
  );
}

/** Checks whether a vault entry summary satisfies label and type filters. */
export function matchesNoteFilters(
  entry: VaultNoteSummary,
  req: SearchEntitiesRequest,
): boolean {
  if (req.type !== undefined && entry.type.trim().toLowerCase() !== req.type) {
    return false;
  }
  if (req.labels !== undefined) {
    const present = new Set(normalizeEntityLabels(entry.labels));
    const ok =
      req.labelMatch === "any"
        ? req.labels.some((label) => present.has(label))
        : req.labels.every((label) => present.has(label));
    if (!ok) return false;
  }
  return true;
}

/**
 * Formats one bounded page of search results within `maxReplyChars - 200`
 * measured after double JSON serialisation. `null` items represent entries
 * that vanished while reading and advance `nextCursor` without emitting rows.
 */
export function formatSearchPage(
  items: Array<object | null>,
  offset: number,
  total: number,
  maxReplyChars = MAX_REPLY_CHARS,
): string {
  if (offset >= total || items.length === 0) {
    return JSON.stringify({ results: [], truncated: false });
  }
  const budget = Math.max(0, maxReplyChars - 200);
  const maxCursor = String(offset + items.length);
  const envelopeOverhead = JSON.stringify(
    JSON.stringify({ results: [], truncated: true, nextCursor: maxCursor }),
  ).length;
  let running = envelopeOverhead;
  let consumed = 0;
  let brokeOnBudget = false;
  const results: object[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item === null) {
      consumed = i + 1;
      continue;
    }
    const itemDoubleLen = JSON.stringify(JSON.stringify(item)).length - 2;
    const comma = results.length > 0 ? 1 : 0;
    if (running + comma + itemDoubleLen > budget) {
      brokeOnBudget = true;
      break;
    }
    running += comma + itemDoubleLen;
    results.push(item);
    consumed = i + 1;
  }
  const nextOffset = offset + consumed;
  // Guard against returning an unchanged cursor when a single item exceeds a tiny budget.
  const truncated =
    nextOffset < total && !(brokeOnBudget && results.length === 0);
  return JSON.stringify({
    results,
    truncated,
    ...(truncated ? { nextCursor: String(nextOffset) } : {}),
  });
}
