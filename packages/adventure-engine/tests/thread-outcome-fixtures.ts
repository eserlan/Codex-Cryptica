import type {
  CommittedAdventureTurn,
  EmergentThread,
  PendingRoll,
  ThreadOutcome,
} from "../src/types";
import { emptyHiddenPatch, emptyVisiblePatch, now } from "./reducer-fixtures";

export function emergentThread(
  overrides: Partial<EmergentThread> = {},
): EmergentThread {
  return {
    id: "thread-1",
    title: "The water compact",
    status: "open",
    provenance: "play",
    topicTokens: [],
    linkedPersonIds: [],
    linkedPlaceIds: [],
    linkedFactIds: [],
    linkedCommitmentIds: [],
    openQuestions: [],
    knownConsequences: [],
    gmOnlyDevelopments: [],
    createdAtTurnId: "turn-1",
    updatedAtTurnId: "turn-1",
    turnCount: 1,
    ...overrides,
  };
}

export function committedTurn(
  overrides: Partial<CommittedAdventureTurn> = {},
): CommittedAdventureTurn {
  return {
    id: "turn-1",
    sequence: 1,
    inputId: "input-1",
    playerAction: "Seal the compact.",
    narration: "The council seals the compact.",
    visiblePatch: emptyVisiblePatch(),
    hiddenPatch: emptyHiddenPatch(),
    revealedSecretIds: [],
    sourceRecordIds: [],
    provisionalFactIds: [],
    committedAt: now,
    ...overrides,
  };
}

export function threadOutcome(
  overrides: Partial<ThreadOutcome> = {},
): ThreadOutcome {
  return {
    result: "achieved",
    reason: "The council sealed the compact.",
    sourceTurnId: "turn-1",
    supportingFactIds: ["fact-1"],
    supportingCommitmentIds: [],
    recordedAt: now,
    sequence: 1,
    ...overrides,
  };
}

export function pendingRoll(): PendingRoll {
  return {
    id: "roll-1",
    inputId: "input-1",
    playerAction: "Seal the compact.",
    setupNarration: "The council considers the compact.",
    uncertainty: "Will they agree?",
    stakes: "The compact.",
    resolutionStatus: "awaiting-outcome",
    createdAt: now,
  };
}
