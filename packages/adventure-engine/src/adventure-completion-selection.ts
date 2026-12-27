import { completionEventId } from "./adventure-completion-identity";
import type { AdventureJsonV1 } from "./adventure-json/schema";
import { buildEndingCompletionCandidate } from "./package-endings";
import {
  buildCompletionCandidate,
  type AdventureCompletionSummary,
} from "./adventure-completion-summary";
import type {
  AdventureSession,
  EmergentThread,
  ScenarioItem,
  ThreadOutcome,
} from "./types";

function completionOutcomeIdentity(outcome: ThreadOutcome): string {
  return JSON.stringify([
    outcome.sourceTurnId,
    outcome.result,
    outcome.reason,
    outcome.supportingFactIds,
    outcome.supportingCommitmentIds,
  ]);
}

function hasMirroredEmergentCompletion(
  session: AdventureSession,
  scenarioId: string,
  outcome: ThreadOutcome,
): boolean {
  const identity = completionOutcomeIdentity(outcome);
  return (session.emergentThreads ?? []).some(
    (thread) =>
      thread.linkedScenarioId === scenarioId &&
      thread.status === "resolved" &&
      thread.outcome !== undefined &&
      completionOutcomeIdentity(thread.outcome) === identity,
  );
}

interface SequencedCompletion {
  sequence: number;
  summary: AdventureCompletionSummary;
}

function buildEmergentCompletion(
  session: AdventureSession,
  thread: EmergentThread,
): AdventureCompletionSummary | null {
  const outcome = thread.outcome;
  if (!outcome || thread.status !== "resolved") return null;
  const goal = thread.goal?.trim();
  if (!goal) return null;
  return buildCompletionCandidate(
    session,
    "emergent",
    thread.id,
    goal,
    outcome,
  );
}

function buildScenarioCompletion(
  session: AdventureSession,
  scenario: ScenarioItem,
): AdventureCompletionSummary | null {
  const outcome = scenario.outcome;
  if (
    !outcome ||
    scenario.knowledge !== "heard" ||
    scenario.status !== "resolved"
  ) {
    return null;
  }
  if (hasMirroredEmergentCompletion(session, scenario.id, outcome)) return null;
  const heading = scenario.goal?.trim() || scenario.playerVisible.lead;
  return buildCompletionCandidate(
    session,
    "scenario",
    scenario.id,
    heading,
    outcome,
  );
}

function* collectCompletions<T extends { outcome?: ThreadOutcome }>(
  items: readonly T[],
  buildSummary: (item: T) => AdventureCompletionSummary | null,
  sourceTurnId?: string,
): Generator<SequencedCompletion> {
  for (const item of items) {
    const outcome = item.outcome;
    if (!outcome) continue;
    if (sourceTurnId !== undefined && outcome.sourceTurnId !== sourceTurnId)
      continue;
    const summary = buildSummary(item);
    if (summary) yield { sequence: outcome.sequence, summary };
  }
}

function* collectAdventureCompletions(
  session: AdventureSession,
  sourceTurnId?: string,
): Generator<SequencedCompletion> {
  yield* collectCompletions(
    session.emergentThreads ?? [],
    (thread) => buildEmergentCompletion(session, thread),
    sourceTurnId,
  );
  yield* collectCompletions(
    session.scenarioCollection?.items ?? [],
    (scenario) => buildScenarioCompletion(session, scenario),
    sourceTurnId,
  );
}

function selectLatestUnacknowledgedCompletion(
  session: AdventureSession,
  sourcePackage?: AdventureJsonV1,
): AdventureCompletionSummary | null {
  const candidates: SequencedCompletion[] = [];
  if (sourcePackage) {
    const endingSummary = buildEndingCompletionCandidate(
      session,
      sourcePackage,
      { includeUnacknowledged: true },
    );
    if (endingSummary) {
      const turnSeq =
        session.turns.find(
          (turn) =>
            turn.reachedEndingId === endingSummary.targetId &&
            completionEventId("ending", turn.reachedEndingId, {
              sourceTurnId: turn.id,
            }) === endingSummary.eventId,
        )?.sequence ?? session.turns.length;
      candidates.push({ sequence: turnSeq, summary: endingSummary });
    }
  }
  candidates.push(...collectAdventureCompletions(session));
  candidates.sort((a, b) => b.sequence - a.sequence);
  return candidates[0]?.summary ?? null;
}

/**
 * Returns the single newly committed, significant goal completion eligible for
 * the one-time Adventure Complete epilogue panel, or `null` when none applies.
 * By default inspects only outcomes committed on the latest turn so old/replayed
 * outcomes never trigger a celebration; pass `includeUnacknowledged: true` when
 * checking explicit finish/handoff flows.
 */
export function selectPendingAdventureCompletion(
  session: AdventureSession,
  options: {
    includeUnacknowledged?: boolean;
    sourcePackage?: AdventureJsonV1;
  } = {},
): AdventureCompletionSummary | null {
  if (session.status !== "active" || session.pendingRoll) return null;
  if (options.includeUnacknowledged) {
    return selectLatestUnacknowledgedCompletion(session, options.sourcePackage);
  }
  const lastTurn = session.turns.at(-1);
  if (!lastTurn) return null;
  if (options.sourcePackage) {
    const endingCandidate = buildEndingCompletionCandidate(
      session,
      options.sourcePackage,
    );
    if (endingCandidate) return endingCandidate;
  }
  const [candidate] = collectAdventureCompletions(session, lastTurn.id);
  return candidate?.summary ?? null;
}
