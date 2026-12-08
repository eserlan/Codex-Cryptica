/** Compatibility entry point for thread outcomes and adventure completion. */
export { reconcileDuplicateEmergentThreads } from "./duplicate-emergent-threads";
export {
  reconcileThreadOutcomes,
  validResolvedScenarioIdsForTurn,
} from "./thread-outcome-reconciliation";
export {
  inspectLegacyThreadOutcomeCandidates,
  applyReviewedThreadOutcomes,
  type LegacyOutcomeCandidate,
} from "./legacy-thread-outcomes";
export { fnv1a32, completionEventId } from "./adventure-completion-identity";
export type { AdventureCompletionSummary } from "./adventure-completion-summary";
export { selectPendingAdventureCompletion } from "./adventure-completion-selection";
export {
  acknowledgeAdventureCompletion,
  type AcknowledgeCompletionResult,
} from "./adventure-completion-acknowledgement";
