export const MAX_ENTITY_LABEL_CHARS = 64;

const CONTROL_CHAR_RE = /[\r\n\0]/;

/**
 * Normalises a single entity label by trimming surrounding whitespace and
 * lowercasing, rejecting non-strings, blank values, control characters, and
 * values exceeding `MAX_ENTITY_LABEL_CHARS`.
 */
export function normalizeEntityLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_ENTITY_LABEL_CHARS) return null;
  if (CONTROL_CHAR_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/**
 * Normalises a list of entity labels, dropping invalid or over-long values and
 * deduplicating case-insensitively while preserving first-seen order.
 */
export function normalizeEntityLabels(
  raw: readonly unknown[] | undefined | null,
): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    const label = normalizeEntityLabel(item);
    if (label !== null) seen.add(label);
  }
  return [...seen];
}
