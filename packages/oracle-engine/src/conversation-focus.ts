/**
 * Follow-up focus resolution for the Lore Oracle (#4055).
 *
 * A follow-up such as "Give me four facts about her" carries no name, so it
 * must be read against the record the conversation is already about. The
 * focus is the stable entity id saved on the previous answer, not a name
 * guessed from free text, so a similarly named record cannot take its place.
 */

interface FocusEntityLike {
  id: string;
  title: string;
  type?: string;
  categoryId?: string;
  aliases?: string[];
}

type ReferentKind = "person" | "place" | "group" | "thing";

const PERSONAL = /\b(he|she|him|her|hers|his|himself|herself)\b/i;
const PLURAL = /\b(they|them|their|theirs|themselves)\b/i;
const NEUTER = /\b(it|its|itself)\b/i;
const PLACE_ANAPHORA = /\b(there)\b/i;
const NOUN_PHRASES: Array<{ pattern: RegExp; kind: ReferentKind | null }> = [
  {
    pattern:
      /\b(?:that|this|the same) (?:city|town|village|place|region|kingdom|realm|location|land|country)\b/i,
    kind: "place",
  },
  {
    pattern:
      /\b(?:that|this|the same) (?:faction|guild|group|order|organisation|organization|house|clan|cult)\b/i,
    kind: "group",
  },
  {
    pattern:
      /\b(?:that|this|the same) (?:item|weapon|artifact|artefact|object|relic)\b/i,
    kind: "thing",
  },
  {
    pattern: /\b(?:that|this|the same) (?:person|character|npc)\b/i,
    kind: "person",
  },
  { pattern: /\bthe entity\b/i, kind: null },
];

const KIND_KEYWORDS: Array<{ kind: ReferentKind; words: string[] }> = [
  {
    kind: "person",
    words: [
      "character",
      "npc",
      "person",
      "people",
      "deity",
      "god",
      "creature",
      "monster",
      "beast",
    ],
  },
  {
    kind: "place",
    words: [
      "location",
      "place",
      "city",
      "region",
      "settlement",
      "realm",
      "dungeon",
      "building",
    ],
  },
  {
    kind: "group",
    words: ["faction", "organisation", "organization", "guild", "group"],
  },
  { kind: "thing", words: ["item", "object", "artifact", "artefact"] },
];

function entityKind(entity: FocusEntityLike): ReferentKind | null {
  const raw = `${entity.categoryId || ""} ${entity.type || ""}`.toLowerCase();
  for (const { kind, words } of KIND_KEYWORDS) {
    if (words.some((w) => raw.includes(w))) return kind;
  }
  return null;
}

/** The referent kinds a query's anaphora can point at, or null when it has none. */
function referencedKinds(query: string): Set<ReferentKind | null> | null {
  const kinds = new Set<ReferentKind | null>();
  for (const { pattern, kind } of NOUN_PHRASES) {
    if (pattern.test(query)) kinds.add(kind);
  }
  if (PERSONAL.test(query)) kinds.add("person");
  if (PLURAL.test(query)) {
    kinds.add("person");
    kinds.add("group");
  }
  if (NEUTER.test(query)) {
    kinds.add("place");
    kinds.add("group");
    kinds.add("thing");
  }
  if (PLACE_ANAPHORA.test(query)) {
    kinds.add("place");
  }
  return kinds.size > 0 ? kinds : null;
}

const TITLE_PREFIX =
  /^(?:the\s+)?(?:kingdom|empire|realm|city|town|village|duchy|republic|barony|principality|house|clan|order|guild|church|temple|cult|isle|island|land|lands|region|province)\s+of\s+/i;

function namesOf(entity: FocusEntityLike): string[] {
  const names = [entity.title, ...(entity.aliases || [])]
    .map((n) => (n || "").trim().toLowerCase())
    .filter((n) => n.length > 2);
  const titleLower = (entity.title || "").trim().toLowerCase();
  const stripped = titleLower.replace(TITLE_PREFIX, "").trim();
  if (stripped !== titleLower && stripped.length > 2) {
    names.push(stripped);
  }
  return names;
}

function normalizeForMatch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Whole-word match that also works for names like "Zöldmező". */
function findMentionIndex(text: string, name: string): number {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    "u",
  ).exec(text);
  return match ? match.index : -1;
}

function mentions(queryLower: string, name: string): boolean {
  return findMentionIndex(queryLower, name) !== -1;
}

