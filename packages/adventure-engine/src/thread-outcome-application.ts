import { scenarioEventSchema } from "./scenario-schemas";
import { reconcileScenarioPressure } from "./scenario-pressure";
import { pushUniqueBounded } from "./thread-outcome-lists";
import type {
  AdventureSession,
  EmergentThread,
  EmergentThreadStatus,
  ScenarioItem,
  ThreadOutcome,
  ThreadOutcomeProposal,
  ThreadOutcomeResult,
} from "./types";

function resultToEmergentStatus(
  result: ThreadOutcomeResult,
): EmergentThreadStatus {
  if (result === "abandoned") return "abandoned";
  if (result === "cold") return "cold";
  return "resolved";
}

export function applyToEmergentThread(
  session: AdventureSession,
  thread: EmergentThread,
  proposal: ThreadOutcomeProposal,
  outcome: ThreadOutcome,
  dropped: string[],
): void {
  if (thread.status !== "open") {
    if (isSameOutcome(thread.outcome, outcome)) {
      return;
    }
    dropped.push(
      `threadOutcomes: thread ${thread.id} already ${thread.status}`,
    );
    return;
  }
  const nextStatus = resultToEmergentStatus(outcome.result);
  const nextGoal = proposal.goal?.trim().slice(0, 240);
  session.emergentThreads = (session.emergentThreads ?? []).map((item) =>
    item.id === thread.id
      ? {
          ...item,
          status: nextStatus,
          outcome,
          ...(nextGoal ? { goal: nextGoal } : {}),
          linkedFactIds: pushUniqueBounded(
            item.linkedFactIds,
            outcome.supportingFactIds,
            32,
          ),
          linkedCommitmentIds: pushUniqueBounded(
            item.linkedCommitmentIds,
            outcome.supportingCommitmentIds,
            24,
          ),
          updatedAtTurnId: outcome.sourceTurnId,
        }
      : item,
  );
  if (session.focusedEmergentThreadId === thread.id) {
    session.focusedEmergentThreadId = null;
  }
}

function appendScenarioOutcomeEvent(
  events: readonly ScenarioItem["events"][number][],
  reason: string,
  turnId: string,
  now: string,
) {
  if (events.length >= 100) return [...events];
  const parsed = scenarioEventSchema.safeParse({
    id: `${turnId.slice(0, 120)}:outcome:${events.length + 1}`,
    kind: "status-change",
    visibility: "player",
    text: reason,
    at: now,
    turnId,
  });
  return parsed.success ? [...events, parsed.data] : [...events];
}

function isSameOutcome(
  existing: ThreadOutcome | undefined,
  incoming: ThreadOutcome,
): boolean {
  return (
    existing?.sourceTurnId === incoming.sourceTurnId ||
    existing?.result === incoming.result
  );
}

export function applyToScenarioItem(
  session: AdventureSession,
  scenario: ScenarioItem,
  proposal: ThreadOutcomeProposal,
  outcome: ThreadOutcome,
  turnId: string,
  now: string,
  dropped: string[],
): void {
  if (scenario.knowledge === "unheard") {
    dropped.push(`threadOutcomes: scenario ${scenario.id} is unheard`);
    return;
  }
  if (scenario.status !== "open") {
    if (!isSameOutcome(scenario.outcome, outcome)) {
      dropped.push(
        `threadOutcomes: scenario ${scenario.id} already ${scenario.status}`,
      );
    }
    return;
  }
  if (outcome.result === "cold") {
    dropped.push(
      `threadOutcomes: scenario ${scenario.id} does not support cold status`,
    );
    return;
  }
  const nextGoal = proposal.goal?.trim().slice(0, 240);
  scenario.status = outcome.result === "abandoned" ? "abandoned" : "resolved";
  scenario.outcome = outcome;
  if (scenario.pressure) {
    scenario.pressure = reconcileScenarioPressure(scenario, session);
  }
  scenario.events = appendScenarioOutcomeEvent(
    scenario.events,
    outcome.reason,
    turnId,
    now,
  );
  if (nextGoal) scenario.goal = nextGoal;
  if (session.scenarioCollection?.focusedScenarioId === scenario.id) {
    session.scenarioCollection.focusedScenarioId = null;
  }
}
