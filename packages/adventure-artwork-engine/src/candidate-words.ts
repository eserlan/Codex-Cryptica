import { GENERATOR_FIELD_ALIASES } from "./generator-aliases";
import { normalizeArtworkCue } from "./cues";
import { normalizeCreatureCue } from "./creature-cues";
import { isDemandGenre, type ArtworkDemandGenre } from "./demand-telemetry";

export const CANDIDATE_WORD_PROTOCOL = 1;
export const MAX_CANDIDATE_WORDS = 4;
export const MIN_CANDIDATE_RUNS = 5;
export const MIN_CANDIDATE_DAYS = 2;
export const MIN_STRUCTURED_CANDIDATE_RUNS = 1;
export const MIN_STRUCTURED_CANDIDATE_DAYS = 1;
export const CANDIDATE_RETENTION_DAYS = 180;
export const CANDIDATE_TYPES = ["npc", "monster", "location"] as const;
export type CandidateType = (typeof CANDIDATE_TYPES)[number];

export const CANDIDATE_SOURCES = [
  "role",
  "ancestry",
  "visual-cue",
  "unknown",
] as const;
export type CandidateSource = (typeof CANDIDATE_SOURCES)[number];
export type ExtractedCandidateSource = Exclude<CandidateSource, "unknown">;

export function isCandidateSource(value: unknown): value is CandidateSource {
  return (
    typeof value === "string" &&
    (CANDIDATE_SOURCES as readonly string[]).includes(value)
  );
}

/** Priority order when resolving duplicates or capping candidates (lower wins). */
export const CANDIDATE_SOURCE_PRIORITY: Readonly<
  Record<CandidateSource, number>
> = {
  role: 0,
  ancestry: 1,
  "visual-cue": 2,
  unknown: 3,
};

export interface CandidateEntry {
  word: string;
  source: ExtractedCandidateSource;
}

export interface CandidateReportItem {
  word: string;
  source: CandidateSource;
}

