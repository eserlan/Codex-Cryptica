import type { AdventureSession } from "./types";
import type { AdventurePerson } from "./people-types";

export interface PromptRelevanceContext {
  readonly playerActionTokens: ReadonlySet<string>;
  readonly playerCharacterName: string;
  readonly currentPlaceId?: string;
  readonly activePersonIds: ReadonlySet<string>;
  readonly actionTargetPersonIds: ReadonlySet<string>;
  readonly activeNames: ReadonlySet<string>;
  readonly linkedFactIds: ReadonlySet<string>;
  readonly linkedCommitmentIds: ReadonlySet<string>;
  readonly focusedScenarioId?: string;
  readonly threadTokens: ReadonlySet<string>;
}

const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "around",
  "before",
  "check",
  "could",
  "first",
  "from",
  "have",
  "here",
  "into",
  "look",
  "more",
  "other",
  "some",
  "tell",
  "that",
  "them",
  "then",
  "there",
  "they",
  "this",
  "what",
  "when",
  "where",
  "which",
  "with",
  "would",
  "your",
]);

function tokenize(text: string | undefined, target: Set<string>): void {
  if (!text) return;
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length >= 4 && !STOP_WORDS.has(raw)) {
      target.add(raw);
    }
  }
}

const NAME_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

function nameTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => Boolean(token) && !NAME_STOP_WORDS.has(token)),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function collectActivePeople(session: AdventureSession): {
  activePersonIds: Set<string>;
  activeNames: Set<string>;
  pcName: string;
} {
  const activePersonIds = new Set<string>();
  const activeNames = new Set<string>();
  const pcName = session.playerCharacter.name.trim().toLowerCase();
  if (pcName) activeNames.add(pcName);

  for (const fact of session.visibleState.activeCharacters) {
    if (fact.personId) activePersonIds.add(fact.personId);
    tokenize(fact.text, activeNames);
  }
  for (const person of session.people ?? []) {
    if (!activePersonIds.has(person.id)) continue;
    activeNames.add(person.name.trim().toLowerCase());
    for (const alias of person.aliases) {
      const normalized = alias.trim().toLowerCase();
      if (normalized) activeNames.add(normalized);
    }
  }
  return { activePersonIds, activeNames, pcName };
}

function matchPeopleByActionWords(
  candidates: readonly AdventurePerson[],
  playerActionWords: ReadonlySet<string>,
): Set<string> {
  const matches = new Set<string>();
  let bestScore = 0;
  for (const person of candidates) {
    let score = 0;
    for (const name of [person.name, ...person.aliases]) {
      const tokens = nameTokens(name);
      score = Math.max(
        score,
        [...tokens].filter((token) => playerActionWords.has(token)).length,
      );
    }
    if (score > bestScore) {
      matches.clear();
      bestScore = score;
    }
    if (score > 0 && score === bestScore) matches.add(person.id);
  }
  return matches.size === 1 ? matches : new Set();
}

function resolveActionTargetPersonIds(
  people: readonly AdventurePerson[] | undefined,
  activePersonIds: ReadonlySet<string>,
  playerActionWords: ReadonlySet<string>,
): Set<string> {
  if (!people?.length || !playerActionWords.size) return new Set();
  const activeMatches = matchPeopleByActionWords(
    people.filter((person) => activePersonIds.has(person.id)),
    playerActionWords,
  );
  if (activeMatches.size > 0) return activeMatches;
  return matchPeopleByActionWords(people, playerActionWords);
}

function attachTargetedPeopleContext(
  people: readonly AdventurePerson[] | undefined,
  actionTargetPersonIds: ReadonlySet<string>,
  linkedFactIds: Set<string>,
  activeNames: Set<string>,
): void {
  if (!people?.length || !actionTargetPersonIds.size) return;
  for (const person of people) {
    if (!actionTargetPersonIds.has(person.id)) continue;
    addAll(linkedFactIds, person.linkedFactIds);
    const normName = person.name.trim().toLowerCase();
    if (normName) activeNames.add(normName);
    for (const alias of person.aliases) {
      const normAlias = alias.trim().toLowerCase();
      if (normAlias) activeNames.add(normAlias);
    }
  }
}

