import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../where-do-worldbuilding-ideas-come-from.ts reuses this summary.
 */
const discovery = {
  id: "answer-worldbuilding-ideas-inspiration",
  parentCluster: "worldbuilding",
  primaryIntent:
    "where do worldbuilding ideas come from and how to find inspiration",
  intentAliases: [
    "how to come up with worldbuilding ideas",
    "where do writers get worldbuilding inspiration",
    "how to find inspiration for a fictional world",
    "worldbuilding idea generation",
    "how do people think of worldbuilding ideas",
  ],
  userJob: "create",
  uniqueValue:
    "A discovery-stage method for beginners that separates generating a worldbuilding idea from developing it: borrow a spark, change one rule, follow consequences, and test the result with one affected person, shown through a single worked example.",
  acknowledgedOverlap: [
    {
      with: "answer-worldbuilding-from-scratch",
      reason:
        "Starting from scratch assumes a creator already has a premise and builds a playable local area, whereas this answer covers the earlier stage of where ideas come from and how to develop a spark into a premise.",
    },
    {
      with: "answer-worldbuilding-for-fiction-writers",
      reason:
        "The fiction writers answer assumes a story premise exists and builds the minimum setting for an opening scene, whereas this answer explains how to find and test the idea before that stage, for writers and other creators alike.",
    },
    {
      with: "answer-characters-or-world-first",
      reason:
        "This answer helps creators find and test a spark before choosing a premise, whereas the characters-or-world answer assumes ideas already exist and explains how to record and develop them together.",
    },
  ],
  relatedIntents: [
    "answer-worldbuilding-from-scratch",
    "answer-worldbuilding-for-fiction-writers",
    "answer-cultures-without-stereotypes",
    "answer-geographically-realistic-town-village",
    "answer-fantasy-faction",
    "answer-living-fantasy-city",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-i-design-a-geographically-realistic-town-or-village",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "should-i-develop-my-characters-or-my-world-first",
];

const summary: AnswerSummary = {
  slug: "where-do-worldbuilding-ideas-come-from",
  question:
    "Where do worldbuilding ideas come from, and how do I find inspiration?",
  kind: "framework",
  shortAnswer:
    "Worldbuilding ideas usually come from noticing something ordinary and changing it: a job, a landscape, a custom, a historical event or a scene from a story, followed by the question of what would happen if one part worked differently. People think of all this in the first place by borrowing a spark from observation, history, geography, science, mythology or media, combining it with something unrelated, then following the consequences for settlements, trade, politics, belief and one affected person until the result stops resembling its source.",
  category: "worldbuilding",
  publishedAt: "2026-10-21",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Worldbuilding ideas come from noticed details, changed rules and followed consequences. Four techniques, a worked river delta example and a beginner exercise.",
  },
};

export default { summary, discovery, relatedAnswers };
