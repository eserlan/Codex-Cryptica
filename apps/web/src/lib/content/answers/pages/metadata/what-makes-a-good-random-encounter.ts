import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-makes-a-good-random-encounter.ts reuses this summary.
 */
const discovery = {
  id: "answer-random-encounter",
  parentCluster: "encounter-design",
  primaryIntent: "what makes a good random encounter",
  intentAliases: [
    "how to write random encounter tables",
    "random encounter design",
  ],
  uniqueValue:
    "Four criteria for an encounter entry, a before-and-after rewrite of the same monster, and guidance on when not to roll at all.",
  relatedIntents: ["generator-encounter"],
  acknowledgedOverlap: [
    {
      with: "answer-encounter-frequency-travel",
      reason:
        "Encounter design concerns what makes a single random encounter worth playing; the encounter frequency answer concerns how often encounters of any quality should occur during travel and how much table time each should receive.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "what-makes-a-good-random-encounter",
  question: "What makes a good random encounter?",
  kind: "framework",
  shortAnswer:
    'A good random encounter presents a situation the party can respond to in more than one way, and it tells them something about where they are. A wandering monster with no context and no options is a dice-rolling interruption; the same creature, given a reason for being there and something it currently wants, becomes a scene. The test is whether "fight it" is one option among several rather than the only one.',
  category: "adventure-design",
  publishedAt: "2026-08-30",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A good encounter is a situation in progress with a reason to be there and a way out that is not combat. Four criteria, a before-and-after example, and when not to roll.",
  },
};

export default { summary, discovery };
