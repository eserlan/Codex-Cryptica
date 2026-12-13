import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-get-a-stalled-rpg-investigation-moving-again.ts reuses this summary.
 */
const discovery = {
  id: "answer-stalled-investigation-recovery",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping"],
  primaryIntent: "how do i get a stalled rpg investigation moving again",
  intentAliases: [
    "rpg investigation has stalled what to do",
    "players missed the clues rpg mystery",
    "stalled mystery session gm recovery",
    "how to restart a stuck rpg investigation",
    "players stuck on a mystery rpg",
    "mystery investigation momentum gm advice",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "An in-play recovery procedure for a stalled investigation: diagnose whether evidence was missed, misunderstood, forgotten or fairly misread, separate established facts from theories, restore one actionable lead through a witness, record or suspect agenda, and preserve the fixed truth and player agency without an NPC solution dump. Distinct from mystery design before play and from handling a wrong conclusion that is about to become irreversible.",
  relatedIntents: [
    "answer-run-mystery-without-railroading",
    "answer-players-wrong-conclusion-mystery",
    "answer-interviewing-npcs-investigation",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "That answer covers resilient mystery structure, clue redundancy and culprit timelines designed before play; this answer covers the in-play recovery once an investigation has already stalled at the table.",
    },
    {
      with: "answer-players-wrong-conclusion-mystery",
      reason:
        "That answer covers the decision after a party has formed a plausible but wrong conclusion and may act irreversibly on it; this answer covers the wider stall, including missed and forgotten clues and the absence of any visible next action.",
    },
    {
      with: "answer-interviewing-npcs-investigation",
      reason:
        "That answer structures individual witness interviews through memory, interpretation and omission; this answer uses witnesses as one of several honest routes for restoring a lead when the whole investigation has stalled.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
];

const summary: AnswerSummary = {
  slug: "how-do-i-get-a-stalled-rpg-investigation-moving-again",
  question: "How do I get a stalled RPG investigation moving again?",
  kind: "how-to",
  shortAnswer:
    "Pause and separate what the party has established from what it has only guessed, then restore one actionable lead through the fiction. Recap the facts the characters know, ask what the players want to test, and let a witness, a record or a suspect's next move create a fair opening they can choose to pursue. Do not rewrite the truth to match a wrong theory, and do not send in a non-player character to announce the solution.",
  category: "running-the-game",
  publishedAt: "2026-11-15",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Keep RPG mysteries moving when clues are missed: diagnose the stall, reveal fair leads, advance NPC agendas, and preserve player agency.",
  },
};

export default { summary, discovery, relatedAnswers };
