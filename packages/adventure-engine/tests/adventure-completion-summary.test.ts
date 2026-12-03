import { describe, expect, it } from "vitest";
import { completionEventId } from "../src/adventure-completion-identity";
import { buildCompletionCandidate } from "../src/adventure-completion-summary";
import { session } from "./reducer-fixtures";
import { threadOutcome } from "./thread-outcome-fixtures";

describe("adventure completion summaries", () => {
  it("uses up to three visible impacts in evidence order and bounds the displayed text", () => {
    const s = session();
    s.visibleState.knownFacts = [
      {
        id: "known",
        text: "  The compact was sealed.  ",
        source: "provisional",
      },
      { id: "blank", text: " ", source: "provisional" },
      { id: "fourth", text: "A fourth impact.", source: "provisional" },
    ];
    s.provisionalFacts = [
      {
        id: "known",
        kind: "clue",
        name: "Duplicate",
        summary: "Prefer the known fact.",
        visibility: "player-visible",
      },
      {
        id: "blank",
        kind: "clue",
        name: "Fallback",
        summary: "The seal is authentic.",
        visibility: "player-visible",
      },
      {
        id: "private",
        kind: "clue",
        name: "Culprit",
        summary: "The mayor forged the seal.",
        visibility: "gm-only",
      },
      {
        id: "provisional",
        kind: "clue",
        name: "Notice",
        summary: "The order is public.",
        visibility: "player-visible",
      },
    ];
    const outcome = threadOutcome({
      reason: ` ${"e".repeat(410)} `,
      supportingFactIds: [
        "missing",
        "known",
        "blank",
        "private",
        "provisional",
        "fourth",
      ],
      unresolvedConsequences: ["One", "Two", "Three", "Four"],
    });
    const before = structuredClone(s);
    expect(
      buildCompletionCandidate(
        s,
        "emergent",
        "thread-1",
        ` ${"h".repeat(170)} `,
        outcome,
      ),
    ).toEqual({
      eventId: "emergent:thread-1:turn-1",
      source: "emergent",
      targetId: "thread-1",
      result: "achieved",
      heading: "h".repeat(160),
      epilogue: "e".repeat(400),
      worldImpacts: [
        "The compact was sealed.",
        "Fallback: The seal is authentic.",
        "Notice: The order is public.",
      ],
      unresolvedConsequences: ["One", "Two", "Three"],
    });
    expect(s).toEqual(before);
  });

  it.each(["cold", "abandoned"] as const)(
    "does not display %s outcomes",
    (result) => {
      const s = session();
      s.visibleState.knownFacts = [
        { id: "fact-1", text: "The compact is sealed.", source: "provisional" },
      ];
      expect(
        buildCompletionCandidate(
          s,
          "scenario",
          "scenario-1",
          "Compact",
          threadOutcome({ result }),
        ),
      ).toBeNull();
    },
  );

  it("requires a visible impact and excludes acknowledged events", () => {
    const s = session();
    const outcome = threadOutcome({ result: "failed" });
    expect(
      buildCompletionCandidate(s, "scenario", "scenario-1", "Compact", outcome),
    ).toBeNull();
    s.visibleState.knownFacts = [
      {
        id: "fact-1",
        text: "The compact fell through.",
        source: "provisional",
      },
    ];
    expect(
      buildCompletionCandidate(s, "scenario", "scenario-1", "Compact", outcome)
        ?.result,
    ).toBe("failed");
    s.acknowledgedOutcomeIds = [
      completionEventId("scenario", "scenario-1", outcome),
    ];
    expect(
      buildCompletionCandidate(s, "scenario", "scenario-1", "Compact", outcome),
    ).toBeNull();
  });

  it("rejects hidden headings and epilogues while filtering hidden consequences", () => {
    const s = session();
    const secret = "The harbourmaster burned the ledger.";
    s.hiddenState.secrets = [{ id: "secret", text: secret, status: "hidden" }];
    s.visibleState.knownFacts = [
      { id: "fact-1", text: "The compact is sealed.", source: "provisional" },
    ];
    expect(
      buildCompletionCandidate(
        s,
        "emergent",
        "thread-1",
        secret,
        threadOutcome(),
      ),
    ).toBeNull();
    expect(
      buildCompletionCandidate(
        s,
        "emergent",
        "thread-1",
        "Compact",
        threadOutcome({ reason: secret }),
      ),
    ).toBeNull();
    const outcome = threadOutcome({
      unresolvedConsequences: [
        secret,
        "Who paid the courier?",
        "What happens next?",
        "Will it last?",
        "Fourth note",
      ],
    });
    expect(
      buildCompletionCandidate(s, "emergent", "thread-1", "Compact", outcome)
        ?.unresolvedConsequences,
    ).toEqual(["Who paid the courier?", "What happens next?", "Will it last?"]);
    expect(
      buildCompletionCandidate(
        s,
        "emergent",
        "thread-1",
        "Compact",
        threadOutcome(),
      )?.unresolvedConsequences,
    ).toEqual([]);
  });
});