const SHAPE = /^[a-z](?:[a-z]|['-](?=[a-z])){2,23}$/;
const STOPLIST = new Set(["the", "and", "with", "none", "unknown"]);

/** Lowercase letters, one hyphen or apostrophe between letters, 3-24 characters. */
export function isCandidateWordShape(word: unknown): word is string {
  return typeof word === "string" && SHAPE.test(word) && !STOPLIST.has(word);
}

function isKnownForm(lower: string): boolean {
  return (
    normalizeArtworkCue(lower) !== undefined ||
    normalizeCreatureCue(lower).length > 0 ||
    GENERATOR_FIELD_ALIASES.has(lower)
  );
}

/** The single vocabulary seam. Everything that asks "do we know this word?" comes here. */
export function isKnownArtworkWord(word: string): boolean {
  const spaced = word.trim().toLowerCase().replace(/\s+/g, " ");
  if (!spaced) return false;
  if (isKnownForm(spaced)) return true;
  if (spaced.includes(" ")) {
    const hyphenated = spaced.replace(/ /g, "-");
    if (isKnownForm(hyphenated)) return true;
  }
  if (spaced.includes("-")) {
    const unhyphenated = spaced.replace(/-/g, " ");
    if (isKnownForm(unhyphenated)) return true;
  }
  return false;
}

const WORD = /[A-Za-z][A-Za-z'-]*/g;
function tokens(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const out: string[] = [];
  for (const match of text.matchAll(WORD)) {
    const token = match[0].toLowerCase().replace(/^['-]+|['-]+$/g, "");
    if (!token) continue;
    out.push(token);
    for (const part of token.split(/['-]/)) if (part) out.push(part);
  }
  return out;
}

const OPENERS = /^[*_"'([]+$/;
const LINE_TOKEN = /([A-Za-z][A-Za-z'-]*)|([.!?:]+\s*)|\S/g;

function lineNameTokens(line: string, found: Set<string>) {
  const body = line.replace(/^[\s#*>\-+]+/, "");
  let atStart = true;
  for (const [raw, word, stop] of body.matchAll(LINE_TOKEN)) {
    if (stop) atStart = true;
    else if (!word) atStart &&= OPENERS.test(raw);
    else {
      if (!atStart && /^[A-Z]/.test(word))
        for (const token of tokens(word)) found.add(token);
      atStart = false;
    }
  }
}

/**
 * Lowercased tokens that appear capitalised somewhere other than the start of a
 * sentence, line, heading, list item or bold label. Conservative on purpose.
 */
export function capitalisedNameTokens(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const found = new Set<string>();
  for (const line of text.split(/\r?\n/)) lineNameTokens(line, found);
  return [...found];
}

export interface CandidateWordInput {
  visualCues?: readonly unknown[] | undefined;
  roles?: readonly unknown[];
  ancestries?: readonly unknown[];
  curatedRoles?: readonly unknown[];
  curatedAncestries?: readonly unknown[];
  blockedNames?: readonly unknown[];
  title?: unknown;
  generatedText?: readonly unknown[];
  userText?: readonly unknown[];
}

function normalizeCandidateCue(
  raw: unknown,
  blocked: ReadonlySet<string>,
  options?: { lowercase?: boolean },
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().replace(/\s+/g, " ");
  const spaced = options?.lowercase ? trimmed.toLowerCase() : trimmed;
  const word = spaced.replace(/ /g, "-");
  if (!isCandidateWordShape(word)) return undefined;
  if (isKnownArtworkWord(spaced) || isKnownArtworkWord(word)) return undefined;
  const isBlocked =
    blocked.has(word) || word.split(/['-]/).some((part) => blocked.has(part));
  return isBlocked ? undefined : word;
}

/**
 * Unknown structured concepts (roles, ancestries) and AI visual cues, tagged
 * with origin and prioritised (`role` -> `ancestry` -> `visual-cue`) within
 * `MAX_CANDIDATE_WORDS`, minus anything that could be a name or typed text.
 */
export function extractCandidateEntries(
  input: CandidateWordInput,
): CandidateEntry[] {
  const userBlocked = new Set<string>((input.userText ?? []).flatMap(tokens));
  const visualBlocked = new Set<string>([
    ...tokens(input.title),
    ...(input.blockedNames ?? []).flatMap(tokens),
    ...(input.generatedText ?? []).flatMap(capitalisedNameTokens),
    ...userBlocked,
  ]);
  const entries: CandidateEntry[] = [];
  const seen = new Set<string>();

  const pushBucket = (
    items: readonly unknown[] | undefined,
    source: ExtractedCandidateSource,
    blocked: ReadonlySet<string>,
    lowercase: boolean,
  ) => {
    for (const raw of items ?? []) {
      if (entries.length >= MAX_CANDIDATE_WORDS) return;
      const word = normalizeCandidateCue(raw, blocked, { lowercase });
      if (!word || seen.has(word)) continue;
      seen.add(word);
      entries.push({ word, source });
    }
  };

  pushBucket(input.curatedRoles, "role", userBlocked, true);
  pushBucket(input.roles, "role", visualBlocked, true);
  pushBucket(input.curatedAncestries, "ancestry", userBlocked, true);
  pushBucket(input.ancestries, "ancestry", visualBlocked, true);
  pushBucket(input.visualCues, "visual-cue", visualBlocked, false);
  return entries;
}

/** Unknown words or short concepts the model reported, minus anything that could be a name or typed text. */
export function extractCandidateWords(input: CandidateWordInput): string[] {
  return extractCandidateEntries(input).map((entry) => entry.word);
}

export interface CandidateReport {
  type: CandidateType;
  requestedGenre: ArtworkDemandGenre;
  words: string[];
  entries: CandidateReportItem[];
}

const BASE_REPORT_KEYS = ["protocol", "type", "requestedGenre", "words"];

function hasExpectedReportKeys(
  record: Record<string, unknown>,
  hasSources: boolean,
): boolean {
  const keys = Object.keys(record);
  const expected = hasSources
    ? [...BASE_REPORT_KEYS, "sources"]
    : BASE_REPORT_KEYS;
  return (
    keys.length === expected.length &&
    keys.every((key) => expected.includes(key))
  );
}

function isValidCandidateWordList(words: unknown): words is string[] {
  return (
    Array.isArray(words) &&
    words.length >= 1 &&
    words.length <= MAX_CANDIDATE_WORDS &&
    words.every(isCandidateWordShape)
  );
}

function isValidReportSources(
  sources: unknown,
  expectedLength: number,
): sources is CandidateSource[] {
  return (
    Array.isArray(sources) &&
    sources.length === expectedLength &&
    sources.every(isCandidateSource)
  );
}

function dedupeCandidateEntries(
  words: readonly string[],
  sources: readonly CandidateSource[] | null,
): CandidateReportItem[] {
  const resolved = new Map<string, CandidateSource>();
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;
    if (isKnownArtworkWord(word)) continue;
    const source: CandidateSource = sources ? sources[i]! : "unknown";
    const existing = resolved.get(word);
    if (
      existing === undefined ||
      CANDIDATE_SOURCE_PRIORITY[source] < CANDIDATE_SOURCE_PRIORITY[existing]
    ) {
      resolved.set(word, source);
    }
  }
  return [...resolved.entries()].map(([word, source]) => ({ word, source }));
}

/** Worker-side strict parse. Known words are dropped, which can leave zero words. */
export function parseCandidateReport(raw: unknown): CandidateReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const hasSources = Object.hasOwn(record, "sources");
  if (!hasExpectedReportKeys(record, hasSources)) return null;

  const { protocol, type, requestedGenre, words, sources } = record;
  if (protocol !== CANDIDATE_WORD_PROTOCOL) return null;
  if (!CANDIDATE_TYPES.some((t) => t === type)) return null;
  if (!isDemandGenre(requestedGenre)) return null;
  if (!isValidCandidateWordList(words)) return null;
  if (hasSources && !isValidReportSources(sources, words.length)) return null;

  const entries = dedupeCandidateEntries(
    words,
    hasSources ? (sources as CandidateSource[]) : null,
  );
  return {
    type: type as CandidateType,
    requestedGenre,
    words: entries.map((entry) => entry.word),
    entries,
  };
}
