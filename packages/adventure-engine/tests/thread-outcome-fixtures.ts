import type { EmergentThread } from "../src/types";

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