interface ReplyCandidateMatch {
  id: string;
  matchedName: string;
  matchLength: number;
  matchIndex: number;
  candidateIndex: number;
}

function indexEntitiesById(
  entities:
    | Record<string, FocusEntityLike>
    | Iterable<FocusEntityLike>
    | undefined,
): Map<string, FocusEntityLike> {
  const byId = new Map<string, FocusEntityLike>();
  if (!entities) return byId;
  if (Symbol.iterator in Object(entities)) {
    for (const entity of entities as Iterable<FocusEntityLike>) {
      if (entity?.id) byId.set(entity.id, entity);
    }
    return byId;
  }
  for (const [id, entity] of Object.entries(
    entities as Record<string, FocusEntityLike>,
  )) {
    if (entity) byId.set(entity.id || id, entity);
  }
  return byId;
}

function isNonWordBoundary(ch: string | undefined): boolean {
  return Boolean(ch && /[\p{L}\p{N}]/u.test(ch));
}

function codePointBefore(text: string, index: number): string | undefined {
  if (index <= 0) return undefined;
  const prev = text.charCodeAt(index - 1);
  if (prev >= 0xdc00 && prev <= 0xdfff && index >= 2) {
    const high = text.charCodeAt(index - 2);
    if (high >= 0xd800 && high <= 0xdbff) {
      return text.slice(index - 2, index);
    }
  }
  return text[index - 1];
}

function codePointAt(text: string, index: number): string | undefined {
  if (index >= text.length) return undefined;
  const cp = text.codePointAt(index);
  return cp === undefined ? undefined : String.fromCodePoint(cp);
}

function containsWholeTokenPhrase(longer: string, shorter: string): boolean {
  if (!shorter) return false;
  let offset = 0;
  while (offset <= longer.length - shorter.length) {
    const index = longer.indexOf(shorter, offset);
    if (index === -1) return false;
    if (
      !isNonWordBoundary(codePointBefore(longer, index)) &&
      !isNonWordBoundary(codePointAt(longer, index + shorter.length))
    ) {
      return true;
    }
    offset = index + 1;
  }
  return false;
}

function isSubstringCollision(a: string, b: string): boolean {
  if (a === b) return false;
  return a.length > b.length
    ? containsWholeTokenPhrase(a, b)
    : containsWholeTokenPhrase(b, a);
}

function isBetterReplyMatch(
  candidate: ReplyCandidateMatch,
  current: ReplyCandidateMatch | null,
): boolean {
  if (!current) return true;
  if (
    candidate.id === current.id ||
    isSubstringCollision(candidate.matchedName, current.matchedName)
  ) {
    if (candidate.matchLength !== current.matchLength) {
      return candidate.matchLength > current.matchLength;
    }
    if (candidate.candidateIndex !== current.candidateIndex) {
      return candidate.candidateIndex < current.candidateIndex;
    }
    return candidate.matchIndex < current.matchIndex;
  }
  if (candidate.candidateIndex !== current.candidateIndex) {
    return candidate.candidateIndex < current.candidateIndex;
  }
  return candidate.matchIndex < current.matchIndex;
}

function findBestEntityMention(
  normalizedReply: string,
  entity: FocusEntityLike,
  candidateIndex: number,
): ReplyCandidateMatch | null {
  let best: ReplyCandidateMatch | null = null;
  for (const rawName of namesOf(entity)) {
    const normalizedName = normalizeForMatch(rawName);
    if (normalizedName.length <= 2) continue;
    const matchIndex = findMentionIndex(normalizedReply, normalizedName);
    if (matchIndex === -1) continue;
    const match: ReplyCandidateMatch = {
      id: entity.id,
      matchedName: normalizedName,
      matchLength: normalizedName.length,
      matchIndex,
      candidateIndex,
    };
    if (isBetterReplyMatch(match, best)) best = match;
  }
  return best;
}

/**
 * Picks the retrieved candidate whose title or alias is actually named in the
 * Oracle's reply (#5646, #5648). Title length only breaks substring/prefix
 * collisions (e.g. "Király Tamas VII" over "Király"); for unrelated candidates,
 * prefers higher retrieval rank (`candidateIndex`) then earliest mention in the
 * reply. Falls back to `fallbackEntityId` when no retrieved candidate is mentioned.
 */
