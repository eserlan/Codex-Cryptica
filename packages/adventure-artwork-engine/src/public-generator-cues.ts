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
import { CREATURE_KIND_WORDS } from "./creature-kinds";
import { withoutGroupName } from "./monster-details";
import { SAFE_GENERIC_CUE_TOKENS, TITLE_STOPWORDS } from "./static-lexicon";
import {
  buildNameBlocklist,
  buildUserTextBlocklist,
  collectLineNameTokens,
  extractWordTokens,
  isBlockedByNameList,
  isBlockedCue,
  lowercaseWordTokens,
  type NameBlocklist,
} from "./user-text-scrub";

const ROLE_CANDIDATE_SHAPE = /^[a-z](?:[a-z]|['-](?=[a-z])){2,23}$/;
const ROLE_STOPLIST = new Set(["the", "and", "with", "none", "unknown"]);
const EMPTY_TOKEN_SET: ReadonlySet<string> = new Set();
const EMPTY_NAME_BLOCKLIST: NameBlocklist = {
  phrases: EMPTY_TOKEN_SET,
  tokens: EMPTY_TOKEN_SET,
};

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
  userBlocklist: NameBlocklist,
  proseBlocked?: ReadonlySet<string>,
): boolean {
  if (isBlockedByNameList(cue, nameBlocklist)) return true;
  if (isBlockedByNameList(cue, userBlocklist)) return true;
  if (!proseBlocked || isKnownArtworkCue(cue)) return false;
  return isBlockedCue(cue, proseBlocked);
}

function normalizeGeneratorField(
  raw: unknown,
  nameBlocklist: NameBlocklist,
  userBlocklist: NameBlocklist,
  allowSpaceToKebab = false,
  isMonster = false,
  proseBlocked?: ReadonlySet<string>,
): string[] {
  if (typeof raw !== "string" || raw.length > 64 || /\d/.test(raw)) return [];
  if (isMonster) {
    const blocked = (cue: string) =>
      isBlockedVisualCue(cue, nameBlocklist, userBlocklist, proseBlocked);
    return normalizeMonsterCue(raw).flatMap((cue) => {
      if (!blocked(cue)) return [cue];
      const unnamed = withoutGroupName(cue, blocked);
      return unnamed && !blocked(unnamed) ? [unnamed] : [];
    });
  }
  const creature = normalizeCreatureCue(raw);
  if (creature.length > 0) {
    return creature.filter(
      (cue) =>
        !isBlockedVisualCue(cue, nameBlocklist, userBlocklist, proseBlocked),
    );
  }
  const cue = resolveGeneratorCue(raw, allowSpaceToKebab);
  if (
    !cue ||
    /\d/.test(cue) ||
    isBlockedVisualCue(cue, nameBlocklist, userBlocklist, proseBlocked)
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

/** A creature's write-up capitalises its kind ("the Wraiths"), which is no name. */
const MONSTER_GENERIC_TOKENS: ReadonlySet<string> = new Set([
  ...SAFE_GENERIC_CUE_TOKENS,
  ...CREATURE_KIND_WORDS,
]);

/**
 * Privacy & hygiene filter for public generator cues (#5977).
 * Curated preset fields are only blocked by `title` and `blockedNames` (never
 * `userText`, `customConceptText`, or `capitalisedNameTokens`). Model-reported
 * `visualCues` undergo targeted PII and proper-name scrubbing on `userText`
 * (emails, URLs/domains, `@handles`, digit chunks, capitalised proper-name
 * tokens/phrases, and malformed `customConceptText` entries), alongside `title`,
 * `blockedNames`, and unmapped capitalised names in `generatedText`.
 */
export function sanitizePublicGeneratorCues(
  input: PublicGeneratorCueInput,
): string[] {
  const limit = input.limit ?? 16;
  const isMonster = input.type === "monster";
  const userText = input.userText ?? [];
  const generatedText = input.generatedText ?? [];
  const genericTokens = isMonster
    ? MONSTER_GENERIC_TOKENS
    : SAFE_GENERIC_CUE_TOKENS;
  const { safeTokens: safeConceptTokens, unsafeValues: unsafeCustomConcepts } =
    partitionCustomConcepts(input.customConceptText);
  const lowercaseProse = new Set(generatedText.flatMap(lowercaseWordTokens));
  // A title often pairs a proper name with plain descriptors ("Lady Dulce the
  // Confectioner (Archfey)", "Frost at the Door"). Words the write-up also
  // uses in lowercase are not names; staff/explicit names stay blocked.
  const titleBlocklist = buildNameBlocklist(
    [input.title],
    new Set([...genericTokens, ...lowercaseProse]),
  );
  const namedBlocklist = buildNameBlocklist(
    input.blockedNames ?? [],
    genericTokens,
  );
  const nameBlocklist: NameBlocklist = {
    phrases: new Set([...titleBlocklist.phrases, ...namedBlocklist.phrases]),
    tokens: new Set([...titleBlocklist.tokens, ...namedBlocklist.tokens]),
  };
  const lowercaseEvidence = new Set([
    ...lowercaseProse,
    ...userText.flatMap(lowercaseWordTokens),
  ]);
  const userBlocklist = buildUserTextBlocklist({
    userText,
    unsafeCustomConcepts,
    safeConceptTokens,
    lowercaseEvidence,
    exemptTokens: genericTokens,
  });
  const proseBlocked = new Set(
    generatedText
      .flatMap(capitalisedNameTokens)
      .filter(
        (token) =>
          token.length >= 2 &&
          !TITLE_STOPWORDS.has(token) &&
          !genericTokens.has(token) &&
          !lowercaseProse.has(token),
      ),
  );

  const curatedCues = new Set<string>();
  const cues = new Set<string>();
  const addFrom = (
    values: readonly unknown[] | undefined,
    blockedUser: NameBlocklist,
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

  addFrom(input.curatedFields, EMPTY_NAME_BLOCKLIST, true, !isMonster, true);
  addFrom(
    input.visualCues,
    userBlocklist,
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
