import type {
  AdventureSession,
  CommittedAdventureTurn,
  ThreadOutcome,
  ThreadOutcomeProposal,
} from "./types";

export function collectEvidenceSets(
  session: AdventureSession,
  turn: CommittedAdventureTurn,
) {
  const playerVisibleFactIds = new Set<string>([
    ...session.visibleState.knownFacts.map((f) => f.id),
    ...session.provisionalFacts
      .filter((f) => f.visibility === "player-visible")
      .map((f) => f.id),
  ]);
  const sameTurnVisibleFactIds = [
    ...turn.visiblePatch.knownFacts.add.map((f) => f.id),
    ...turn.provisionalFactIds.filter((id) => playerVisibleFactIds.has(id)),
  ];
  const validCommitmentIds = new Set<string>(
    (session.causalCommitments ?? []).map((c) => c.id),
  );
  const sameTurnCommitmentIds = (turn.causalCommitmentIds ?? []).filter((id) =>
    validCommitmentIds.has(id),
  );
  return {
    playerVisibleFactIds,
    sameTurnVisibleFactIds,
    validCommitmentIds,
    sameTurnCommitmentIds,
  };
}

export function resolveSupportingEvidence(
  proposal: ThreadOutcomeProposal,
  evidence: ReturnType<typeof collectEvidenceSets>,
) {
  const requestedFacts = (proposal.supportingFactIds ?? []).filter((id) =>
    evidence.playerVisibleFactIds.has(id),
  );
  const requestedCommitments = (proposal.supportingCommitmentIds ?? []).filter(
    (id) => evidence.validCommitmentIds.has(id),
  );
  const useSameTurnFallback =
    requestedFacts.length === 0 && requestedCommitments.length === 0;
  const supportingFactIds = [
    ...new Set(
      useSameTurnFallback ? evidence.sameTurnVisibleFactIds : requestedFacts,
    ),
  ].slice(0, 16);
  const supportingCommitmentIds = [
    ...new Set(
      useSameTurnFallback
        ? evidence.sameTurnCommitmentIds
        : requestedCommitments,
    ),
  ].slice(0, 16);
  return { supportingFactIds, supportingCommitmentIds };
}

export function buildOutcomeRecord(
  proposal: ThreadOutcomeProposal,
  turn: CommittedAdventureTurn,
  now: string,
  supportingFactIds: string[],
  supportingCommitmentIds: string[],
): ThreadOutcome {
  const unresolved = proposal.unresolvedConsequences
    ?.map((entry) => entry.trim().slice(0, 600))
    .filter(Boolean)
    .slice(0, 6);
  return {
    result: proposal.result,
    reason: proposal.reason.trim().slice(0, 600),
    sourceTurnId: turn.id,
    supportingFactIds,
    supportingCommitmentIds,
    recordedAt: now,
    sequence: turn.sequence,
    ...(unresolved && unresolved.length > 0
      ? { unresolvedConsequences: unresolved }
      : {}),
  };
}

export function hasSufficientEvidence(
  proposal: ThreadOutcomeProposal,
  supportingFactIds: readonly string[],
  supportingCommitmentIds: readonly string[],
): boolean {
  if (proposal.result !== "achieved" && proposal.result !== "failed") {
    return true;
  }
  if (supportingFactIds.length > 0 || supportingCommitmentIds.length > 0) {
    return true;
  }
  return false;
}
