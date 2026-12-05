import type {
  AdventureSession,
  EmergentThread,
  PlayerThreadOutcome,
} from "./types";

/** Spoiler-safe player projection stripping `gmOnlyDevelopments`. */
export function projectPlayerEmergentThreads(session: AdventureSession): Array<
  Omit<
    EmergentThread,
    "gmOnlyDevelopments" | "outcome" | "linkedCommitmentIds"
  > & {
    outcome?: PlayerThreadOutcome;
  }
> {
  return (session.emergentThreads ?? []).map((thread) => {
    const {
      gmOnlyDevelopments: _gmOnly,
      outcome,
      linkedCommitmentIds: _linkedCommitmentIds,
      ...playerSafe
    } = thread;
    if (!outcome) return playerSafe;
    const {
      sourceTurnId: _sourceTurnId,
      supportingFactIds: _supportingFactIds,
      supportingCommitmentIds: _supportingCommitmentIds,
      ...playerSafeOutcome
    } = outcome;
    return { ...playerSafe, outcome: playerSafeOutcome };
  });
}
