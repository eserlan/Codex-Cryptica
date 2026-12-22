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

const WORD = /[A-Za-z][A-Za-z'-]*/g;
const OPENERS = /^[*_"'([]+$/;
const LINE_TOKEN = /([A-Za-z][A-Za-z'-]*)|([.!?:]+\s*)|\S/g;
const ROLE_CANDIDATE_SHAPE = /^[a-z](?:[a-z]|['-](?=[a-z])){2,23}$/;
const ROLE_STOPLIST = new Set(["the", "and", "with", "none", "unknown"]);

function extractWordTokens(text: unknown): string[] {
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

function collectLineNameTokens(line: string, found: Set<string>): void {
  const body = line.replace(/^[\s#*>\-+]+/, "");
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

function isBlockedCue(cue: string, blocked: ReadonlySet<string>): boolean {
  return (
    blocked.has(cue) ||
    cue.split(/['-]/).some((part) => part.length > 0 && blocked.has(part))
  );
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

export interface PublicGeneratorCueInput {
  /** Subject type controls monster relational anatomy handling vs NPC/location defaults. */
  readonly type?: "npc" | "monster" | "location";
  /** Curated dropdown/preset fields (e.g. role, ancestry, venueType, purpose, category, size). */
  readonly curatedFields?: readonly unknown[];
  /** Model-reported visual cues / labels (scrubbed of names, userText, title tokens). */
  readonly visualCues?: readonly unknown[];
  /** User-typed form inputs / custom text to scrub. */
  readonly userText?: readonly unknown[];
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
  blocked: ReadonlySet<string>,
  proseNameTokens?: ReadonlySet<string>,
): boolean {
  if (isBlockedCue(cue, blocked)) return true;
  if (!proseNameTokens || isKnownArtworkCue(cue)) return false;
  return isBlockedCue(cue, proseNameTokens);
}

function normalizeGeneratorField(
  raw: unknown,
  blocked: ReadonlySet<string>,
  allowSpaceToKebab = false,
  isMonster = false,
  proseNameTokens?: ReadonlySet<string>,
): string[] {
  if (typeof raw !== "string" || raw.length > 64 || /\d/.test(raw)) return [];
  if (isMonster) {
    return normalizeMonsterCue(raw).filter(
      (cue) => !isBlockedVisualCue(cue, blocked, proseNameTokens),
    );
  }
  const creature = normalizeCreatureCue(raw);
  if (creature.length > 0) {
    return creature.filter(
      (cue) => !isBlockedVisualCue(cue, blocked, proseNameTokens),
    );
  }
  const cue = resolveGeneratorCue(raw, allowSpaceToKebab);
  if (
    !cue ||
    /\d/.test(cue) ||
    isBlockedVisualCue(cue, blocked, proseNameTokens)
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
 * `userText` or `capitalisedNameTokens`). Model-reported `visualCues` also
 * scrub `userText` and unmapped capitalised prose names while preserving known
 * artwork cues (`isKnownArtworkCue`).
 */
export function sanitizePublicGeneratorCues(
  input: PublicGeneratorCueInput,
): string[] {
  const limit = input.limit ?? 16;
  const isMonster = input.type === "monster";
  const curatedBlocked = new Set([
    ...extractWordTokens(input.title),
    ...(input.blockedNames ?? []).flatMap(extractWordTokens),
  ]);
  const visualBlocked = new Set([
    ...curatedBlocked,
    ...(input.userText ?? []).flatMap(extractWordTokens),
  ]);
  const proseNameTokens = new Set(
    (input.generatedText ?? []).flatMap(capitalisedNameTokens),
  );

  const curatedCues = new Set<string>();
  const cues = new Set<string>();
  const addFrom = (
    values: readonly unknown[] | undefined,
    blocked: ReadonlySet<string>,
    allowSpaceToKebab: boolean,
    enforceLimit: boolean,
    targetCurated: boolean,
    nameTokens?: ReadonlySet<string>,
  ) => {
    for (const raw of values ?? []) {
      if (enforceLimit && cues.size >= limit) return;
      for (const cue of normalizeGeneratorField(
        raw,
        blocked,
        allowSpaceToKebab,
        isMonster,
        nameTokens,
      )) {
        cues.add(cue);
        if (targetCurated) curatedCues.add(cue);
        if (enforceLimit && cues.size >= limit) return;
      }
    }
  };

  addFrom(input.curatedFields, curatedBlocked, true, !isMonster, true);
  addFrom(
    input.visualCues,
    visualBlocked,
    Boolean(isMonster || input.allowSpaceToKebab),
    false,
    false,
    proseNameTokens,
  );
  if (!isMonster) {
    return suppressCoveredComponentCues([...cues], curatedCues).slice(0, limit);
  }
  return [...cues].sort(compareMonsterCuePriority).slice(0, limit);
}
