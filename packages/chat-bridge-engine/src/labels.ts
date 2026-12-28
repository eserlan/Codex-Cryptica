import { normalizeEntityLabels } from "schema";
import { MAX_REPLY_CHARS, type VaultLabelSummary } from "./types";

const DEFAULT_LIST_LABELS_LIMIT = 100;
const MAX_LIST_LABELS_LIMIT = 200;

const CURSOR_RE = /^(0|[1-9]\d{0,5})$/;

/**
 * Aggregates canonical entity labels across a collection of entries, counting
 * distinct entities per label and how many of those are hidden from players.
 */
export function aggregateLabels(
  entries: Iterable<{ labels?: readonly unknown[]; hidden: boolean }>,
): VaultLabelSummary[] {
  const counts = new Map<string, VaultLabelSummary>();
  for (const entry of entries) {
    const labels = normalizeEntityLabels(entry.labels);
    for (const label of labels) {
      let summary = counts.get(label);
      if (!summary) {
        summary = { label, count: 0, hiddenCount: 0 };
        counts.set(label, summary);
      }
      summary.count += 1;
      if (entry.hidden) summary.hiddenCount += 1;
    }
  }
  return [...counts.values()].sort(
    (a, b) =>
      b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0),
  );
}

function parseJsonObject(value: string): Record<string, unknown> | null {
  const trimmed = value.trim();
  if (!trimmed) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function parseLimit(val: unknown): number | null {
  return typeof val === "number" &&
    Number.isInteger(val) &&
    val >= 1 &&
    val <= MAX_LIST_LABELS_LIMIT
    ? val
    : null;
}

function parseOffset(val: unknown): number | null {
  return typeof val === "string" && CURSOR_RE.test(val) ? Number(val) : null;
}

/**
 * Parses `list_labels` JSON arguments, accepting `""` or `"{}"` as defaults
 * and rejecting unknown keys, invalid limits, or malformed cursors.
 */
export function parseListLabelsArgs(
  value: string,
): { limit: number; offset: number } | null {
  const obj = parseJsonObject(value);
  if (!obj) return null;
  for (const key of Object.keys(obj)) {
    if (key !== "limit" && key !== "cursor") return null;
  }
  const limit = Object.hasOwn(obj, "limit")
    ? parseLimit(obj.limit)
    : DEFAULT_LIST_LABELS_LIMIT;
  const offset = Object.hasOwn(obj, "cursor") ? parseOffset(obj.cursor) : 0;
  return limit !== null && offset !== null ? { limit, offset } : null;
}

/**
 * Formats one bounded page of label summaries within `maxReplyChars - 200`
 * measured after double JSON serialisation, omitting `hiddenCount` when `0`.
 */
export function formatListLabelsPage(
  summaries: VaultLabelSummary[],
  args: { limit: number; offset: number },
  maxReplyChars = MAX_REPLY_CHARS,
): string {
  const { limit, offset } = args;
  if (offset >= summaries.length || limit <= 0) {
    return JSON.stringify({ labels: [], truncated: false });
  }
  const budget = Math.max(0, maxReplyChars - 200);
  const end = Math.min(summaries.length, offset + limit);
  const maxCursor = String(end);
  const envelopeOverhead = JSON.stringify(
    JSON.stringify({ labels: [], truncated: true, nextCursor: maxCursor }),
  ).length;
  let running = envelopeOverhead;
  const page: Array<{ label: string; count: number; hiddenCount?: number }> =
    [];
  for (let i = offset; i < end; i++) {
    const { label, count, hiddenCount } = summaries[i];
    const item = {
      label,
      count,
      ...(hiddenCount > 0 ? { hiddenCount } : {}),
    };
    const itemDoubleLen = JSON.stringify(JSON.stringify(item)).length - 2;
    const comma = page.length > 0 ? 1 : 0;
    if (running + comma + itemDoubleLen > budget) break;
    running += comma + itemDoubleLen;
    page.push(item);
  }
  const nextOffset = offset + page.length;
  const truncated = nextOffset < summaries.length;
  return JSON.stringify({
    labels: page,
    truncated,
    ...(truncated ? { nextCursor: String(nextOffset) } : {}),
  });
}
