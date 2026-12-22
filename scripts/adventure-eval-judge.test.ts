import { describe, expect, it } from "vitest";
import { judgeMessage, parseJudgeReply } from "./adventure-eval-judge";

describe("parseJudgeReply", () => {
  const good = {
    scores: {
      earnedMidpoint: 4,
      climaxStaging: 3,
      geography: 2,
      consistency: 5,
      gmUsability: 4,
      novelty: 1,
    },
    midpointTriggeredByArrival: true,
    climaxHoldsObjective: false,
    notes: "Routes are all alike.",
  };

  it("reads a complete verdict, fenced or not", () => {
    expect(parseJudgeReply(JSON.stringify(good))).toEqual(good);
    expect(
      parseJudgeReply("```json\n" + JSON.stringify(good) + "\n```"),
    ).toEqual(good);
  });

  it.each([
    "not json",
    JSON.stringify({ ...good, scores: { ...good.scores, novelty: 9 } }),
    JSON.stringify({ ...good, scores: { earnedMidpoint: 3 } }),
    JSON.stringify({ ...good, climaxHoldsObjective: "yes" }),
  ])("rejects a malformed reply: %s", (reply) => {
    expect(parseJudgeReply(reply)).toBeNull();
  });
});

describe("judgeMessage", () => {
  it("tells the judge that Routes and Clock lines are calculated by code (#6188)", () => {
    const msg = judgeMessage("Adventure text", "Lore text");
    expect(msg).toContain(
      "**Routes:** and **Clock:** lines are calculated by code",
    );
  });
});
