import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-start-worldbuilding-for-a-novel-or-short-story.ts reuses this summary.
 */
const discovery = {
  id: "answer-worldbuilding-for-fiction-writers",
  parentCluster: "worldbuilding",
  primaryIntent: "how to start worldbuilding for a novel or short story",
  intentAliases: [
    "how to start worldbuilding for a story",
    "worldbuilding for writers",
    "how much worldbuilding before writing",
    "starting fantasy world for short stories",
    "worldbuilding for fiction writers",
    "how to worldbuild for a novel",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A story-first framework for fiction writers that builds only the location, people and rules needed for the next scene, with a lightweight continuity method for series.",
  acknowledgedOverlap: [
    {
      with: "answer-worldbuilding-from-scratch",
      reason:
        "The existing answer provides a GM-focused local sandbox for tabletop play, whereas this answer provides a fiction-writer method that starts from premise and viewpoint and expands through drafting.",
    },
    {
      with: "answer-worldbuilding-ideas-inspiration",
      reason:
        "This answer builds the setting needed for a story from an existing premise and viewpoint, whereas the ideas answer helps writers find and test a spark before choosing a story to develop.",
    },
    {
      with: "answer-characters-or-world-first",
      reason:
        "This answer builds the minimum setting for a novel or short story, whereas the characters-or-world answer offers a cross-medium workflow for developing characters and setting together from ideas already in hand.",
    },
  ],
  relatedIntents: [
    "answer-worldbuilding-from-scratch",
    "answer-create-magic-system",
    "answer-fictional-religion",
    "answer-living-fantasy-city",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-you-create-a-magic-system",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-create-a-fantasy-faction",
  "where-do-worldbuilding-ideas-come-from",
  "should-i-develop-my-characters-or-my-world-first",
];

const summary: AnswerSummary = {
  slug: "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
  question: "How do I start worldbuilding for a novel or short story?",
  kind: "framework",
  shortAnswer:
    "Start with the story, not an encyclopaedia. Write a one or two sentence premise, name your viewpoint character and their immediate obstacle, then choose three setting truths that put pressure on them. Prepare only the place and people the opening needs, then draft and add lore as later scenes call for it.",
  category: "worldbuilding",
  publishedAt: "2026-10-09",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "A story-first framework for writers: build only the location, people and rules your opening scene needs, then expand as you draft. With worked example and starter exercise.",
  },
};

export default { summary, discovery, relatedAnswers };
