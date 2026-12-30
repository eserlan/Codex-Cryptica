export const MAX_ENTITY_ALIAS_CHARS = 240;

const CONTROL_CHAR_RE = /[\r\n\0]/;

export function normalizeEntityAlias(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (CONTROL_CHAR_RE.test(trimmed)) return null;
  const normalized = trimmed.normalize("NFC").replace(/\s+/g, " ");
  if (normalized.length === 0 || normalized.length > MAX_ENTITY_ALIAS_CHARS) {
    return null;
  }
  return normalized;
}

export function normalizeEntityAliasKey(raw: unknown): string | null {
  const normalized = normalizeEntityAlias(raw);
  return normalized === null ? null : normalized.toLowerCase();
}

export function normalizeEntityAliases(
  raw: readonly unknown[] | undefined | null,
): string[] {
  if (!raw || raw.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw) {
    const normalized = normalizeEntityAlias(value);
    if (normalized === null) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
  }
  return out;
}
