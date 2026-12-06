import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-mystery-without-railroading.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-mystery-without-railroading",
  parentCluster: "adventure-mapping",
  primaryIntent: "how to run a mystery without railroading",
  intentAliases: [
    "how to run a mystery in dnd",
    "rpg mystery investigation without railroading",
    "three clue rule tabletop rpg",
    "designing tabletop mysteries",
    "how to make an investigation in an rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A non-linear investigation framework combining the Three-Clue Rule with proactive culprit timelines to ensure mystery sessions never stall.",
  relatedIntents: [
    "answer-conspiracy-campaign",
    "answer-rpg-puzzles",
    "answer-run-investigator-without-sidelining-party",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "This answer covers resilient mystery structure and clue redundancy; the investigator answer focuses on sharing clue discovery and interpretation among PCs while preserving a detective's expertise.",
    },
    {
      with: "answer-stalled-investigation-recovery",
      reason:
        "This answer covers resilient mystery structure and clue redundancy designed before play; the stalled-investigation answer covers the in-play recovery once an investigation has already stalled at the table.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-mystery-without-railroading",
  question: "How do you run a mystery without railroading?",
  kind: "how-to",
  shortAnswer:
    "Apply the Three-Clue Rule: for any conclusion you want the investigators to reach, place at least three separate clues pointing toward it across distinct locations or witnesses, so no single missed roll or wrong turn can stall the whole plot. Don't lock essential clues behind binary failure checks; if a player searches a crime scene, they find the evidence automatically, while the dice decide speed, thoroughness, or stealth instead. And give the culprit an active agenda that keeps moving whenever the investigators hesitate.",
  category: "adventure-design",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Learn how to run tabletop RPG mysteries that never stall. Master the Three-Clue Rule, clue networks, and dynamic culprit timelines.",
  },
};

export default { summary, discovery };
