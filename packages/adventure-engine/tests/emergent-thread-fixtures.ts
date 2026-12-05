import type {
  AdventureOocExchange,
  CausalCommitment,
  CommittedAdventureTurn,
  EmergentThread,
  ProvisionalFact,
  ThreadOutcome,
} from "../src/types";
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

export function exchange(
  overrides: Partial<AdventureOocExchange> = {},
): AdventureOocExchange {
  return {
    id: "ooc-water",
    kind: "ooc",
    question: "What about the water compact?",
    answer: "The compact governs cistern access.",
    status: "answered",
    classification: "established",
    afterTurnCount: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

export function outcome(overrides: Partial<ThreadOutcome> = {}): ThreadOutcome {
  return {
    result: "achieved",
    reason: "Water access restored",
    sourceTurnId: "turn-2",
    supportingFactIds: ["fact-private"],
    supportingCommitmentIds: ["commitment-private"],
    recordedAt: now,
    sequence: 2,
    ...overrides,
  };
}

export function fact(
  overrides: Partial<ProvisionalFact> = {},
): ProvisionalFact {
  return {
    id: "fact-water",
    kind: "clue",
    name: "Water seal",
    summary: "Broken compact seal.",
    visibility: "player-visible",
    ...overrides,
  };
}

export function commitment(
  overrides: Partial<CausalCommitment> = {},
): CausalCommitment {
  return {
    id: "commitment-water",
    kind: "mechanism",
    commitmentClass: "supporting-explanation",
    subject: "Water seal",
    summary: "A hidden saboteur broke the seal.",
    status: "committed",
    sourceTurnId: "turn-1",
    sourceRevision: 0,
    ...overrides,
  };
}