export function resolveReplyPrimaryEntityId(
  replyText: string,
  candidateIds: readonly string[],
  entities:
    | Record<string, FocusEntityLike>
    | Iterable<FocusEntityLike>
    | undefined,
  fallbackEntityId?: string,
): string | undefined {
  if (!replyText.trim() || candidateIds.length === 0 || !entities) {
    return fallbackEntityId;
  }

  const byId = indexEntitiesById(entities);
  const normalizedReply = normalizeForMatch(replyText);
  let best: ReplyCandidateMatch | null = null;

  for (let i = 0; i < candidateIds.length; i++) {
    const entity = byId.get(candidateIds[i]);
    if (!entity) continue;
    const match = findBestEntityMention(normalizedReply, entity, i);
    if (match && isBetterReplyMatch(match, best)) best = match;
  }

  return best?.id ?? fallbackEntityId;
}

/**
 * Returns a standalone search query that names the focus entity, or null when
 * the query should not be tied to it: no anaphora, the pronoun cannot refer to
 * that kind of record, or the user names a different record.
 */
export function resolveFocusQuery(
  query: string,
  focus: FocusEntityLike,
  otherEntities: Iterable<FocusEntityLike>,
): string | null {
  const kinds = referencedKinds(query);
  if (!kinds) return null;

  const focusKind = entityKind(focus);
  // An unknown category never rules a referent out; a known one must fit.
  if (focusKind && !kinds.has(focusKind) && !kinds.has(null)) return null;

  const queryLower = query.toLowerCase();
  if (namesOf(focus).some((n) => mentions(queryLower, n))) return query;

  for (const other of otherEntities) {
    if (other.id === focus.id) continue;
    if (namesOf(other).some((n) => mentions(queryLower, n))) return null;
  }

  return `${query} (about ${focus.title})`;
}

interface FocusMessageLike {
  role: string;
  content: string;
  entityId?: string;
  sources?: string[];
  mentions?: Array<{ entityId: string }>;
}

const STANDALONE_LISTING =
  /^\s*(?:list|show|give me|what are|name|summarize|summarise)\s+(?:all\s+)?(?:the\s+)?(?:factions?|characters?|locations?|places?|items?|events?|notes?|creatures?|npcs?|gods?|deities|guilds?|cities|kingdoms?|realms?|people|entities|records)\b/i;

const CONTINUATION_LEAD =
  /^\s*(?:really\??|wait\b|and\b|but\b|what about\b|how about\b|so\b|then\b|in the year\b|in year\b|during\b|before\b|after\b|what if\b|who else\b|anything else\??|more\b|tell me more\b|elaborate\b)/i;

const CONTEXTUAL_FOLLOWUP =
  /\b(?:the king|the queen|the ruler|the leader|the emperor|the empress|the lord|the lady|the heir|the capital|the throne|the council|in the year \d+|in year \d+|at that time|back then|before that|after that)\b/i;

const POLITY_ROLE_QUERY =
  /\b(?:the king|the queen|the ruler|the leader|the emperor|the empress|the throne|the capital|the council|the government|the leadership)\b/i;

