import { threadTopicWords } from "./dialogue-pacing";
import { MAX_THREAD_TOKENS, countOverlap } from "./emergent-thread-collections";
import { resolvePersonByReference } from "./people";
import { isInvestigativeInquiry } from "./turn-progression";
import type {
  AdventureSession,
  CommittedAdventureTurn,
  ProvisionalFact,
} from "./types";

const CASUAL_CHATTER_RE =
  /\b(?:price|prices|cost|costs|how\s+much|buy|sell|ale|beer|bread|stew|room\s+for\s+the\s+night|weather|greeting|hello|good\s+morning)\b/i;

export function collectTurnFacts(
  turn: CommittedAdventureTurn,
  session: AdventureSession,
): ProvisionalFact[] {
  return session.provisionalFacts.filter((fact) =>
    turn.provisionalFactIds.includes(fact.id),
  );
}

export function collectTurnTopicTokens(
  turn: CommittedAdventureTurn,
  facts: readonly ProvisionalFact[],
): string[] {
  const tokens = new Set<string>(threadTopicWords(turn.playerAction));
  for (const f of facts) {
    for (const t of threadTopicWords(`${f.name} ${f.summary}`)) tokens.add(t);
  }
  for (const f of turn.visiblePatch.knownFacts.add) {
    for (const t of threadTopicWords(f.text)) tokens.add(t);
  }
  return [...tokens].slice(0, MAX_THREAD_TOKENS);
}

export function collectTurnFactIds(turn: CommittedAdventureTurn): string[] {
  return [
    ...turn.provisionalFactIds,
    ...turn.visiblePatch.knownFacts.add.map((f) => f.id),
    ...turn.visiblePatch.knownFacts.update.map((f) => f.id),
  ];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectMentionedPersonIds(
  text: string,
  people: readonly NonNullable<AdventureSession["people"]>[number][],
): string[] {
  const matched: string[] = [];
  for (const person of people) {
    const names = [person.name, ...person.aliases].filter(
      (n) => n.trim().length >= 3,
    );
    const hit = names.some((name) =>
      new RegExp(`\\b${escapeRegex(name.trim())}\\b`, "i").test(text),
    );
    if (hit) matched.push(person.id);
  }
  return matched;
}

function collectActivePatchPersonIds(
  turn: CommittedAdventureTurn,
  people: readonly NonNullable<AdventureSession["people"]>[number][],
): string[] {
  const ids: string[] = [];
  for (const char of [
    ...turn.visiblePatch.activeCharacters.add,
    ...turn.visiblePatch.activeCharacters.update,
  ]) {
    const baseName = (char.text.split(/[,(—]|\s+-\s+/)[0] ?? char.text).trim();
    if (!baseName) continue;
    const res = resolvePersonByReference(people, baseName);
    if (res.person) ids.push(res.person.id);
  }
  return ids;
}

export function collectTurnPersonIds(
  turn: CommittedAdventureTurn,
  session: AdventureSession,
): string[] {
  const people = session.people ?? [];
  if (people.length === 0) return [];
  const factOwners = turn.provisionalFactIds
    .map((factId) => people.find((p) => p.linkedFactIds.includes(factId))?.id)
    .filter((id): id is string => Boolean(id));
  return [
    ...new Set([
      ...collectActivePatchPersonIds(turn, people),
      ...factOwners,
      ...collectMentionedPersonIds(
        `${turn.playerAction}\n${turn.narration}`,
        people,
      ),
    ]),
  ];
}

export function collectTurnCommitmentIds(
  turn: CommittedAdventureTurn,
  session: AdventureSession,
): string[] {
  const fromTurn = turn.causalCommitmentIds ?? [];
  const fromSession = (session.causalCommitments ?? [])
    .filter((c) => c.sourceTurnId === turn.id)
    .map((c) => c.id);
  return [...new Set([...fromTurn, ...fromSession])];
}

export function isSubstantiveTurn(
  turn: CommittedAdventureTurn,
  facts: readonly ProvisionalFact[],
  commitmentIds: readonly string[],
): boolean {
  const hasClueOrCommitment =
    facts.some((f) => f.kind === "clue" || f.kind === "event") ||
    commitmentIds.length > 0;
  if (CASUAL_CHATTER_RE.test(turn.playerAction) && !hasClueOrCommitment) {
    return false;
  }
  return (
    isInvestigativeInquiry(turn.playerAction) ||
    hasClueOrCommitment ||
    turn.visiblePatch.knownFacts.add.length > 0
  );
}

function countStrongSignals(
  turn: CommittedAdventureTurn,
  facts: readonly ProvisionalFact[],
  commitmentIds: readonly string[],
): number {
  const checks = [
    isInvestigativeInquiry(turn.playerAction),
    facts.some((f) => f.visibility === "player-visible"),
    commitmentIds.length > 0,
    turn.visiblePatch.knownFacts.add.length > 0,
  ];
  return checks.filter(Boolean).length;
}

function hasPriorTopicOverlap(
  session: AdventureSession,
  turnId: string,
  tokens: readonly string[],
): boolean {
  const recentTurnMatch = session.turns
    .slice(-8)
    .some(
      (prev) =>
        prev.id !== turnId &&
        countOverlap([...threadTopicWords(prev.playerAction)], tokens) >= 1,
    );
  if (recentTurnMatch) return true;
  return hasEstablishedOocTopicOverlap(session, tokens);
}

export function hasEstablishedOocTopicOverlap(
  session: AdventureSession,
  tokens: readonly string[],
): boolean {
  return (session.oocExchanges ?? []).some(
    (ooc) =>
      ooc.status === "answered" &&
      ooc.classification === "established" &&
      countOverlap([...threadTopicWords(ooc.question)], tokens) >= 1,
  );
}

export function hasEmergenceThreshold(
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  tokens: readonly string[],
  facts: readonly ProvisionalFact[],
  commitmentIds: readonly string[],
): boolean {
  if (countStrongSignals(turn, facts, commitmentIds) >= 2) return true;
  return hasPriorTopicOverlap(session, turn.id, tokens);
}