function addAll(
  target: Set<string>,
  values: readonly string[] | undefined,
): void {
  if (!values) return;
  for (const v of values) target.add(v);
}

function collectCommitmentTokens(
  session: AdventureSession,
  focusedScenarioId: string | undefined,
  threadTokens: Set<string>,
): void {
  if (!focusedScenarioId || !session.causalCommitments) return;
  for (const commitment of session.causalCommitments) {
    if (
      commitment.status === "committed" &&
      commitment.scenarioId === focusedScenarioId
    ) {
      tokenize(commitment.subject, threadTokens);
    }
  }
}

function collectThreadAndCommitmentLinks(
  session: AdventureSession,
  focusedScenarioId: string | undefined,
  activePersonIds: Set<string>,
): {
  linkedFactIds: Set<string>;
  linkedCommitmentIds: Set<string>;
  threadTokens: Set<string>;
} {
  const linkedFactIds = new Set<string>();
  const linkedCommitmentIds = new Set<string>();
  const threadTokens = new Set<string>();

  for (const thread of session.emergentThreads ?? []) {
    if (thread.status !== "open") continue;
    addAll(linkedFactIds, thread.linkedFactIds);
    addAll(activePersonIds, thread.linkedPersonIds);
    addAll(linkedCommitmentIds, thread.linkedCommitmentIds);
    tokenize(thread.title, threadTokens);
    tokenize(thread.goal, threadTokens);
  }
  collectCommitmentTokens(session, focusedScenarioId, threadTokens);
  return { linkedFactIds, linkedCommitmentIds, threadTokens };
}

/** Builds a lightweight relevance index for the current turn's working memory. */
export function buildPromptRelevanceContext(
  session: AdventureSession,
  playerAction: string,
  focusedScenarioId?: string,
): PromptRelevanceContext {
  const playerActionTokens = new Set<string>();
  tokenize(playerAction, playerActionTokens);
  const playerActionWords = nameTokens(playerAction);
  const { activePersonIds, activeNames, pcName } = collectActivePeople(session);
  const actionTargetPersonIds = resolveActionTargetPersonIds(
    session.people,
    activePersonIds,
    playerActionWords,
  );
  const resolvedScenarioId =
    focusedScenarioId ??
    session.scenarioCollection?.focusedScenarioId ??
    undefined;
  const { linkedFactIds, linkedCommitmentIds, threadTokens } =
    collectThreadAndCommitmentLinks(
      session,
      resolvedScenarioId,
      activePersonIds,
    );
  attachTargetedPeopleContext(
    session.people,
    actionTargetPersonIds,
    linkedFactIds,
    activeNames,
  );

  return {
    playerActionTokens,
    playerCharacterName: pcName,
    currentPlaceId: session.currentPlaceId,
    activePersonIds,
    actionTargetPersonIds,
    activeNames,
    linkedFactIds,
    linkedCommitmentIds,
    focusedScenarioId: resolvedScenarioId,
    threadTokens,
  };
}

function countTokenOverlap(
  text: string,
  tokens: ReadonlySet<string>,
  cap: number,
): number {
  if (!tokens.size || !text) return 0;
  let hits = 0;
  for (const word of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (word.length >= 4 && tokens.has(word)) {
      hits += 1;
      if (hits >= cap) break;
    }
  }
  return hits;
}

function readStringField(
  entry: Record<string, unknown>,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    if (typeof entry[key] === "string") return entry[key] as string;
  }
  return undefined;
}

function matchesAnyId(
  value: string | undefined,
  ...sets: ReadonlyArray<ReadonlySet<string>>
): boolean {
  return Boolean(value && sets.some((s) => s.has(value)));
}

