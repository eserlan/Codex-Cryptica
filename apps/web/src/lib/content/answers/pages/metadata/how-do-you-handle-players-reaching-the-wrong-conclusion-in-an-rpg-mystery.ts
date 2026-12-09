import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery.ts reuses this summary.
 */
const discovery = {
  id: "answer-players-wrong-conclusion-mystery",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping", "investigative-horror"],
  primaryIntent:
    "how to handle players reaching a plausible but wrong conclusion in an rpg mystery",
  intentAliases: [
    "players solve the mystery incorrectly",
    "wrong conclusion in an rpg investigation",
    "should a gm change the mystery solution",
    "players reached the wrong conclusion rpg",
    "what if players accuse the wrong suspect rpg",
    "players wrong theory mystery gm advice",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A diagnostic and response procedure for the specific case where players reason fairly from the evidence to an incorrect conclusion: separate fair ambiguity from clue delivery faults, offer a testable in-fiction check before irreversible action, signal finality without revealing the answer, and carry consequences into new play without rewriting the culprit or restoring what was destroyed. Distinct from general mystery structure and anti-railroading advice.",
  relatedIntents: [
    "answer-run-mystery-without-railroading",
    "answer-run-investigator-without-sidelining-party",
    "answer-interviewing-npcs-investigation",
    "answer-character-roles-investigative-horror",
    "answer-investigative-horror-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "That answer covers resilient mystery structure, clue redundancy, and culprit timelines so investigations do not stall; this answer covers the in-play decision after a party has already formed a reasonable but incorrect theory and may act irreversibly on it.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "That answer shares clue discovery and interpretation across the party; this answer concerns the GM's response when the party's shared interpretation is wrong, including when to repair clue delivery and when to let consequences stand.",
    },
    {
      with: "answer-interviewing-npcs-investigation",
      reason:
        "That answer structures witness interviews and separates memory from interpretation; this answer uses interviews as one possible fair test before an irreversible act and focuses on diagnosing and answering a wrong party conclusion.",
    },
    {
      with: "answer-stalled-investigation-recovery",
      reason:
        "This answer covers the decision after a party has formed a plausible but wrong conclusion and may act irreversibly on it; the stalled-investigation answer covers the wider stall, including missed and forgotten clues and the absence of any visible next action.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-get-a-stalled-rpg-investigation-moving-again",
];

const summary: AnswerSummary = {
  slug: "how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery",
  question:
    "How do you handle players reaching the wrong conclusion in an RPG mystery?",
  kind: "framework",
  shortAnswer:
    "When players reach a reasonable but incorrect conclusion, do not automatically correct them or rewrite the truth. First check whether the clues you actually gave fairly support their reading. Let them test the theory, let the world respond honestly, and make the stakes of acting on it clear enough that the choice is informed. If they still act, consequences can stand, even if the original mystery becomes unsolvable. Change the underlying answer only where your table has agreed to a mystery style in which the players' theory helps establish what is true.",
  category: "running-the-game",
  publishedAt: "2026-10-21",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Players reasoned fairly to the wrong culprit. Diagnose the clue gap, offer a fair test, signal irreversible stakes, and continue without rewriting the truth.",
  },
};

export default { summary, discovery, relatedAnswers };
