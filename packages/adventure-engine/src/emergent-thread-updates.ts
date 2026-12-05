import {
  MAX_THREAD_TOKENS,
  MAX_THREAD_IDS,
  MAX_THREAD_FACTS,
  MAX_THREAD_QUESTIONS,
  MAX_THREAD_CONSEQUENCES,
  MAX_THREAD_GM_DEVS,
  pushBoundedUnique,
} from "./emergent-thread-collections";
import { collectTurnFactIds } from "./emergent-thread-evidence";
import { refineThreadTitle } from "./emergent-thread-titles";
import { isInvestigativeInquiry } from "./turn-progression";
import type {
  AdventureSession,
  CommittedAdventureTurn,
  EmergentThread,
} from "./types";

export function createEmergentThread(
  id: string,
  title: string,
  turnId: string,
  provenance: EmergentThread["provenance"] = "play",
  topicTokens: string[] = [],
): EmergentThread {
  return {
    id,
    title,
    status: "open",
    provenance,
    topicTokens,
    linkedPersonIds: [],
    linkedPlaceIds: [],
    linkedFactIds: [],
    linkedCommitmentIds: [],
    openQuestions: [],
    knownConsequences: [],
    gmOnlyDevelopments: [],
    createdAtTurnId: turnId,
    updatedAtTurnId: turnId,
    turnCount: 0,
  };
}

function collectGmDevelopments(
  turn: CommittedAdventureTurn,
  session: AdventureSession,
  commitmentIds: readonly string[],
): string[] {
  const devs: string[] = [];
  for (const cid of commitmentIds) {
    const c = (session.causalCommitments ?? []).find((item) => item.id === cid);
    if (c) devs.push(`${c.subject}: ${c.summary}`.slice(0, 180));
  }
  for (const gm of turn.hiddenPatch.gmThreads.add) {
    devs.push(gm.text.slice(0, 180));
  }
  return devs;
}

function mergeThreadLinks(
  thread: EmergentThread,
  tokens: readonly string[],
  personIds: readonly string[],
  placeIds: readonly string[],
  factIds: readonly string[],
  commitmentIds: readonly string[],
): Pick<
  EmergentThread,
  | "topicTokens"
  | "linkedPersonIds"
  | "linkedPlaceIds"
  | "linkedFactIds"
  | "linkedCommitmentIds"
> {
  return {
    topicTokens: pushBoundedUnique(
      thread.topicTokens,
      tokens,
      MAX_THREAD_TOKENS,
    ),
    linkedPersonIds: pushBoundedUnique(
      thread.linkedPersonIds,
      personIds,
      MAX_THREAD_IDS,
    ),
    linkedPlaceIds: pushBoundedUnique(
      thread.linkedPlaceIds,
      placeIds,
      MAX_THREAD_IDS,
    ),
    linkedFactIds: pushBoundedUnique(
      thread.linkedFactIds,
      factIds,
      MAX_THREAD_FACTS,
    ),
    linkedCommitmentIds: pushBoundedUnique(
      thread.linkedCommitmentIds,
      commitmentIds,
      MAX_THREAD_IDS,
    ),
  };
}

export function mergeIntoThread(
  thread: EmergentThread,
  turn: CommittedAdventureTurn,
  session: AdventureSession,
  tokens: readonly string[],
  personIds: readonly string[],
  commitmentIds: readonly string[],
  placeIdOverride?: string,
): EmergentThread {
  const resolvedPlaceId = placeIdOverride ?? session.currentPlaceId;
  const placeIds = resolvedPlaceId ? [resolvedPlaceId] : [];
  const factIds = collectTurnFactIds(turn);
  const consequences = turn.visiblePatch.knownFacts.add.map((f) => f.text);
  const questions = isInvestigativeInquiry(turn.playerAction)
    ? [turn.playerAction.trim()]
    : [];
  const gmDevs = collectGmDevelopments(turn, session, commitmentIds);
  return {
    ...thread,
    title: refineThreadTitle(thread, session, turn, tokens),
    ...mergeThreadLinks(
      thread,
      tokens,
      personIds,
      placeIds,
      factIds,
      commitmentIds,
    ),
    openQuestions: pushBoundedUnique(
      thread.openQuestions,
      questions,
      MAX_THREAD_QUESTIONS,
    ),
    knownConsequences: pushBoundedUnique(
      thread.knownConsequences,
      consequences,
      MAX_THREAD_CONSEQUENCES,
    ),
    gmOnlyDevelopments: pushBoundedUnique(
      thread.gmOnlyDevelopments,
      gmDevs,
      MAX_THREAD_GM_DEVS,
    ),
    updatedAtTurnId: turn.id,
    turnCount: thread.turnCount + 1,
  };
}
