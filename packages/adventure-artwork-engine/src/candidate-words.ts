import { GENERATOR_FIELD_ALIASES } from "./generator-aliases";
import { normalizeArtworkCue } from "./cues";
import { normalizeCreatureCue } from "./creature-cues";
import { isDemandGenre, type ArtworkDemandGenre } from "./demand-telemetry";

export const CANDIDATE_WORD_PROTOCOL = 1;
export const MAX_CANDIDATE_WORDS = 4;
export const MIN_CANDIDATE_RUNS = 5;
export const MIN_CANDIDATE_DAYS = 2;
export const CANDIDATE_RETENTION_DAYS = 180;
export const CANDIDATE_TYPES = ["npc", "monster", "location"] as const;
export type CandidateType = (typeof CANDIDATE_TYPES)[number];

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
  visualCues: readonly unknown[] | undefined;
  title?: unknown;
  generatedText?: readonly unknown[];
  userText?: readonly unknown[];
}

function normalizeCandidateCue(
  raw: unknown,
  blocked: ReadonlySet<string>,
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const spaced = raw.trim().replace(/\s+/g, " ");
  const word = spaced.replace(/ /g, "-");
  if (!isCandidateWordShape(word)) return undefined;
  if (isKnownArtworkWord(spaced) || isKnownArtworkWord(word)) return undefined;
  const isBlocked =
    blocked.has(word) || word.split(/['-]/).some((part) => blocked.has(part));
  return isBlocked ? undefined : word;
}

/** Unknown words or short concepts the model reported, minus anything that could be a name or typed text. */
export function extractCandidateWords(input: CandidateWordInput): string[] {
  const blocked = new Set<string>([
    ...tokens(input.title),
    ...(input.generatedText ?? []).flatMap(capitalisedNameTokens),
    ...(input.userText ?? []).flatMap(tokens),
  ]);
  const words: string[] = [];
  for (const raw of input.visualCues ?? []) {
    const word = normalizeCandidateCue(raw, blocked);
    if (!word || words.includes(word)) continue;
    words.push(word);
    if (words.length === MAX_CANDIDATE_WORDS) break;
  }
  return words;
}

export interface CandidateReport {
  type: CandidateType;
  requestedGenre: ArtworkDemandGenre;
  words: string[];
}

/** Worker-side strict parse. Known words are dropped, which can leave zero words. */
export function parseCandidateReport(raw: unknown): CandidateReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const keys = ["protocol", "type", "requestedGenre", "words"];
  if (
    Object.keys(record).length !== keys.length ||
    Object.keys(record).some((key) => !keys.includes(key))
  )
    return null;
  const { protocol, type, requestedGenre, words } = record;
  if (protocol !== CANDIDATE_WORD_PROTOCOL) return null;
  if (!CANDIDATE_TYPES.some((t) => t === type)) return null;
  if (!isDemandGenre(requestedGenre)) return null;
  if (
    !Array.isArray(words) ||
    words.length < 1 ||
    words.length > MAX_CANDIDATE_WORDS ||
    !words.every(isCandidateWordShape)
  )
    return null;
  return {
    type: type as CandidateType,
    requestedGenre,
    words: [...new Set(words)].filter((w) => !isKnownArtworkWord(w)),
  };
}
