import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-start-worldbuilding-from-scratch.ts reuses this summary.
 */
const discovery = {
  id: "answer-worldbuilding-from-scratch",
  parentCluster: "worldbuilding",
  primaryIntent: "how to start worldbuilding from scratch",
  intentAliases: [
    "how to start worldbuilding",
    "worldbuilding for beginners",
    "how to build a fictional world",
    "tabletop worldbuilding guide",
    "bottom up worldbuilding method",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A bottom-up worldbuilding framework that prioritises a playable five-mile local sandbox over useless macro-level lore, getting games running in forty-five minutes.",
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "Magic systems addresses arcane rules and costs, whereas starting worldbuilding covers initial local sandboxes and settlements.",
    },
    {
      with: "answer-worldbuilding-for-fiction-writers",
      reason:
        "This answer provides a GM-focused local sandbox for tabletop campaigns, whereas the companion fiction answer provides a story-first method for novel and short story writers.",
    },
    {
      with: "answer-worldbuilding-ideas-inspiration",
      reason:
        "This answer develops a premise into a playable local sandbox for a GM, whereas the ideas answer helps creators find and test a spark before they have a premise to build.",
    },
    {
      with: "answer-characters-or-world-first",
      reason:
        "This answer helps GMs build a playable local sandbox from a premise, whereas the characters-or-world answer covers what to develop first and how to connect existing ideas across projects.",
    },
  ],
  relatedIntents: [
    "answer-create-magic-system",
    "answer-npcs-memorable",
    "answer-prep-weekly-session-quickly",
    "answer-worldbuilding-for-fiction-writers",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-start-worldbuilding-from-scratch",
  question: "How do you start worldbuilding from scratch?",
  kind: "framework",
  shortAnswer:
    "Start small and bottom-up: build one functional settlement, three competing local factions, two adventure locations within a half-day trek, and an immediate crisis. Expand the broader continent and ancient history only once player exploration actually calls for it.",
  category: "worldbuilding",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Learn how to build a living fictional world from scratch using a bottom-up sandbox framework. Avoid worldbuilder paralysis and focus on playable lore.",
  },
};

export default { summary, discovery };
