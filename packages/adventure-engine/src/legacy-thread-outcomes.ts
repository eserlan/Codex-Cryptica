import { reconcileDuplicateEmergentThreads } from "./duplicate-emergent-threads";
import { reconcileThreadOutcomes } from "./thread-outcome-reconciliation";
import type {
  AdventureSession,
  EmergentThread,
  ThreadOutcomeProposal,
  ThreadOutcomeResult,
} from "./types";

export interface LegacyOutcomeCandidate {
  threadId: string;
  title: string;
  suggestedResult: ThreadOutcomeResult;
  reason: string;
  supportingFactIds: string[];
  supportingCommitmentIds: string[];
}

const LEGACY_RESOLUTION_RE =
  /\b(?:ratified|sealed|proclaimed|compact|resolved|settled|completed|abandoned)\b/i;

function inspectScenarioCandidate(
  session: AdventureSession,
  thread: EmergentThread,
): LegacyOutcomeCandidate | undefined {
  if (!thread.linkedScenarioId) return undefined;
  const scenario = (session.scenarioCollection?.items ?? []).find(
    (s) => s.id === thread.linkedScenarioId && s.status !== "open",
  );
  if (!scenario) return undefined;
  return {
    threadId: thread.id,
    title: thread.title,
    suggestedResult: scenario.status === "abandoned" ? "abandoned" : "achieved",
    reason:
      scenario.outcome?.reason ??
      `Linked scenario "${scenario.playerVisible.lead}" is ${scenario.status}.`,
    supportingFactIds: thread.linkedFactIds.slice(0, 6),
    supportingCommitmentIds: thread.linkedCommitmentIds.slice(0, 6),
  };
}

function inspectFactCandidate(
  session: AdventureSession,
  thread: EmergentThread,
  recentTurnIds: ReadonlySet<string>,
): LegacyOutcomeCandidate | undefined {
  const hasRecentActivity =
    recentTurnIds.size === 0 || recentTurnIds.has(thread.updatedAtTurnId);
  if (!hasRecentActivity) return undefined;
  const matchingFacts = session.visibleState.knownFacts.filter(
    (f) =>
      thread.linkedFactIds.includes(f.id) && LEGACY_RESOLUTION_RE.test(f.text),
  );
  if (matchingFacts.length === 0) return undefined;
  return {
    threadId: thread.id,
    title: thread.title,
    suggestedResult: "achieved",
    reason: matchingFacts.at(-1)!.text.slice(0, 240),
    supportingFactIds: matchingFacts.map((f) => f.id).slice(0, 6),
    supportingCommitmentIds: thread.linkedCommitmentIds.slice(0, 6),
  };
}

/**
 * Pure, read-only inspection for older sessions: identifies open emergent
 * threads that already appear to have a committed completion signal (such as
 * a linked resolved scenario or explicit resolution facts) for human review.
 * Never mutates the session or rewrites transcript turns.
 */
export function inspectLegacyThreadOutcomeCandidates(
  session: AdventureSession,
  maxLookbackTurns = 12,
): LegacyOutcomeCandidate[] {
  const threads = (session.emergentThreads ?? []).filter(
    (t) => t.status === "open" && !t.outcome,
  );
  if (threads.length === 0) return [];
  const recentTurnIds = new Set(
    session.turns.slice(-maxLookbackTurns).map((t) => t.id),
  );
  const candidates: LegacyOutcomeCandidate[] = [];
  for (const thread of threads) {
    const candidate =
      inspectScenarioCandidate(session, thread) ??
      inspectFactCandidate(session, thread, recentTurnIds);
    if (candidate) candidates.push(candidate);
  }
  return candidates.slice(0, 8);
}

/**
 * Applies explicitly reviewed outcome proposals to an existing session without
 * rewriting transcript turns.
 */
export function applyReviewedThreadOutcomes(
  sessionInput: AdventureSession,
  approvals: readonly ThreadOutcomeProposal[],
  now: string,
): { session: AdventureSession; dropped: string[] } {
  const session = structuredClone(sessionInput);
  const lastTurn = session.turns.at(-1);
  if (!lastTurn || approvals.length === 0) {
    return { session, dropped: [] };
  }
  let reconciledApprovals = approvals;
  if (session.emergentThreads?.length) {
    const deduped = reconcileDuplicateEmergentThreads(session.emergentThreads);
    session.emergentThreads = deduped.threads;
    if (
      session.focusedEmergentThreadId &&
      deduped.idRemap[session.focusedEmergentThreadId]
    ) {
      session.focusedEmergentThreadId =
        deduped.idRemap[session.focusedEmergentThreadId]!;
    }
    reconciledApprovals = approvals.map((approval) =>
      approval.threadId && deduped.idRemap[approval.threadId]
        ? { ...approval, threadId: deduped.idRemap[approval.threadId]! }
        : approval,
    );
  }
  const dropped: string[] = [];
  reconcileThreadOutcomes(session, lastTurn, reconciledApprovals, now, dropped);
  return { session, dropped };
}
