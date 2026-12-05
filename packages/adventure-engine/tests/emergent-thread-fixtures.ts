import type { CommittedAdventureTurn, EmergentThread } from "../src/types";
import { emptyHiddenPatch, emptyVisiblePatch, now } from "./reducer-fixtures";

export function thread(
  overrides: Partial<EmergentThread> = {},
): EmergentThread {
  return {
    id: "thread-water",
    title: "Water compact",
    status: "open",
    provenance: "play",
    topicTokens: ["water", "compact"],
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

export function turn(
  overrides: Partial<CommittedAdventureTurn> = {},
): CommittedAdventureTurn {
  return {
    id: "turn-1",
    sequence: 1,
    inputId: "input-1",
    playerAction: "Inspect the water compact.",
    narration: "A water seal is broken.",
    visiblePatch: emptyVisiblePatch(),
    hiddenPatch: emptyHiddenPatch(),
    revealedSecretIds: [],
    sourceRecordIds: [],
    provisionalFactIds: [],
    committedAt: now,
    ...overrides,
  };
}
