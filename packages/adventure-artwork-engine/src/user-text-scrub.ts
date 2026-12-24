import { SAFE_GENERIC_CUE_TOKENS, TITLE_STOPWORDS } from "./static-lexicon";

const WORD = /[A-Za-z][A-Za-z'\u2019-]*/g;
const OPENERS = /^[*_"'([]+$/;
const LINE_TOKEN = /([A-Za-z][A-Za-z'\u2019-]*)|([.!?:]+\s*)|\S/g;
const RUN_TOKEN = /([A-Za-z][A-Za-z'-]*)|([ \t\u00a0]+)|([^\sA-Za-z]+)/g;

const EMAIL_RE = /\b[A-Za-z0-9._'%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\b/g;
const URL_OR_DOMAIN_RE =
  /\b(?:https?:\/\/|www\.)[^\s<>"')]+|\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|org|net|io|gg|co|uk|dev|app|test|example|info|biz|me|ai|edu|gov|tv|cc|de|fr|no|se|ca|au|us|eu|xyz|site|online|store|cloud|page|link|invalid|local)\b(?:\/[^\s<>"')]*)?/gi;
const HANDLE_RE = /(?<![A-Za-z0-9._%+-])@[A-Za-z0-9][A-Za-z0-9._-]{0,63}/g;
const DIGIT_CHUNK_RE = /\S*\d\S*/g;

export interface NameBlocklist {
  readonly phrases: ReadonlySet<string>;
  readonly tokens: ReadonlySet<string>;
}

export interface UserTextBlocklistInput {
  readonly userText: readonly unknown[];
  readonly unsafeCustomConcepts: readonly unknown[];
  readonly safeConceptTokens: ReadonlySet<string>;
  readonly lowercaseEvidence: ReadonlySet<string>;
  readonly exemptTokens: ReadonlySet<string>;
}

function normaliseApostrophes(text: string): string {
  return text.replace(/[\u2018\u2019]/g, "'");
}

function addWordTokenVariants(rawWord: string, out: Set<string>): void {
  const token = rawWord
    .toLowerCase()
    .replace(/'s\b/g, "")
    .replace(/^['-]+|['-]+$/g, "");
  if (token.length < 2) return;
  if (token.includes("'")) {
    const hyphenated = token.replace(/'+/g, "-").replace(/^-+|-+$/g, "");
    const collapsed = token.replace(/'+/g, "");
    if (hyphenated.length >= 2) out.add(hyphenated);
    if (collapsed.length >= 2) out.add(collapsed);
  } else {
    out.add(token);
  }
  for (const part of token.split(/['-]/)) {
    if (part.length >= 2) out.add(part);
  }
}

export function extractWordTokens(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const out = new Set<string>();
  for (const match of normaliseApostrophes(text).matchAll(WORD)) {
    addWordTokenVariants(match[0], out);
  }
  return [...out];
}

export function collectLineNameTokens(line: string, found: Set<string>): void {
  const body = normaliseApostrophes(line).replace(/^[\s#*>\-+]+/, "");
  let atStart = true;
  for (const [raw, word, stop] of body.matchAll(LINE_TOKEN)) {
    if (stop) atStart = true;
    else if (!word) atStart &&= OPENERS.test(raw);
    else {
      if (!atStart && /^[A-Z]/.test(word)) {
        for (const token of extractWordTokens(word)) found.add(token);
      }
      atStart = false;
    }
  }
}

export function lowercaseWordTokens(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const out = new Set<string>();
  for (const match of normaliseApostrophes(text).matchAll(WORD)) {
    if (/^[a-z][a-z'-]*$/.test(match[0])) {
      addWordTokenVariants(match[0], out);
    }
  }
  return [...out];
}

export function isBlockedCue(
  cue: string,
  blocked: ReadonlySet<string>,
): boolean {
  if (blocked.has(cue)) return true;
  const collapsed = cue.replace(/['-]/g, "");
  if (collapsed.length >= 2 && blocked.has(collapsed)) return true;
  return cue
    .split(/['-]/)
    .some((part) => part.length >= 2 && blocked.has(part));
}

function toSlugPhrase(raw: string): string {
  return raw.replace(/[^a-z]+/g, "-").replace(/^-+|-+$/g, "");
}

function addSlugPhraseVariants(raw: string, phrases: Set<string>): void {
  const normalized = normaliseApostrophes(raw).toLowerCase();
  for (const candidate of [
    toSlugPhrase(normalized.replace(/'s\b/g, "")),
    toSlugPhrase(normalized.replace(/'+/g, "")),
    toSlugPhrase(normalized),
  ]) {
    if (candidate.includes("-")) phrases.add(candidate);
  }
}

export function buildNameBlocklist(
  values: readonly unknown[],
  exemptTokens?: ReadonlySet<string>,
): NameBlocklist {
  const phrases = new Set<string>();
  const tokens = new Set<string>();
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    addSlugPhraseVariants(raw, phrases);
    for (const token of extractWordTokens(raw)) {
      if (TITLE_STOPWORDS.has(token) || exemptTokens?.has(token)) continue;
      tokens.add(token);
    }
  }
  return { phrases, tokens };
}

export function isBlockedByNameList(cue: string, list: NameBlocklist): boolean {
  if (isBlockedCue(cue, list.tokens)) return true;
  const wrapped = `-${cue}-`;
  for (const phrase of list.phrases) {
    if (wrapped.includes(`-${phrase}-`)) return true;
  }
  return false;
}

function isSafeUserToken(token: string): boolean {
  if (TITLE_STOPWORDS.has(token) || SAFE_GENERIC_CUE_TOKENS.has(token)) {
    return true;
  }
  const parts = token.split("-");
  return (
    parts.length > 1 && parts.every((part) => SAFE_GENERIC_CUE_TOKENS.has(part))
  );
}

function addPatternTokens(
  text: string,
  pattern: RegExp,
  separatorPattern: RegExp,
  blocked: Set<string>,
): void {
  for (const match of text.matchAll(pattern)) {
    for (const token of extractWordTokens(
      match[0].replace(separatorPattern, " "),
    )) {
      blocked.add(token);
    }
  }
}

function addCollapsedAlpha(
  raw: string,
  stripPattern: RegExp,
  blocked: Set<string>,
): void {
  const collapsed = raw.replace(stripPattern, "").toLowerCase();
  if (/^[a-z]{2,}$/.test(collapsed)) blocked.add(collapsed);
}

function addPiiFromText(normalised: string, blocked: Set<string>): void {
  for (const match of normalised.matchAll(EMAIL_RE)) {
    const [local = ""] = match[0].split("@");
    for (const token of extractWordTokens(match[0].replace(/[_.+]/g, " "))) {
      blocked.add(token);
    }
    addCollapsedAlpha(local, /[_.+'-]+/g, blocked);
  }

  addPatternTokens(normalised, URL_OR_DOMAIN_RE, /[_.+/:?#=&%]+/g, blocked);

  for (const match of normalised.matchAll(HANDLE_RE)) {
    for (const token of extractWordTokens(match[0].replace(/[_.]+/g, " "))) {
      blocked.add(token);
    }
    addCollapsedAlpha(match[0].slice(1), /[_. -]+/g, blocked);
  }

  addPatternTokens(normalised, DIGIT_CHUNK_RE, /[^A-Za-z'-]+/g, blocked);
}

function extractPiiBlockedTokens(values: readonly unknown[]): Set<string> {
  const blocked = new Set<string>();
  for (const raw of values) {
    if (typeof raw === "string")
      addPiiFromText(normaliseApostrophes(raw), blocked);
  }
  return blocked;
}

function collectCapitalisedPhrases(
  line: string,
  isExempt: (token: string) => boolean,
  phrases: Set<string>,
): void {
  let runWords: string[] = [];
  const flushRun = () => {
    if (runWords.length >= 2) {
      const hasUnexemptToken = runWords.some((word) =>
        extractWordTokens(word).some((token) => !isExempt(token)),
      );
      if (hasUnexemptToken) addSlugPhraseVariants(runWords.join(" "), phrases);
    }
    runWords = [];
  };

  for (const [, word, space] of normaliseApostrophes(line).matchAll(
    RUN_TOKEN,
  )) {
    if (word) {
      if (/^[A-Z]/.test(word)) runWords.push(word);
      else flushRun();
    } else if (!space) {
      flushRun();
    }
  }
  flushRun();
}

function collectCapitalisedUserText(
  raw: string,
  isExempt: (token: string) => boolean,
  tokens: Set<string>,
  phrases: Set<string>,
): void {
  for (const match of normaliseApostrophes(raw).matchAll(WORD)) {
    if (!/^[A-Z]/.test(match[0])) continue;
    for (const token of extractWordTokens(match[0])) {
      if (!isExempt(token)) tokens.add(token);
    }
  }
  for (const line of raw.split(/\r?\n/)) {
    collectCapitalisedPhrases(line, isExempt, phrases);
  }
}

/**
 * Targeted PII and proper-name blocklist for visitor-typed `userText`:
 * strictly blocks emails, URLs/bare domains, `@handles`, digit chunks, and
 * malformed custom concepts, while blocking capitalised proper-name tokens and
 * consecutive capitalised phrases unless exempt or evidenced lowercase.
 */
export function buildUserTextBlocklist(
  input: UserTextBlocklistInput,
): NameBlocklist {
  const tokens = extractPiiBlockedTokens([
    ...input.userText,
    ...input.unsafeCustomConcepts,
  ]);
  const phrases = new Set<string>();

  for (const raw of input.unsafeCustomConcepts) {
    for (const token of extractWordTokens(raw)) {
      if (!isSafeUserToken(token)) tokens.add(token);
    }
  }

  const isExempt = (token: string): boolean =>
    TITLE_STOPWORDS.has(token) ||
    input.exemptTokens.has(token) ||
    input.lowercaseEvidence.has(token) ||
    input.safeConceptTokens.has(token);

  for (const raw of input.userText) {
    if (typeof raw === "string") {
      collectCapitalisedUserText(raw, isExempt, tokens, phrases);
    }
  }

  return { phrases, tokens };
}
