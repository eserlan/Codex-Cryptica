/**
 * Soft detector for look-alike and sound-alike person names in one cast (#6273).
 */

import { normName, sameName } from "../adventure-name";

export const CAST_NAME_PREFIX_MIN = 3;
export const CAST_NAME_VOWEL_PREFIX_MIN = 2;
export const CAST_NAME_EDIT_MIN_LENGTH = 3;
export const CAST_NAME_CROSS_SLOT_MIN = 3;
export const MAX_SIMILAR_NAME_WARNINGS = 6;
export const MAX_SIMILAR_NAME_CAST = 24;

export type SimilarCastNameKind =
  | "same-given"
  | "given-prefix"
  | "edit-distance"
  | "cross-slot";

export interface SimilarCastNameMatch {
  a: string;
  b: string;
  kind: SimilarCastNameKind;
  reason: string;
}

export interface SimilarCastNameOptions {
  keep?: readonly string[];
  userText?: string;
}

interface ParsedPersonName {
  raw: string;
  norm: string;
  given: string;
  surname: string;
}

const ASCII_VOWELS = new Set(["a", "e", "i", "o", "u", "y"]);

const FACTION_TOKENS = new Set([
  "guild",
  "order",
  "council",
  "court",
  "crew",
  "company",
  "watch",
  "guard",
  "syndicate",
  "cartel",
  "circle",
  "conclave",
  "league",
  "union",
  "clan",
  "society",
  "brotherhood",
  "sisterhood",
  "pact",
  "compact",
  "office",
  "bureau",
  "agency",
  "corps",
  "legion",
  "fleet",
  "band",
  "gang",
  "troop",
  "squad",
  "regiment",
  "ministry",
  "commission",
  "board",
  "committee",
  "church",
  "temple",
  "parish",
  "abbey",
  "cult",
  "sect",
  "choir",
  "clerks",
  "runners",
  "brokers",
  "merchants",
  "keepers",
  "wardens",
  "riders",
  "house",
  "family",
]);

const HONORIFICS = new Set([
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "doctor",
  "prof",
  "professor",
  "st",
  "saint",
  "sir",
  "dame",
  "lord",
  "lady",
  "captain",
  "capt",
  "sergeant",
  "sgt",
  "lieutenant",
  "lt",
  "corporal",
  "colonel",
  "general",
  "admiral",
  "marshal",
  "inspector",
  "detective",
  "constable",
  "sheriff",
  "warden",
  "judge",
  "magistrate",
  "mayor",
  "director",
  "chief",
  "commander",
  "agent",
  "envoy",
  "ambassador",
  "chancellor",
  "regent",
  "baron",
  "baroness",
  "count",
  "countess",
  "duke",
  "duchess",
  "prince",
  "princess",
  "king",
  "queen",
  "elder",
  "master",
  "mistress",
  "madam",
  "madame",
  "father",
  "mother",
  "brother",
  "sister",
  "abbot",
  "abbess",
  "priest",
  "deacon",
  "vicar",
  "friar",
  "monk",
  "clerk",
  "archivist",
  "steward",
  "broker",
  "factor",
  "foreman",
  "skipper",
  "old",
  "young",
]);

const PARTICLES = new Set([
  "de",
  "del",
  "della",
  "des",
  "den",
  "der",
  "van",
  "von",
  "la",
  "le",
  "el",
  "al",
  "da",
  "di",
  "du",
  "of",
  "the",
  "bin",
  "ibn",
  "ben",
  "ap",
  "ab",
]);

const normalizeToken = (token: string): string =>
  token
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}]/gu, "");

const isFactionName = (trimmed: string): boolean =>
  /['’]s\s+\S/u.test(trimmed) ||
  trimmed.split(/\s+/).some((w) => FACTION_TOKENS.has(normalizeToken(w)));

function parsePersonName(raw: unknown): ParsedPersonName | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || isFactionName(trimmed)) return null;

  const words = trimmed.split(/\s+/);
  while (words.length > 1 && HONORIFICS.has(normalizeToken(words[0]!))) {
    words.shift();
  }
  const cleaned = words.map(normalizeToken).filter(Boolean);
  if (cleaned.length === 0) return null;

  const withoutParticles = cleaned.filter((t) => !PARTICLES.has(t));
  const tokens = withoutParticles.length > 0 ? withoutParticles : cleaned;
  return {
    raw: trimmed,
    norm: normName(trimmed),
    given: tokens[0]!,
    surname: tokens.length >= 2 ? tokens[tokens.length - 1]! : "",
  };
}

function commonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) i++;
  return i;
}

const isAsciiLetter = (ch: string): boolean => ch >= "a" && ch <= "z";

function isAsciiVowelConsonantPrefix(a: string, b: string): boolean {
  if (commonPrefixLength(a, b) < CAST_NAME_VOWEL_PREFIX_MIN) return false;
  const first = a[0]!;
  const second = a[1]!;
  return (
    isAsciiLetter(first) &&
    isAsciiLetter(second) &&
    ASCII_VOWELS.has(first) &&
    !ASCII_VOWELS.has(second)
  );
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = curr;
  }
  return prev[n]!;
}

