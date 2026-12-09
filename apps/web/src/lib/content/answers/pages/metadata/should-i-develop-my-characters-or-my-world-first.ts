import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../should-i-develop-my-characters-or-my-world-first.ts reuses this summary.
 */
const discovery = {
  id: "answer-characters-or-world-first",
  parentCluster: "worldbuilding",
  primaryIntent: "should i develop my characters or my world first",
  intentAliases: [
    "should I start with characters or worldbuilding",
    "worldbuilding characters or setting first",
    "how to organise worldbuilding ideas",
    "how to start writing down my worldbuilding",
    "character first or world first worldbuilding",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A genre and medium agnostic workflow for creators who already hold ideas in their head: capture fragments first, then develop characters and setting iteratively through cause and effect in both directions, starting from one connected cluster.",
  acknowledgedOverlap: [
    {
      with: "answer-worldbuilding-from-scratch",
      reason:
        "Starting from scratch builds a playable local sandbox for a game table from a premise, whereas this answer covers the earlier choice between character first and world first development and how to record ideas already imagined.",
    },
    {
      with: "answer-worldbuilding-for-fiction-writers",
      reason:
        "The fiction writers answer builds the minimum setting for an opening scene for novelists, whereas this answer applies across fiction, roleplaying games and other projects and centres on iterative character and world development.",
    },
    {
      with: "answer-worldbuilding-ideas-inspiration",
      reason:
        "The ideas answer helps creators find and test a first spark, whereas this answer assumes ideas already exist and covers how to write them down, connect them and develop them without overwhelm.",
    },
  ],
  relatedIntents: [
    "answer-worldbuilding-from-scratch",
    "answer-worldbuilding-for-fiction-writers",
    "answer-worldbuilding-ideas-inspiration",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
  "where-do-worldbuilding-ideas-come-from",
];

const summary: AnswerSummary = {
  slug: "should-i-develop-my-characters-or-my-world-first",
  question: "Should I develop my characters or my world first?",
  kind: "framework",
  shortAnswer:
    "Start with whichever is clearest in your mind: a character, a place, a conflict or a premise. Write down what you already know about it, then develop characters and world together, letting each side raise questions for the other. Ask how a place shapes what a person wants and can do, then ask what that person reveals about the place. You do not need a finished map, history or cast before you begin, and gaps can stay open while you work.",
  category: "worldbuilding",
  publishedAt: "2026-10-31",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Start with whichever idea is clearest, capture what you know, then build characters and world together. Includes a worked example and a ten minute starter exercise.",
  },
};

export default { summary, discovery, relatedAnswers };
