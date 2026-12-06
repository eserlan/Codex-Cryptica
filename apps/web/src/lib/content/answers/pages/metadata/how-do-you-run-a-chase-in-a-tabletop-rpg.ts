import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-chase-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-chase-in-tabletop-rpg",
  parentCluster: "session-prep",
  clusters: ["session-prep"],
  primaryIntent:
    "run an exciting tabletop rpg chase with legible distance complications and a clear ending",
  intentAliases: [
    "how to run a chase in dnd",
    "dnd chase rules",
    "chase encounters",
    "chase complications",
    "urban chase 5e",
    "vehicle chase",
    "how to make a chase exciting",
    "how do you run a chase in a tabletop rpg",
  ],
  uniqueValue:
    "A system-neutral chase frame built on visible progress, choice-forcing complications and clean endings, with the two published procedures worth borrowing named.",
  userJob: "understand",
  relatedIntents: ["answer-run-heist-in-tabletop-rpg"],
  acknowledgedOverlap: [
    {
      with: "answer-session-engagement",
      reason:
        "That page covers overall session engagement for the whole table; this page covers chase-scene procedure specifically. Shared vocabulary is incidental.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-chase-in-a-tabletop-rpg",
  question: "How do you run a chase in a tabletop RPG?",
  kind: "how-to",
  shortAnswer:
    "Run a chase as a race to a conclusion, not as combat movement with dice: track relative progress in zones rather than feet, keep the gap visible to everyone, spend complications that force choices instead of identical checks, give every character a job, and end the chase the moment the outcome stops being in doubt. The frame below works with any system, and the system references name the two published procedures most worth borrowing from.",
  category: "adventure-design",
  publishedAt: "2026-09-16",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run chases as races, not combat: visible progress zones, choice-forcing complications, jobs for every character, and clean endings, with examples.",
  },
};

export default { summary, discovery };
