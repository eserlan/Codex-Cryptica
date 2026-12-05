import { threadTopicWords } from "./dialogue-pacing";
import { MAX_THREAD_TOKENS, countOverlap } from "./emergent-thread-collections";
import {
  collectTurnFacts,
  collectTurnTopicTokens,
  collectTurnPersonIds,
  collectTurnCommitmentIds,
  hasEstablishedOocTopicOverlap,
} from "./emergent-thread-evidence";
import { deriveThreadTitle } from "./emergent-thread-titles";
import {
  createEmergentThread,
  mergeIntoThread,
} from "./emergent-thread-updates";
import type {
  AdventureSession,
  CommittedAdventureTurn,
  EmergentThread,
  ProvisionalFact,
} from "./types";

function collectSeedAnchorTokens(
  session: AdventureSession,
  currentTokens: readonly string[],
): Set<string> {
  const anchor = new Set<string>(currentTokens);
  for (const obj of session.visibleState.objectives) {
    const objTokens = [...threadTopicWords(obj.text)];
    if (countOverlap(objTokens, currentTokens) >= 1) {
      for (const t of objTokens) anchor.add(t);
    }
  }
  return anchor;
}

function collectRelatedTurns(
  priorTurns: readonly CommittedAdventureTurn[],
  session: AdventureSession,
  anchorTokens: readonly string[],
): CommittedAdventureTurn[] {
  return priorTurns.filter((prev) => {
    const prevTokens = collectTurnTopicTokens(
      prev,
      collectTurnFacts(prev, session),
    );
    return countOverlap(prevTokens, anchorTokens) >= 1;
  });
}

export function bootstrapEmergentThreadFromHistory(
  session: AdventureSession,
  currentTurn: CommittedAdventureTurn,
  currentTokens: readonly string[],
  currentFacts: readonly ProvisionalFact[],
  createId: () => string,
): EmergentThread | undefined {
  const priorTurns = session.turns
    .filter((t) => t.id !== currentTurn.id)
    .slice(-12);
  if (priorTurns.length === 0) return undefined;

  const anchorTokens = collectSeedAnchorTokens(session, currentTokens);
  const related = collectRelatedTurns(priorTurns, session, [...anchorTokens]);
  if (related.length === 0) return undefined;

  const hasOoc = hasEstablishedOocTopicOverlap(session, [...anchorTokens]);
  let seeded = createEmergentThread(
    createId(),
    deriveThreadTitle(session, currentTurn, currentFacts, [...anchorTokens]),
    related[0]!.id,
    hasOoc ? "mixed" : "play",
    [...anchorTokens].slice(0, MAX_THREAD_TOKENS),
  );
  for (const prev of related) {
    const prevFacts = collectTurnFacts(prev, session);
    const prevTokens = collectTurnTopicTokens(prev, prevFacts);
    const prevPersons = collectTurnPersonIds(prev, session);
    const prevCommits = collectTurnCommitmentIds(prev, session);
    const prevPlaceId = prev.visiblePatch.location?.placeId;
    seeded = mergeIntoThread(
      seeded,
      prev,
      session,
      prevTokens,
      prevPersons,
      prevCommits,
      prevPlaceId,
    );
  }
  return seeded;
}