const hasOneLetterDiff = (a: string, b: string): boolean =>
  Boolean(a && b) &&
  a !== b &&
  a.length >= CAST_NAME_EDIT_MIN_LENGTH &&
  b.length >= CAST_NAME_EDIT_MIN_LENGTH &&
  levenshtein(a, b) === 1;

function hasCrossSlotPrefix(a: string, b: string): boolean {
  if (!a || !b) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= CAST_NAME_CROSS_SLOT_MIN && long.startsWith(short);
}

function isExactDuplicate(a: ParsedPersonName, b: ParsedPersonName): boolean {
  if (a.norm && b.norm) return a.norm === b.norm;
  return a.raw.toLowerCase() === b.raw.toLowerCase();
}

function matchPair(
  a: ParsedPersonName,
  b: ParsedPersonName,
): SimilarCastNameMatch | null {
  if (isExactDuplicate(a, b)) return null;
  if (a.given === b.given) {
    return {
      a: a.raw,
      b: b.raw,
      kind: "same-given",
      reason: `same given name "${a.given}"`,
    };
  }
  const prefix = commonPrefixLength(a.given, b.given);
  if (
    prefix >= CAST_NAME_PREFIX_MIN ||
    isAsciiVowelConsonantPrefix(a.given, b.given)
  ) {
    return {
      a: a.raw,
      b: b.raw,
      kind: "given-prefix",
      reason: `shared opening "${a.given.slice(0, prefix)}"`,
    };
  }
  if (hasOneLetterDiff(a.given, b.given)) {
    return {
      a: a.raw,
      b: b.raw,
      kind: "edit-distance",
      reason: "given names differ by one letter",
    };
  }
  if (hasOneLetterDiff(a.surname, b.surname)) {
    return {
      a: a.raw,
      b: b.raw,
      kind: "edit-distance",
      reason: "surnames differ by one letter",
    };
  }
  if (
    hasCrossSlotPrefix(a.given, b.surname) ||
    hasCrossSlotPrefix(a.surname, b.given)
  ) {
    return {
      a: a.raw,
      b: b.raw,
      kind: "cross-slot",
      reason: "one name echoes the start of the other's given name or surname",
    };
  }
  return null;
}

function parseCastNames(names: readonly string[]): ParsedPersonName[] {
  if (!Array.isArray(names)) return [];
  return names
    .map(parsePersonName)
    .filter((entry): entry is ParsedPersonName => entry !== null);
}

function forEachSimilarCastNamePair(
  parsed: readonly ParsedPersonName[],
  onMatch: (match: SimilarCastNameMatch) => boolean | void,
): void {
  for (let i = 0; i < parsed.length; i++) {
    for (let j = i + 1; j < parsed.length; j++) {
      const match = matchPair(parsed[i]!, parsed[j]!);
      if (match && onMatch(match) === false) return;
    }
  }
}

/** Find pairwise confusable person names in a cast list. */
export function findSimilarCastNamePairs(
  names: readonly string[],
): SimilarCastNameMatch[] {
  const matches: SimilarCastNameMatch[] = [];
  forEachSimilarCastNamePair(parseCastNames(names), (match) => {
    matches.push(match);
  });
  return matches;
}

const escapeRegExp = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function isFixedName(
  name: string,
  keep: readonly string[],
  userText: string,
): boolean {
  if (keep.some((k) => typeof k === "string" && sameName(name, k))) {
    return true;
  }
  if (!userText) return false;
  const pattern = escapeRegExp(name.trim()).replace(/\s+/g, "\\s+");
  return new RegExp(
    `(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])`,
    "u",
  ).test(userText);
}

/** Format soft warnings for confusable cast names, sparing fixed/user-supplied pairs. */
export function similarCastNameProblems(
  names: readonly string[],
  options: SimilarCastNameOptions = {},
): string[] {
  if (!Array.isArray(names)) return [];
  const keep = options.keep ?? [];
  const userText = options.userText ?? "";
  const parsed = parseCastNames(names.slice(0, MAX_SIMILAR_NAME_CAST));
  const fixedSet = new Set(
    parsed
      .filter((entry) => isFixedName(entry.raw, keep, userText))
      .map((entry) => entry.raw),
  );
  const warnings: string[] = [];
  forEachSimilarCastNamePair(parsed, (match) => {
    const aFixed = fixedSet.has(match.a);
    const bFixed = fixedSet.has(match.b);
    if (aFixed && bFixed) return;
    const action = aFixed
      ? `rename "${match.b}" (keep "${match.a}")`
      : bFixed
        ? `rename "${match.a}" (keep "${match.b}")`
        : "rename one of them so they have different first syllables and sounds";
    warnings.push(
      `cast names "${match.a}" and "${match.b}" are too alike (${match.reason}); ${action}`,
    );
    if (warnings.length >= MAX_SIMILAR_NAME_WARNINGS) return false;
  });
  return warnings;
}
