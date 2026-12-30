import {
  computeCursorFingerprint,
  decodeScopedCursor,
  encodeScopedCursor,
  normalizeEntityLabels,
  SCOPED_CURSOR_PREFIX,
} from "schema";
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

function parseCursor(
  val: unknown,
): { offset: number; rawCursor?: string } | null {
  if (typeof val !== "string") return null;
  if (CURSOR_RE.test(val)) return { offset: Number(val), rawCursor: val };
  if (val.startsWith(SCOPED_CURSOR_PREFIX) && val.length <= 512) {
    return { offset: 0, rawCursor: val };
  }
  return null;
}

/**
 * Parses `list_labels` JSON arguments, accepting `""` or `"{}"` as defaults
 * and rejecting unknown keys, invalid limits, or malformed cursors.
 */
export function parseListLabelsArgs(
  value: string,
): { limit: number; offset: number; rawCursor?: string } | null {
  const obj = parseJsonObject(value);
  if (!obj) return null;
  for (const key of Object.keys(obj)) {
    if (key !== "limit" && key !== "cursor") return null;
  }
  const limit = Object.hasOwn(obj, "limit")
    ? parseLimit(obj.limit)
    : DEFAULT_LIST_LABELS_LIMIT;
  const cursor = Object.hasOwn(obj, "cursor")
    ? parseCursor(obj.cursor)
    : { offset: 0 };
  return limit !== null && cursor !== null
    ? {
        limit,
        offset: cursor.offset,
        ...(cursor.rawCursor !== undefined
          ? { rawCursor: cursor.rawCursor }
          : {}),
      }
    : null;
}

export function computeLabelsCursorFingerprint(): Promise<string> {
  return computeCursorFingerprint("list_labels");
}

export async function resolveLabelsCursor(
  args: { offset: number; rawCursor?: string },
  options?: { vaultId?: string; scoped?: boolean },
): Promise<
  | { ok: true; offset: number; fp?: string }
  | { ok: false; errorCode: "invalid_cursor" }
> {
  const isScoped = Boolean(options?.scoped);
  if (!isScoped && args.rawCursor === undefined) {
    return { ok: true, offset: args.offset };
  }
  if (
    !isScoped &&
    args.rawCursor !== undefined &&
    !args.rawCursor.startsWith(SCOPED_CURSOR_PREFIX)
  ) {
    return { ok: true, offset: args.offset };
  }
  const vaultId = options?.vaultId;
  if (!vaultId) return { ok: false, errorCode: "invalid_cursor" };
  const fp = await computeLabelsCursorFingerprint();
  if (args.rawCursor === undefined) return { ok: true, offset: 0, fp };
  const decoded = decodeScopedCursor(
    args.rawCursor,
    vaultId,
    "list_labels",
    fp,
  );
  return decoded.ok ? { ok: true, offset: decoded.offset, fp } : decoded;
}

export interface LabelsPageScope {
  vaultId: string;
  fp: string;
  includeVaultId?: boolean;
}

/**
 * Formats one bounded page of label summaries within `maxReplyChars - 200`
 * measured after double JSON serialisation, omitting `hiddenCount` when `0`.
 */
export function formatListLabelsPage(
  summaries: VaultLabelSummary[],
  args: { limit: number; offset: number },
  maxReplyChars = MAX_REPLY_CHARS,
  scope?: LabelsPageScope,
): string {
  const { limit, offset } = args;
  const vaultField =
    scope?.includeVaultId && scope.vaultId ? { vaultId: scope.vaultId } : {};
  const encodeCursor = (nextOffset: number) =>
    scope
      ? encodeScopedCursor({
          v: 2,
          vaultId: scope.vaultId,
          tool: "list_labels",
          offset: nextOffset,
          fp: scope.fp,
        })
      : String(nextOffset);
  if (offset >= summaries.length || limit <= 0) {
    return JSON.stringify({ ...vaultField, labels: [], truncated: false });
  }
  const budget = Math.max(0, maxReplyChars - 200);
  const end = Math.min(summaries.length, offset + limit);
  const maxCursor = encodeCursor(end);
  const envelopeOverhead = JSON.stringify(
    JSON.stringify({
      ...vaultField,
      labels: [],
      truncated: true,
      nextCursor: maxCursor,
    }),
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
    ...vaultField,
    labels: page,
    truncated,
    ...(truncated ? { nextCursor: encodeCursor(nextOffset) } : {}),
  });
}
