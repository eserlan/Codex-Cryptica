import { MAX_EMERGENT_THREADS } from "./emergent-thread-collections";
import {
  collectTurnFacts,
  collectTurnTopicTokens,
  collectTurnFactIds,
  collectTurnPersonIds,
  collectTurnCommitmentIds,
  isSubstantiveTurn,
  hasEmergenceThreshold,
} from "./emergent-thread-evidence";
import {
  findBestMatchingThread,
  findContinuationThread,
} from "./emergent-thread-matching";
import { bootstrapEmergentThreadFromHistory } from "./emergent-thread-history";
import { deriveThreadTitle } from "./emergent-thread-titles";
import {
  createEmergentThread,
  mergeIntoThread,
} from "./emergent-thread-updates";
import type {
  AdventureSession,
  CommittedAdventureTurn,
  EmergentThread,
} from "./types";

/**
 * Deterministically tracks substantive player-led investigations as durable
 * emergent threads, isolated from seeded scenarios and casual chatter.
 */
export function updateEmergentThreadsOnTurn(
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  createId: () => string,
): EmergentThread[] {
  const existing = [...(session.emergentThreads ?? [])];
  const facts = collectTurnFacts(turn, session);
  const commitmentIds = collectTurnCommitmentIds(turn, session);
  if (!isSubstantiveTurn(turn, facts, commitmentIds)) return existing;

  const tokens = collectTurnTopicTokens(turn, facts);
  const personIds = collectTurnPersonIds(turn, session);
  const factIds = collectTurnFactIds(turn);
  const matched =
    findBestMatchingThread(existing, tokens, personIds, factIds) ??
    findContinuationThread(existing, session, turn, tokens, personIds, facts);
  if (matched) {
    const updated = mergeIntoThread(
      matched,
      turn,
      session,
      tokens,
      personIds,
      commitmentIds,
    );
    return existing.map((t) => (t.id === matched.id ? updated : t));
  }

  if (
    existing.length >= MAX_EMERGENT_THREADS ||
    !hasEmergenceThreshold(session, turn, tokens, facts, commitmentIds)
  ) {
    return existing;
  }

  const bootstrapped =
    existing.length === 0
      ? bootstrapEmergentThreadFromHistory(
          session,
          turn,
          tokens,
          facts,
          createId,
        )
      : undefined;
  const baseThread =
    bootstrapped ??
    createEmergentThread(
      createId(),
      deriveThreadTitle(session, turn, facts, tokens),
      turn.id,
    );
  const created = mergeIntoThread(
    baseThread,
    turn,
    session,
    tokens,
    personIds,
    commitmentIds,
  );
  return [...existing, created];
}
