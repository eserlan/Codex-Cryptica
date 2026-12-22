export interface TextGuard {
  isSafe: (value: string) => boolean;
  safeText: (value: unknown) => string | null;
}
const MAX_GUARD_SAFE_CACHE = 4096;

export function setBoundedMapEntry<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxSize: number,
): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

/** Fail-closed visibility check: missing or unknown values default to hidden. */
export function isExplicitlyPlayerVisible(
  value: unknown,
): value is "player-visible" {
  return value === "player-visible";
}

export function createTextGuardFromMatchers(
  packageMatcher: ((text: string) => boolean) | null,
  sessionMatcher: (text: string) => boolean,
): TextGuard {
  const safeCache = new Map<string, boolean>();
  const isSafe = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) return false;
    const cached = safeCache.get(trimmed);
    if (cached !== undefined) return cached;
    const safe = !(
      (packageMatcher ? packageMatcher(trimmed) : false) ||
      sessionMatcher(trimmed)
    );
    if (safeCache.size >= MAX_GUARD_SAFE_CACHE) {
      safeCache.clear();
    }
    safeCache.set(trimmed, safe);
    return safe;
  };
  return {
    isSafe,
    safeText(value: unknown): string | null {
      if (typeof value !== "string") return null;
      const trimmed = value.trim();
      return trimmed && isSafe(trimmed) ? trimmed : null;
    },
  };
}

export function createTokenMatcher(
  corpusLower: string,
): (term: string) => boolean {
  const cache = new Map<string, boolean>();
  return (term: string) => {
    const norm = term.trim().toLowerCase();
    if (!norm) return false;
    const cached = cache.get(norm);
    if (cached !== undefined) return cached;
    const matched = mentionsToken(corpusLower, norm);
    cache.set(norm, matched);
    return matched;
  };
}

export function mentionsToken(corpusLower: string, term: string): boolean {
  const norm = term.trim().toLowerCase();
  if (!norm) return false;
  const escaped = norm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    "iu",
  ).test(corpusLower);
}

/** Keep only non-blank text accepted by the current player-visibility guard. */
export function safeTextValues(
  values: readonly unknown[],
  guard: TextGuard,
): string[] {
  return values
    .map((value) => guard.safeText(value))
    .filter((value): value is string => value !== null);
}
