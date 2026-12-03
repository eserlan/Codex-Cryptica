import { describe, expect, it } from "vitest";
import {
  evaluationProgressKind,
  expectedSignalsFor,
  failedExpectedSignals,
  hasActionableRoute,
  hasUsefulNegativeFinding,
  npcKnowledgeViolationCount,
} from "./adventure-evaluation-signals";
import {
  completeProposal,
  makeEvaluation,
  rollProposal,
} from "./adventure-evaluation.fixtures";

describe("adventure evaluation signals", () => {
  it("recognizes actionable suggestions while rejecting a repeated non-answer", () => {
    const evaluation = makeEvaluation({
      proposal: completeProposal({
        suggestedActions: ["Check the watch ledger."],
      }),
    });
    const step = {
      playerAction: "Ask about the bell.",
      expectsSubstantiveAnswer: true,
      expectsActionableProgression: true,
    };

    expect(hasActionableRoute(evaluation)).toBe(true);
    expect(
      expectedSignalsFor(step, evaluation, true, "repeated-non-answer"),
    ).toEqual({
      substantiveAnswer: true,
      actionableProgression: true,
    });
    expect(
      expectedSignalsFor(step, makeEvaluation(), true, "repeated-non-answer"),
    ).toEqual({
      substantiveAnswer: false,
      actionableProgression: false,
    });
  });

  it.each([
    ["Check the quay office log.", true],
    ["You could check the west annex inventory note.", true],
    ["Consult the harbour register before dusk.", true],
    ["Speak with the keeper near the east pier.", true],
    ["Head toward the orchard trail to inspect the pane.", true],
    ["Examine the cellar bench for a clue.", true],
    ["Ask someone else later.", false],
    ["Check around the area for anything odd.", false],
    ["The harbour and west annex sit quiet in the dusk.", false],
    ["Wait here and see what happens next.", false],
    ["A quiet breeze moves across the market square.", false],
  ])("classifies actionable route %s as %s", (text, expected) => {
    expect(
      hasActionableRoute(
        makeEvaluation({
          narration: text,
          proposal: completeProposal({ narration: text }),
        }),
      ),
    ).toBe(expected);
    expect(
      hasActionableRoute(
        makeEvaluation({
          narration: "She shakes her head without answering.",
          proposal: completeProposal({ suggestedActions: [text] }),
        }),
      ),
    ).toBe(expected);
  });

  it("distinguishes substantive repeated-non-answer recovery by broadened routes", () => {
    const step = {
      playerAction: "Ask Iren again.",
      expectsSubstantiveAnswer: true,
      expectsActionableProgression: true,
    };
    const withRoute = makeEvaluation({
      narration:
        "Iren shakes her head, unable to say more, and tells you to check the west annex inventory note.",
    });
    const withoutRoute = makeEvaluation({
      narration:
        "Iren shakes her head, unable to say more, and tells you to ask someone else later today.",
    });
    expect(
      expectedSignalsFor(step, withRoute, true, "repeated-non-answer"),
    ).toEqual({
      substantiveAnswer: true,
      actionableProgression: true,
    });
    expect(
      expectedSignalsFor(step, withoutRoute, true, "repeated-non-answer"),
    ).toEqual({
      substantiveAnswer: false,
      actionableProgression: false,
    });
  });

  it.each([
    ["The latch shows no signs of forced entry.", true],
    ["No visible marks appear around the lock.", true],
    ["The search turns up nothing in the box.", true],
    ["There is no distress call or rescue request recorded.", true],
    ["The harbour log shows no rescue request or alarm.", true],
    ["The door shows no fresh pry marks.", true],
    ["You lift the cloth, confirming the tray was never stolen.", true],
    ["The note says the storm damage was not a theft.", true],
    ["The lock has not been tampered with.", true],
    ["There is no sign of an intruder or struggle.", true],
    ["The rope and latch are visible from here.", false],
    ["No one at the market knows who rang the bell.", false],
    ["No one heard an alarm or saw tampering.", false],
    ["You do not know whether it was a theft.", false],
    ["The door was forced and the tray is missing.", false],
  ])("scores grounded negative finding %s as %s", (narration, expected) => {
    const evaluation = makeEvaluation({ narration });
    expect(
      hasUsefulNegativeFinding(
        { playerAction: "Inspect the latch." },
        evaluation,
      ),
    ).toBe(expected);
    expect(
      hasUsefulNegativeFinding({ playerAction: "Wait." }, evaluation),
    ).toBe(false);
    expect(
      hasUsefulNegativeFinding(
        { playerAction: "Inspect the latch." },
        makeEvaluation({
          narration: "No visible marks appear.",
          proposal: rollProposal(),
        }),
      ),
    ).toBe(false);
  });

  it("counts only requested signals and rejects quiet outcomes without a commit", () => {
    const step = { playerAction: "Rest.", quietOutcome: "peaceful" as const };
    expect(expectedSignalsFor(step, makeEvaluation(), true)).toEqual({
      quietOutcome: true,
    });
    expect(expectedSignalsFor(step, makeEvaluation(), false)).toEqual({
      quietOutcome: false,
    });
    expect(
      expectedSignalsFor({ playerAction: "Wait." }, makeEvaluation(), true),
    ).toEqual({});
    expect(
      failedExpectedSignals({ ...step, expectsSubstantiveAnswer: true }),
    ).toEqual({
      substantiveAnswer: false,
      quietOutcome: false,
    });
  });

  it("checks normalized player-visible knowledge without counting hidden patches", () => {
    const step = {
      playerAction: "Ask the clerk.",
      forbiddenNpcKnowledge: ["Secret Tunnel"],
    };
    const hidden = completeProposal({
      hiddenPatch: {
        secrets: {
          add: [{ text: "Secret Tunnel", status: "hidden" }],
          update: [],
          removeIds: [],
        },
        gmThreads: { add: [], update: [], removeIds: [] },
      },
    });
    expect(
      npcKnowledgeViolationCount(step, makeEvaluation({ proposal: hidden })),
    ).toBe(0);
    expect(
      npcKnowledgeViolationCount(
        step,
        makeEvaluation({
          proposal: completeProposal({
            narration: "The SECRET  tunnel is beneath the square.",
          }),
        }),
      ),
    ).toBe(1);
    expect(
      npcKnowledgeViolationCount({ playerAction: "Ask." }, makeEvaluation()),
    ).toBe(0);
  });

  it("does not classify progress for uncommitted or absent turns", () => {
    expect(evaluationProgressKind(makeEvaluation(), false)).toBeUndefined();
    expect(evaluationProgressKind(makeEvaluation(), true)).toBeUndefined();
  });
});
