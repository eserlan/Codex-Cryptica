import { threadTopicWords } from "./dialogue-pacing";
import { countOverlap } from "./emergent-thread-collections";
import type {
  AdventureSession,
  CommittedAdventureTurn,
  EmergentThread,
  ProvisionalFact,
} from "./types";

const REPORT_EVIDENCE_RE =
  /\b(?:report|tell|inform|explain|show|bring|return\s+to|debrief|update|share\s+(?:what|the\s+evidence|the\s+findings)|what\s+(?:we|i)\s+found)\b/i;

function threadAllTopicTokens(thread: EmergentThread): string[] {
  const extra = [
    thread.title,
    ...thread.knownConsequences.slice(-4),
    ...thread.openQuestions.slice(-3),
  ].flatMap((text) => [...threadTopicWords(text)]);
  return [...new Set([...thread.topicTokens, ...extra])];
}

function scoreThreadMatch(
  thread: EmergentThread,
  tokens: readonly string[],
  personIds: readonly string[],
  factIds: readonly string[],
): number {
  const tokenScore = countOverlap(threadAllTopicTokens(thread), tokens);
  const factScore = countOverlap(thread.linkedFactIds, factIds);
  const personScore = countOverlap(thread.linkedPersonIds, personIds);
  // Never merge solely on shared location; require topic or fact/person+topic signal.
  if (tokenScore > 0) return tokenScore * 2 + factScore * 2 + personScore;
  return factScore > 0 ? factScore * 2 + personScore : 0;
}

export function findBestMatchingThread(
  threads: readonly EmergentThread[],
  tokens: readonly string[],
  personIds: readonly string[],
  factIds: readonly string[],
  minScore = 2,
): EmergentThread | undefined {
  let best: EmergentThread | undefined;
  let bestScore = 0;
  for (const thread of threads) {
    if (thread.status !== "open") continue;
    const total = scoreThreadMatch(thread, tokens, personIds, factIds);
    if (total > bestScore) {
      bestScore = total;
      best = thread;
    }
  }
  return bestScore >= minScore ? best : undefined;
}

function hasUnrelatedNewClue(
  facts: readonly ProvisionalFact[],
  thread: EmergentThread,
): boolean {
  const clues = facts.filter((f) => f.kind === "clue" || f.kind === "event");
  if (clues.length === 0) return false;
  const threadTokens = threadAllTopicTokens(thread);
  return clues.every(
    (f) =>
      countOverlap(
        [...threadTopicWords(`${f.name} ${f.summary}`)],
        threadTokens,
      ) === 0,
  );
}

function findObjectiveContinuation(
  openThreads: readonly EmergentThread[],
  session: AdventureSession,
  tokens: readonly string[],
): EmergentThread | undefined {
  const objMatches = openThreads.filter((thread) =>
    session.visibleState.objectives.some((obj) => {
      const objTokens = [...threadTopicWords(obj.text)];
      return (
        countOverlap(objTokens, tokens) >= 1 &&
        countOverlap(objTokens, threadAllTopicTokens(thread)) >= 1
      );
    }),
  );
  return objMatches.length === 1 ? objMatches[0] : undefined;
}

function findContactContinuation(
  openThreads: readonly EmergentThread[],
  personIds: readonly string[],
  facts: readonly ProvisionalFact[],
): EmergentThread | undefined {
  if (personIds.length === 0) return undefined;
  const personMatches = openThreads.filter(
    (t) =>
      countOverlap(t.linkedPersonIds, personIds) >= 1 &&
      !hasUnrelatedNewClue(facts, t),
  );
  return personMatches.length === 1 ? personMatches[0] : undefined;
}

export function findContinuationThread(
  threads: readonly EmergentThread[],
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  tokens: readonly string[],
  personIds: readonly string[],
  facts: readonly ProvisionalFact[],
): EmergentThread | undefined {
  const openThreads = threads.filter((t) => t.status === "open");
  if (openThreads.length === 0) return undefined;

  // Prefer an objective bridge, then a contact without an unrelated new clue.
  const continuation =
    findObjectiveContinuation(openThreads, session, tokens) ??
    findContactContinuation(openThreads, personIds, facts);
  if (continuation) return continuation;

  // 3. Explicit return-to-contact / report-evidence turn on the sole open case
  if (
    openThreads.length === 1 &&
    REPORT_EVIDENCE_RE.test(turn.playerAction) &&
    !hasUnrelatedNewClue(facts, openThreads[0]!)
  ) {
    return openThreads[0];
  }
  return undefined;
}