function scoreFieldMatches(
  entry: Record<string, unknown>,
  ctx: PromptRelevanceContext,
): number {
  const rules: Array<[boolean, number]> = [
    [
      matchesAnyId(
        readStringField(entry, "id"),
        ctx.linkedFactIds,
        ctx.linkedCommitmentIds,
      ),
      10,
    ],
    [
      matchesAnyId(
        readStringField(entry, "personId", "subjectId"),
        ctx.activePersonIds,
      ),
      6,
    ],
    [
      matchesAnyId(
        readStringField(entry, "personId", "subjectId"),
        ctx.actionTargetPersonIds,
      ),
      12,
    ],
    [
      Boolean(
        ctx.currentPlaceId &&
        readStringField(entry, "placeId") === ctx.currentPlaceId,
      ),
      5,
    ],
    [
      Boolean(
        ctx.focusedScenarioId &&
        readStringField(entry, "scenarioId") === ctx.focusedScenarioId,
      ),
      5,
    ],
  ];
  return rules.reduce((sum, [matched, pts]) => sum + (matched ? pts : 0), 0);
}

function scoreRecordRelevance(
  entry: unknown,
  ctx: PromptRelevanceContext,
): number {
  if (!isRecord(entry)) return 0;
  let score = scoreFieldMatches(entry, ctx);
  const textParts = [entry.text, entry.name, entry.summary, entry.subject]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .join(" ");
  if (textParts) {
    score += countTokenOverlap(textParts, ctx.playerActionTokens, 3) * 3;
    score += countTokenOverlap(textParts, ctx.threadTokens, 3) * 2;
    score += countTokenOverlap(textParts, ctx.activeNames, 2) * 2;
  }
  return score;
}

/** Ranks item custody records by PC/scene/action relevance, then recency, within `limit`. */
export function prioritizeCustodyEntries<
  T extends { item: string; custodian: string; factId?: string },
>(entries: readonly T[], ctx: PromptRelevanceContext, limit: number): T[] {
  if (entries.length <= limit) return [...entries];
  return entries
    .map((entry, index) => {
      let score = 0;
      const custodianLower = entry.custodian.trim().toLowerCase();
      if (
        ctx.playerCharacterName &&
        custodianLower === ctx.playerCharacterName
      ) {
        score += 10;
      }
      if (ctx.activeNames.has(custodianLower)) {
        score += 6;
      }
      score +=
        countTokenOverlap(
          `${entry.item} ${entry.custodian}`,
          ctx.playerActionTokens,
          2,
        ) * 5;
      score +=
        countTokenOverlap(
          `${entry.item} ${entry.custodian}`,
          ctx.threadTokens,
          2,
        ) * 3;
      if (entry.factId && ctx.linkedFactIds.has(entry.factId)) {
        score += 4;
      }
      return { entry, index, score };
    })
    .sort((a, b) => b.score - a.score || b.index - a.index)
    .slice(0, limit)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.entry);
}

/**
 * Returns indices to keep in full during hot compaction: always keeps the
 * newest `recentFull` items plus any older item with positive relevance score.
 */
export function selectRelevantKeepIndices(
  items: readonly unknown[],
  recentFull: number,
  ctx?: PromptRelevanceContext,
): Set<number> {
  const keep = new Set<number>();
  const cutoff = Math.max(0, items.length - recentFull);
  for (let i = cutoff; i < items.length; i += 1) {
    keep.add(i);
  }
  if (!ctx) return keep;
  for (let i = 0; i < cutoff; i += 1) {
    if (scoreRecordRelevance(items[i], ctx) > 0) {
      keep.add(i);
    }
  }
  return keep;
}

/**
 * Orders items so lowest-relevance / unprotected entries appear first (dropped
 * first when slicing from the end) and protected / relevant / newer entries
 * appear last.
 */
export function orderByRelevanceForTailKeep<T>(
  items: readonly T[],
  ctx: PromptRelevanceContext,
  isProtected?: (item: T) => boolean,
): T[] {
  if (items.length <= 1) return [...items];
  return items
    .map((item, index) => ({
      item,
      index,
      protectedScore: isProtected?.(item) ? 1_000 : 0,
      relevance: scoreRecordRelevance(item, ctx),
    }))
    .sort(
      (a, b) =>
        a.protectedScore - b.protectedScore ||
        a.relevance - b.relevance ||
        a.index - b.index,
    )
    .map((entry) => entry.item);
}
