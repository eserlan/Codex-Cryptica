import { threadTopicWords } from "./dialogue-pacing";
import { isLowSignalThreadTitle } from "./emergent-threads";
import { pushUniqueBounded } from "./thread-outcome-lists";
import type { EmergentThread } from "./types";

function normalizeThreadKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function countIdOverlap(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const set = new Set(a);
  let count = 0;
  for (const item of new Set(b)) {
    if (set.has(item)) count += 1;
  }
  return count;
}

function normalizeGoalKey(goal: string | undefined): string | null {
  if (!goal) return null;
  const normalized = normalizeThreadKey(goal);
  return normalized.length > 0 ? normalized : null;
}

function areThreadGoalsCompatible(
  a: EmergentThread,
  b: EmergentThread,
): boolean {
  if (!a.goal || !b.goal) return true;
  const keyA = normalizeGoalKey(a.goal);
  const keyB = normalizeGoalKey(b.goal);
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;
  return (
    countIdOverlap(
      [...threadTopicWords(a.goal)],
      [...threadTopicWords(b.goal)],
    ) >= 2
  );
}

function hasCaseEvidenceOverlap(
  existing: EmergentThread,
  candidate: EmergentThread,
): boolean {
  const sharedFacts = countIdOverlap(
    existing.linkedFactIds,
    candidate.linkedFactIds,
  );
  const sharedCommitments = countIdOverlap(
    existing.linkedCommitmentIds,
    candidate.linkedCommitmentIds,
  );
  if (sharedFacts >= 2 || sharedCommitments >= 1) return true;
  const sharedTokens = countIdOverlap(
    existing.topicTokens,
    candidate.topicTokens,
  );
  if (sharedTokens < 3) return false;
  const sharedPersons = countIdOverlap(
    existing.linkedPersonIds,
    candidate.linkedPersonIds,
  );
  const existingGoalKey = normalizeGoalKey(existing.goal);
  const candidateGoalKey = normalizeGoalKey(candidate.goal);
  return (
    sharedFacts >= 1 ||
    sharedPersons >= 1 ||
    Boolean(existingGoalKey && existingGoalKey === candidateGoalKey)
  );
}

function areThreadsSameCase(
  existing: EmergentThread,
  candidate: EmergentThread,
): boolean {
  if (existing.status !== "open" || candidate.status !== "open") return false;
  if (!areThreadGoalsCompatible(existing, candidate)) return false;
  if (
    existing.linkedScenarioId &&
    existing.linkedScenarioId === candidate.linkedScenarioId
  ) {
    return true;
  }
  const existingKey = normalizeThreadKey(existing.title);
  if (
    existingKey.length > 0 &&
    existingKey === normalizeThreadKey(candidate.title)
  ) {
    return true;
  }
  return hasCaseEvidenceOverlap(existing, candidate);
}

function resolveMergedTitle(
  primary: EmergentThread,
  duplicate: EmergentThread,
): { title: string; userEditedTitle?: boolean } {
  if (primary.userEditedTitle) {
    return { title: primary.title, userEditedTitle: true };
  }
  if (duplicate.userEditedTitle) {
    return { title: duplicate.title, userEditedTitle: true };
  }
  if (
    isLowSignalThreadTitle(primary.title) &&
    !isLowSignalThreadTitle(duplicate.title)
  ) {
    return { title: duplicate.title };
  }
  return { title: primary.title };
}

function mergeTwoThreads(
  primary: EmergentThread,
  duplicate: EmergentThread,
): EmergentThread {
  const titleUpdate = resolveMergedTitle(primary, duplicate);
  return {
    ...primary,
    ...titleUpdate,
    goal: primary.goal ?? duplicate.goal,
    outcome: primary.outcome ?? duplicate.outcome,
    provenance:
      primary.provenance !== duplicate.provenance
        ? "mixed"
        : primary.provenance,
    topicTokens: pushUniqueBounded(
      primary.topicTokens,
      duplicate.topicTokens,
      16,
    ),
    linkedPersonIds: pushUniqueBounded(
      primary.linkedPersonIds,
      duplicate.linkedPersonIds,
      24,
    ),
    linkedPlaceIds: pushUniqueBounded(
      primary.linkedPlaceIds,
      duplicate.linkedPlaceIds,
      24,
    ),
    linkedFactIds: pushUniqueBounded(
      primary.linkedFactIds,
      duplicate.linkedFactIds,
      32,
    ),
    linkedCommitmentIds: pushUniqueBounded(
      primary.linkedCommitmentIds,
      duplicate.linkedCommitmentIds,
      24,
    ),
    openQuestions: pushUniqueBounded(
      primary.openQuestions,
      duplicate.openQuestions,
      8,
    ),
    knownConsequences: pushUniqueBounded(
      primary.knownConsequences,
      duplicate.knownConsequences,
      12,
    ),
    gmOnlyDevelopments: pushUniqueBounded(
      primary.gmOnlyDevelopments,
      duplicate.gmOnlyDevelopments,
      8,
    ),
    linkedScenarioId: primary.linkedScenarioId ?? duplicate.linkedScenarioId,
    updatedAtTurnId: duplicate.updatedAtTurnId,
    turnCount: primary.turnCount + duplicate.turnCount,
  };
}

/**
 * Safely reconciles duplicate open emergent threads that share a linked
 * scenario, identical normalised title, or demonstrable case/evidence overlap
 * with compatible goals, preserving the earliest thread ID.
 */
export function reconcileDuplicateEmergentThreads(
  threads: readonly EmergentThread[],
): { threads: EmergentThread[]; idRemap: Record<string, string> } {
  const result: EmergentThread[] = [];
  const idRemap: Record<string, string> = {};
  for (const thread of threads) {
    const matchIndex = result.findIndex((existing) =>
      areThreadsSameCase(existing, thread),
    );
    if (matchIndex === -1) {
      result.push(thread);
    } else {
      const primary = result[matchIndex]!;
      idRemap[thread.id] = primary.id;
      result[matchIndex] = mergeTwoThreads(primary, thread);
    }
  }
  return { threads: result, idRemap };
}