const EXPLICIT_SUBJECT_PREPOSITION =
  /\b(?:of|in|at|from|about|for)\s+(?:the\s+)?(\p{Lu}[\p{L}\p{N}'’-]{2,})/gu;

const GENERIC_SUBJECT_WORDS = new Set([
  "year",
  "years",
  "day",
  "days",
  "month",
  "months",
  "era",
  "age",
  "time",
  "past",
  "future",
  "present",
  "this",
  "that",
  "these",
  "those",
  "here",
  "there",
  "the",
]);

function hasExplicitNamedSubject(query: string): boolean {
  for (const match of query.matchAll(EXPLICIT_SUBJECT_PREPOSITION)) {
    const candidate = match[1]?.toLowerCase();
    if (candidate && !GENERIC_SUBJECT_WORDS.has(candidate)) {
      return true;
    }
  }
  return false;
}

function isSubjectOmittingFollowUp(query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed || STANDALONE_LISTING.test(trimmed)) return false;
  if (hasExplicitNamedSubject(trimmed)) return false;
  return CONTINUATION_LEAD.test(trimmed) || CONTEXTUAL_FOLLOWUP.test(trimmed);
}

function trimTrailingCurrentTurn(
  messages: FocusMessageLike[],
  query: string,
): FocusMessageLike[] {
  const trimmedQuery = query.trim();
  let end = messages.length;
  if (
    end > 0 &&
    messages[end - 1].role === "assistant" &&
    !messages[end - 1].content.trim()
  ) {
    end -= 1;
  }
  if (
    end > 0 &&
    messages[end - 1].role === "user" &&
    messages[end - 1].content.trim() === trimmedQuery
  ) {
    end -= 1;
  }
  return messages.slice(Math.max(0, end - 6), end);
}

function collectMessageAnchorIds(
  msg: FocusMessageLike,
  visibleEntities: FocusEntityLike[],
): string[] {
  const ids: string[] = [];
  if (msg.role === "user" && msg.content) {
    const lower = msg.content.toLowerCase();
    for (const entity of visibleEntities) {
      if (namesOf(entity).some((n) => mentions(lower, n))) {
        ids.push(entity.id);
      }
    }
  }
  if (msg.mentions) {
    for (const m of msg.mentions) ids.push(m.entityId);
  }
  if (msg.entityId) ids.push(msg.entityId);
  if (msg.sources) {
    for (const s of msg.sources.slice(0, 2)) ids.push(s);
  }
  return ids;
}

function extractRecentFocusEntities(
  query: string,
  messages: FocusMessageLike[],
  visibleEntities: FocusEntityLike[],
  lastEntityId?: string,
): FocusEntityLike[] {
  const byId = new Map(visibleEntities.map((e) => [e.id, e]));
  const anchors: FocusEntityLike[] = [];
  const seen = new Set<string>();

  const addAnchor = (id: string | undefined) => {
    if (!id || seen.has(id) || anchors.length >= 4) return;
    const entity = byId.get(id);
    if (!entity) return;
    seen.add(id);
    anchors.push(entity);
  };

  const recent = trimTrailingCurrentTurn(messages, query);
  for (let i = recent.length - 1; i >= 0; i--) {
    for (const id of collectMessageAnchorIds(recent[i], visibleEntities)) {
      addAnchor(id);
    }
  }

  if (anchors.length === 0 && lastEntityId) {
    addAnchor(lastEntityId);
  }
  return anchors;
}

function resolveAnaphoraFocus(
  query: string,
  anchors: FocusEntityLike[],
  visibleEntities: FocusEntityLike[],
  lastEntityId?: string,
): {
  searchQuery: string;
  focusTitle: string;
  focusEntityIds: string[];
} | null {
  const ordered = lastEntityId
    ? [
        ...anchors.filter((a) => a.id === lastEntityId),
        ...anchors.filter((a) => a.id !== lastEntityId),
      ]
    : anchors;
  for (const anchor of ordered) {
    const resolved = resolveFocusQuery(query, anchor, visibleEntities);
    if (resolved) {
      return {
        searchQuery: resolved,
        focusTitle: anchor.title,
        focusEntityIds: [anchor.id],
      };
    }
  }
  return null;
}

function pickPrimaryAnchor(
  query: string,
  anchors: FocusEntityLike[],
): FocusEntityLike {
  if (POLITY_ROLE_QUERY.test(query)) {
    const polityAnchor = anchors.find((a) => {
      const k = entityKind(a);
      return k === "place" || k === "group";
    });
    if (polityAnchor) return polityAnchor;
  }
  return anchors[0];
}

/**
 * Resolves both pronoun follow-ups and subject-omitting multi-turn follow-ups
 * against recent visible conversation anchors (#5546).
 */
export function resolveConversationFocus(
  query: string,
  messages: FocusMessageLike[],
  visibleEntities: FocusEntityLike[],
  lastEntityId?: string,
): {
  searchQuery: string;
  focusTitle: string;
  focusEntityIds: string[];
} | null {
  const anchors = extractRecentFocusEntities(
    query,
    messages,
    visibleEntities,
    lastEntityId,
  );
  if (anchors.length === 0) return null;

  if (referencedKinds(query)) {
    return resolveAnaphoraFocus(query, anchors, visibleEntities, lastEntityId);
  }

  if (!isSubjectOmittingFollowUp(query)) return null;

  const queryLower = query.toLowerCase();
  const namesExplicitEntity = visibleEntities.some((entity) =>
    namesOf(entity).some((n) => mentions(queryLower, n)),
  );
  if (namesExplicitEntity) return null;

  const primary = pickPrimaryAnchor(query, anchors);
  const focusEntityIds = [
    primary.id,
    ...anchors.filter((a) => a.id !== primary.id).map((a) => a.id),
  ];

  return {
    searchQuery: `${query} (about ${primary.title})`,
    focusTitle: primary.title,
    focusEntityIds,
  };
}
