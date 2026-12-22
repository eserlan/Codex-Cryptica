import { describe, expect, it } from "vitest";
import {
  projectOocExchanges,
  projectTranscript,
} from "./solo-player-conversation.js";
import {
  playerSession,
  playerTurn,
  playerGuard,
} from "./solo-player-test-fixtures.js";

describe("player conversation", () => {
  it("preserves actions, redacts narration and filters suggestions and time causes", () => {
    const turn = {
      ...playerTurn(),
      playerAction: "Hidden player input",
      narration: "Hidden scene",
      suggestedActions: ["Wait", "Hidden path"],
      timeAdvance: { minutes: 5, cause: "Hidden cause" },
    };
    expect(projectTranscript([turn], playerGuard())[0]).toEqual({
      sequence: 1,
      playerAction: "Hidden player input",
      narration: "Some details from this scene are hidden.",
      committedAt: turn.committedAt,
      suggestedActions: ["Wait"],
    });
    expect(
      projectTranscript(
        [
          {
            ...turn,
            narration: " ",
            timeAdvance: { minutes: 5, cause: "Walking" },
          },
        ],
        playerGuard(),
      )[0],
    ).toMatchObject({
      narration: "",
      timeAdvance: { minutes: 5, cause: "Walking" },
    });
  });
  it("projects all OOC statuses without leaking raw errors or hidden answers", () => {
    const session = playerSession();
    const metadata = {
      kind: "ooc" as const,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
    session.oocExchanges = [
      {
        ...metadata,
        id: "pending",
        question: "Where?",
        status: "pending",
        afterTurnCount: 0,
        conflictNotice: "Wait",
      },
      {
        ...metadata,
        id: "failed",
        question: "Why?",
        status: "failed",
        afterTurnCount: 1,
        errorMessage: "Hidden error",
        conflictNotice: "Safe conflict",
      },
      {
        ...metadata,
        id: "answered",
        question: "Who?",
        status: "answered",
        afterTurnCount: 1,
        answer: "Hidden answer",
        conflictNotice: "Hidden conflict",
      },
      {
        ...metadata,
        id: "empty",
        question: "What?",
        status: "answered",
        afterTurnCount: 1,
        answer: " ",
      },
    ];
    expect(projectOocExchanges(session, playerGuard())).toEqual([
      {
        id: "pending",
        question: "Where?",
        status: "pending",
        afterTurnCount: 0,
      },
      {
        id: "failed",
        question: "Why?",
        status: "failed",
        afterTurnCount: 1,
        errorMessage: "Couldn't answer that question right now.",
        conflictNotice: "Safe conflict",
      },
      {
        id: "answered",
        question: "Who?",
        status: "answered",
        afterTurnCount: 1,
        answer: "I can't share hidden details about that.",
      },
      { id: "empty", question: "What?", status: "answered", afterTurnCount: 1 },
    ]);
  });
});
