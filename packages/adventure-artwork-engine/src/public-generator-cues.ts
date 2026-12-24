import {
  isArtworkCue,
  isKnownArtworkCue,
  lookupArtworkAlias,
  NON_CUE_META_LABELS,
  normalizeArtworkCue,
  normalizeKnownArtworkCue,
} from "./cues";
import { normalizeCreatureCue } from "./creature-cues";
import {
  compareMonsterCuePriority,
  normalizeMonsterCue,
} from "./monster-anatomy";
import { SAFE_GENERIC_CUE_TOKENS, TITLE_STOPWORDS } from "./static-lexicon";

const WORD = /[A-Za-z][A-Za-z'\u2019-]*/g;
const OPENERS = /^[*_"'([]+$/;
const LINE_TOKEN = /([A-Za-z][A-Za-z'\u2019-]*)|([.!?:]+\s*)|\S/g;
const ROLE_CANDIDATE_SHAPE = /^[a-z](?:[a-z]|['-](?=[a-z])){2,23}$/;
const ROLE_STOPLIST = new Set(["the", "and", "with", "none", "unknown"]);
const EMPTY_TOKEN_SET: ReadonlySet<string> = new Set();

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

function extractWordTokens(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const out = new Set<string>();
  for (const match of normaliseApostrophes(text).matchAll(WORD)) {
    addWordTokenVariants(match[0], out);
  }
  return [...out];
}

function collectLineNameTokens(line: string, found: Set<string>): void {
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

/**
 * Lowercased tokens that appear capitalised somewhere other than the start of a
 * sentence, line, heading, list item or bold label. Conservative on purpose.
 */
export function capitalisedNameTokens(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const found = new Set<string>();
  for (const line of text.split(/\r?\n/)) collectLineNameTokens(line, found);
  return [...found];
}

function lowercaseProseTokens(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const out = new Set<string>();
  for (const match of normaliseApostrophes(text).matchAll(WORD)) {
    if (/^[a-z][a-z'-]*$/.test(match[0])) {
      addWordTokenVariants(match[0], out);
    }
  }
  return [...out];
}

function isBlockedCue(cue: string, blocked: ReadonlySet<string>): boolean {
  if (blocked.has(cue)) return true;
  const collapsed = cue.replace(/['-]/g, "");
  if (collapsed.length >= 2 && blocked.has(collapsed)) return true;
  return cue
    .split(/['-]/)
    .some((part) => part.length >= 2 && blocked.has(part));
}

interface NameBlocklist {
  readonly phrases: ReadonlySet<string>;
  readonly tokens: ReadonlySet<string>;
}

function toSlugPhrase(raw: string): string {
  return raw.replace(/[^a-z]+/g, "-").replace(/^-+|-+$/g, "");
}

function buildNameBlocklist(
  values: readonly unknown[],
  exemptTokens?: ReadonlySet<string>,
): NameBlocklist {
  const phrases = new Set<string>();
  const tokens = new Set<string>();
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const normalized = normaliseApostrophes(raw).toLowerCase();
    for (const candidate of [
      toSlugPhrase(normalized.replace(/'s\b/g, "")),
      toSlugPhrase(normalized.replace(/'+/g, "")),
      toSlugPhrase(normalized),
    ]) {
      if (candidate.includes("-")) phrases.add(candidate);
    }
    for (const token of extractWordTokens(raw)) {
      if (TITLE_STOPWORDS.has(token) || exemptTokens?.has(token)) continue;
      tokens.add(token);
    }
  }
  return { phrases, tokens };
}

function isBlockedByNameList(cue: string, list: NameBlocklist): boolean {
  if (isBlockedCue(cue, list.tokens)) return true;
  const wrapped = `-${cue}-`;
  for (const phrase of list.phrases) {
    if (wrapped.includes(`-${phrase}-`)) return true;
  }
  return false;
}

export interface RoleCandidateInput {
  readonly curatedRoles?: readonly unknown[];
  readonly roles?: readonly unknown[];
  readonly blockedNames?: readonly unknown[];
  readonly generatedText?: readonly unknown[];
  readonly userText?: readonly unknown[];
}

export interface RoleCandidateEntry {
  readonly word: string;
  readonly source: "role";
}

function isValidRoleCandidateWord(word: unknown): word is string {
  return (
    typeof word === "string" &&
    ROLE_CANDIDATE_SHAPE.test(word) &&
    !ROLE_STOPLIST.has(word)
  );
}

function normalizeRoleCandidateWord(
  raw: unknown,
  blocked: ReadonlySet<string>,
  seen: ReadonlySet<string>,
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const word = raw.trim().toLowerCase().replace(/\s+/g, "-");
  if (!isValidRoleCandidateWord(word)) return undefined;
  if (normalizeKnownArtworkCue(word) !== undefined || isKnownArtworkCue(word)) {
    return undefined;
  }
  if (isBlockedCue(word, blocked) || seen.has(word)) return undefined;
  return word;
}

function appendRoleCandidates(
  entries: RoleCandidateEntry[],
  seen: Set<string>,
  items: readonly unknown[] | undefined,
  blocked: ReadonlySet<string>,
): void {
  for (const raw of items ?? []) {
    if (entries.length >= 4) return;
    const word = normalizeRoleCandidateWord(raw, blocked, seen);
    if (!word) continue;
    seen.add(word);
    entries.push({ word, source: "role" });
  }
}

/**
 * Extracts bounded unknown role candidate words for `NpcIdentityExtractor`,
 * stripping anything present in userText, blockedNames, or capitalised names.
 */
export function extractRoleCandidateEntries(
  input: RoleCandidateInput,
): RoleCandidateEntry[] {
  const userBlocked = new Set(
    (input.userText ?? []).flatMap(extractWordTokens),
  );
  const roleBlocked = new Set([
    ...(input.blockedNames ?? []).flatMap(extractWordTokens),
    ...(input.generatedText ?? []).flatMap(capitalisedNameTokens),
    ...userBlocked,
  ]);
  const entries: RoleCandidateEntry[] = [];
  const seen = new Set<string>();
  appendRoleCandidates(entries, seen, input.curatedRoles, userBlocked);
  appendRoleCandidates(entries, seen, input.roles, roleBlocked);
  return entries;
}

function isSafeCustomConcept(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || trimmed.length > 32) return false;
  if (!/^[A-Za-z]+(?:[\s-][A-Za-z]+)?$/.test(trimmed)) return false;
  const words = trimmed.split(/[\s-]+/);
  return !(words.length === 2 && words.every((w) => /^[A-Z]/.test(w)));
}

function partitionCustomConcepts(values: readonly unknown[] | undefined): {
  safeTokens: ReadonlySet<string>;
  unsafeValues: readonly unknown[];
} {
  const safeTokens = new Set<string>();
  const unsafeValues: unknown[] = [];
  for (const raw of values ?? []) {
    if (typeof raw !== "string" || !isSafeCustomConcept(raw)) {
      unsafeValues.push(raw);
      continue;
    }
    const compound = raw.trim().toLowerCase().replace(/\s+/g, "-");
    safeTokens.add(compound);
    const collapsed = compound.replace(/-/g, "");
    if (collapsed.length >= 2) safeTokens.add(collapsed);
    for (const token of extractWordTokens(raw)) {
      safeTokens.add(token);
    }
  }
  return { safeTokens, unsafeValues };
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

export interface PublicGeneratorCueInput {
  /** Subject type controls monster relational anatomy handling vs NPC/location defaults. */
  readonly type?: "npc" | "monster" | "location";
  /** Curated dropdown/preset fields (e.g. role, ancestry, venueType, purpose, category, size). */
  readonly curatedFields?: readonly unknown[];
  /** Model-reported visual cues / labels (scrubbed of names, userText, title tokens). */
  readonly visualCues?: readonly unknown[];
  /** User-typed form inputs / custom text to scrub. */
  readonly userText?: readonly unknown[];
  /** Short custom visual taxonomy inputs (exempt from userBlocked only when safe). */
  readonly customConceptText?: readonly unknown[];
  /** Generated title (tokens scrubbed from untrusted visualCues). */
  readonly title?: unknown;
  /** Explicit blocked names (e.g. NPC/staff names) to scrub from untrusted visualCues. */
  readonly blockedNames?: readonly unknown[];
  /** Generated prose (capitalised proper names scrubbed from untrusted visualCues). */
  readonly generatedText?: readonly unknown[];
  /** Normalise space-separated multi-word visualCues to kebab-case (after name/userText scrubbing). */
  readonly allowSpaceToKebab?: boolean;
  /** Maximum number of cues returned (default 16). */
  readonly limit?: number;
}

function resolveGeneratorCue(
  raw: string,
  allowSpaceToKebab: boolean,
): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!allowSpaceToKebab && /\s/.test(trimmed)) {
    const aliased = lookupArtworkAlias(trimmed);
    if (aliased === undefined) return undefined;
    const target = aliased.trim().toLowerCase();
    return isArtworkCue(target) && !NON_CUE_META_LABELS.has(target)
      ? target
      : undefined;
  }
  return normalizeArtworkCue(trimmed);
}

function isBlockedVisualCue(
  cue: string,
  nameBlocklist: NameBlocklist,
  userBlocked: ReadonlySet<string>,
  proseBlocked?: ReadonlySet<string>,
): boolean {
  if (isBlockedByNameList(cue, nameBlocklist)) return true;
  if (isBlockedCue(cue, userBlocked)) return true;
  if (!proseBlocked || isKnownArtworkCue(cue)) return false;
  return isBlockedCue(cue, proseBlocked);
}

function normalizeGeneratorField(
  raw: unknown,
  nameBlocklist: NameBlocklist,
  userBlocked: ReadonlySet<string>,
  allowSpaceToKebab = false,
  isMonster = false,
  proseBlocked?: ReadonlySet<string>,
): string[] {
  if (typeof raw !== "string" || raw.length > 64 || /\d/.test(raw)) return [];
  if (isMonster) {
    return normalizeMonsterCue(raw).filter(
      (cue) =>
        !isBlockedVisualCue(cue, nameBlocklist, userBlocked, proseBlocked),
    );
  }
  const creature = normalizeCreatureCue(raw);
  if (creature.length > 0) {
    return creature.filter(
      (cue) =>
        !isBlockedVisualCue(cue, nameBlocklist, userBlocked, proseBlocked),
    );
  }
  const cue = resolveGeneratorCue(raw, allowSpaceToKebab);
  if (
    !cue ||
    /\d/.test(cue) ||
    isBlockedVisualCue(cue, nameBlocklist, userBlocked, proseBlocked)
  ) {
    return [];
  }
  return [cue];
}

/**
 * Suppresses cues whose hyphen-delimited tokens are a contiguous sub-span of
 * another compound cue in the same list, preserving any cue in `protectedCues`.
 */
export function suppressCoveredComponentCues(
  cues: readonly string[],
  protectedCues?: ReadonlySet<string>,
): string[] {
  if (cues.length <= 1) return [...cues];
  return cues.filter((cue) => {
    if (protectedCues?.has(cue)) return true;
    const wrapped = `-${cue}-`;
    return !cues.some(
      (other) => other !== cue && `-${other}-`.includes(wrapped),
    );
  });
}

/**
 * Privacy & hygiene filter for public generator cues (#5977).
 * Curated preset fields are only blocked by `title` and `blockedNames` (never
 * `userText`, `customConceptText`, or `capitalisedNameTokens`). Model-reported
 * `visualCues` also scrub non-safe `userText`, unsafe `customConceptText`
 * entries, and unmapped capitalised prose names while preserving known
 * generic tokens (`SAFE_GENERIC_CUE_TOKENS`) and guarded 1–2 word custom
 * taxonomy concepts.
 */
export function sanitizePublicGeneratorCues(
  input: PublicGeneratorCueInput,
): string[] {
  const limit = input.limit ?? 16;
  const isMonster = input.type === "monster";
  const nameBlocklist = buildNameBlocklist(
    [input.title, ...(input.blockedNames ?? [])],
    SAFE_GENERIC_CUE_TOKENS,
  );
  const { safeTokens: safeConceptTokens, unsafeValues: unsafeCustomConcepts } =
    partitionCustomConcepts(input.customConceptText);
  const userBlocked = new Set([
    ...(input.userText ?? [])
      .flatMap(extractWordTokens)
      .filter(
        (token) => !isSafeUserToken(token) && !safeConceptTokens.has(token),
      ),
    ...unsafeCustomConcepts
      .flatMap(extractWordTokens)
      .filter((token) => !isSafeUserToken(token)),
  ]);
  const lowercaseProse = new Set(
    (input.generatedText ?? []).flatMap(lowercaseProseTokens),
  );
  const proseBlocked = new Set(
    (input.generatedText ?? [])
      .flatMap(capitalisedNameTokens)
      .filter(
        (token) =>
          token.length >= 2 &&
          !TITLE_STOPWORDS.has(token) &&
          !SAFE_GENERIC_CUE_TOKENS.has(token) &&
          !lowercaseProse.has(token),
      ),
  );

  const curatedCues = new Set<string>();
  const cues = new Set<string>();
  const addFrom = (
    values: readonly unknown[] | undefined,
    blockedUser: ReadonlySet<string>,
    allowSpaceToKebab: boolean,
    enforceLimit: boolean,
    targetCurated: boolean,
    blockedProse?: ReadonlySet<string>,
  ) => {
    for (const raw of values ?? []) {
      if (enforceLimit && cues.size >= limit) return;
      for (const cue of normalizeGeneratorField(
        raw,
        nameBlocklist,
        blockedUser,
        allowSpaceToKebab,
        isMonster,
        blockedProse,
      )) {
        cues.add(cue);
        if (targetCurated) curatedCues.add(cue);
        if (enforceLimit && cues.size >= limit) return;
      }
    }
  };

  addFrom(input.curatedFields, EMPTY_TOKEN_SET, true, !isMonster, true);
  addFrom(
    input.visualCues,
    userBlocked,
    Boolean(isMonster || input.allowSpaceToKebab),
    false,
    false,
    proseBlocked,
  );
  if (!isMonster) {
    return suppressCoveredComponentCues([...cues], curatedCues).slice(0, limit);
  }
  return [...cues].sort(compareMonsterCuePriority).slice(0, limit);
}
