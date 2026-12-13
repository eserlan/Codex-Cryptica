import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-makes-a-good-heist-target-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-heist-target-design",
  parentCluster: "adventure-mapping",
  clusters: ["heist", "adventure-mapping"],
  primaryIntent: "what makes a good heist target in a tabletop rpg",
  intentAliases: [
    "choosing a heist prize",
    "how to pick a heist objective",
    "heist macguffin selection",
    "what should the heist prize be",
  ],
  userJob: "understand",
  uniqueValue:
    "A concrete checklist for choosing a heist prize that generates its own complications, rather than a generic macguffin, distinct from the four-phase execution framework the companion answer covers.",
  relatedIntents: ["answer-run-heist-in-tabletop-rpg"],
  acknowledgedOverlap: [
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "Both answer heist-design questions in the same cluster, but this page is about choosing what the prize and target are before the session, while the companion page is the four-phase structure for running the session once the target is already set.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "what-makes-a-good-heist-target-in-a-tabletop-rpg",
  question: "What makes a good heist target in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Pick a prize with a practical weight, size, or upkeep cost that makes it awkward to steal and move, give it a specific owner with a plausible reason to want it back, and let its nature suggest the security and complications around it. A vague prize such as 'gold' or 'a magic sword' produces a generic vault; a prize such as a two-hundred-pound crystallised memory core that hums audibly within thirty feet of its ward produces its own security, its own getaway problem, and its own complications for free.",
  category: "adventure-design",
  publishedAt: "2026-09-09",
  labels: ["heist"],
  discovery: discovery,
  seo: {
    description:
      "How to design a heist prize that generates its own security, complications, and getaway problems, instead of a generic magic item or pile of coin.",
  },
};

export default { summary, discovery, relatedAnswers };
