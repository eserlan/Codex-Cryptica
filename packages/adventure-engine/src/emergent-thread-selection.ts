import { threadTopicWords } from "./dialogue-pacing";
import { findBestMatchingThread } from "./emergent-thread-matching";
import {
  isDisengagementAction,
  latestResolvedGoal,
} from "./gm-director-action-matching";
import type { AdventureSession, EmergentThread } from "./types";

const EXPLORE_PIVOT_RE =
  /^(?:i\s+)?(?:explore|browse|wander|stroll|shop|relax|rest|eat|drink|sleep|ignore|walk\s+away)\b/i;

function selectRehydratedEmergentThread(
  session: AdventureSession,
  openThreads: readonly EmergentThread[],
): EmergentThread | undefined {
  const latest = openThreads.at(-1);
  if (!latest) return undefined;
  const updatedIdx = session.turns.findIndex(
    (t) => t.id === latest.updatedAtTurnId,
  );
  const updatedSeq =
    updatedIdx >= 0
      ? session.turns[updatedIdx]!.sequence
      : session.turns.length;
  const resolvedGoal = latestResolvedGoal(session);
  if (resolvedGoal && updatedSeq < resolvedGoal.sequence) return undefined;
  if (updatedIdx >= 0 && session.turns.length - 1 - updatedIdx >= 2) {
    return undefined;
  }
  return latest;
}

/**
 * Selects the emergent thread actively pursued by `effectiveAction` (or
 * rehydrated on reload when no unrelated free-play pivot or post-resolution
 * shift is occurring).
 */
export function selectPursuedEmergentThread(
  session: AdventureSession,
  effectiveAction?: string,
): EmergentThread | undefined {
  const openThreads = (session.emergentThreads ?? []).filter(
    (t) => t.status === "open",
  );
  if (openThreads.length === 0) return undefined;

  const focused = session.focusedEmergentThreadId
    ? openThreads.find((t) => t.id === session.focusedEmergentThreadId)
    : undefined;

  if (!effectiveAction) {
    return focused ?? selectRehydratedEmergentThread(session, openThreads);
  }
  if (
    isDisengagementAction(effectiveAction) ||
    EXPLORE_PIVOT_RE.test(effectiveAction.trim())
  ) {
    return undefined;
  }
  const actionTokens = [...threadTopicWords(effectiveAction)];
  return (
    findBestMatchingThread(openThreads, actionTokens, [], [], 4) ?? focused
  );
}
