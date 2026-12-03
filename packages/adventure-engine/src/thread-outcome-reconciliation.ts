import {
  applyToEmergentThread,
  applyToScenarioItem,
} from "./thread-outcome-application";
import {
  buildOutcomeRecord,
  collectEvidenceSets,
  hasSufficientEvidence,
  resolveSupportingEvidence,
} from "./thread-outcome-evidence";
import type {
  AdventureSession,
  CommittedAdventureTurn,
  ThreadOutcomeProposal,
} from "./types";

function resolveOutcomeTargets(
  session: AdventureSession,
  proposal: ThreadOutcomeProposal,
) {
  const threads = session.emergentThreads ?? [];
  const emergentTarget = proposal.threadId
    ? threads.find((t) => t.id === proposal.threadId)
    : proposal.scenarioId
      ? threads.find((t) => t.linkedScenarioId === proposal.scenarioId)
      : undefined;
  const scenarioId =
    proposal.scenarioId ?? (!emergentTarget ? proposal.threadId : undefined);
  const scenarioTarget = scenarioId
    ? (session.scenarioCollection?.items ?? []).find(
        (item) => item.id === scenarioId,
      )
    : undefined;
  return { emergentTarget, scenarioTarget };
}

/**
 * Returns the set of scenario IDs whose same-turn outcome proposals target an
 * open scenario (heard or revealed this turn) and pass evidence validation.
 */
export function validResolvedScenarioIdsForTurn(
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  proposals: readonly ThreadOutcomeProposal[] | undefined,
  revealScenarioIds: readonly string[] = [],
): Set<string> {
  const validIds = new Set<string>();
  if (!proposals?.length) return validIds;
  const evidence = collectEvidenceSets(session, turn);
  for (const proposal of proposals) {
    if (!proposal.scenarioId || proposal.result === "cold") continue;
    const { scenarioTarget } = resolveOutcomeTargets(session, proposal);
    if (!scenarioTarget || scenarioTarget.status !== "open") continue;
    const isHeardOrRevealed =
      scenarioTarget.knowledge === "heard" ||
      revealScenarioIds.includes(scenarioTarget.id);
    if (!isHeardOrRevealed) continue;
    const { supportingFactIds, supportingCommitmentIds } =
      resolveSupportingEvidence(proposal, evidence);
    if (
      hasSufficientEvidence(
        proposal,
        supportingFactIds,
        supportingCommitmentIds,
      )
    ) {
      validIds.add(scenarioTarget.id);
    }
  }
  return validIds;
}

function reconcileSingleOutcome(
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  proposal: ThreadOutcomeProposal,
  evidence: ReturnType<typeof collectEvidenceSets>,
  now: string,
  dropped: string[],
): void {
  const { emergentTarget, scenarioTarget } = resolveOutcomeTargets(
    session,
    proposal,
  );
  if (!emergentTarget && !scenarioTarget) {
    const ref = proposal.threadId ?? proposal.scenarioId ?? "missing";
    dropped.push(`threadOutcomes: unknown target ${ref.slice(0, 80)}`);
    return;
  }
  const { supportingFactIds, supportingCommitmentIds } =
    resolveSupportingEvidence(proposal, evidence);
  if (
    !hasSufficientEvidence(proposal, supportingFactIds, supportingCommitmentIds)
  ) {
    dropped.push(
      `threadOutcomes: insufficient committed evidence for ${proposal.result}`,
    );
    return;
  }
  const outcome = buildOutcomeRecord(
    proposal,
    turn,
    now,
    supportingFactIds,
    supportingCommitmentIds,
  );
  if (emergentTarget) {
    applyToEmergentThread(session, emergentTarget, proposal, outcome, dropped);
  }
  if (scenarioTarget) {
    applyToScenarioItem(
      session,
      scenarioTarget,
      proposal,
      outcome,
      turn.id,
      now,
      dropped,
    );
  }
}

/**
 * Deterministically validates and applies GM-proposed goal/thread outcomes
 * against committed player-visible facts, causal commitments, and open
 * emergent threads or scenarios. Drops ungrounded or conflicting proposals
 * into `dropped` rather than fabricating proof.
 */
export function reconcileThreadOutcomes(
  session: AdventureSession,
  turn: CommittedAdventureTurn,
  proposals: readonly ThreadOutcomeProposal[] | undefined,
  now: string,
  dropped: string[],
): void {
  if (!proposals?.length) return;
  const evidence = collectEvidenceSets(session, turn);
  for (const proposal of proposals) {
    reconcileSingleOutcome(session, turn, proposal, evidence, now, dropped);
  }
}
