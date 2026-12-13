import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-build-a-believable-post-scarcity-civilisation.ts reuses this summary.
 */
const discovery = {
  id: "answer-post-scarcity-civilisation",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how to build a believable post-scarcity civilisation",
  intentAliases: [
    "how to design a post-scarcity society for worldbuilding",
    "post-scarcity civilisation worldbuilding",
    "believable utopia antagonist science fiction",
    "how to write a society without scarcity",
  ],
  uniqueValue:
    "A consequence-first framework for post-scarcity worldbuilding: define the guaranteed floor and what stays finite, show who maintains the provision, rebuild institutions and status around it, account for longevity and galactic scale, and derive antagonism from sincere internal disagreement about intervention rather than a hidden dystopian cost.",
  userJob: "create",
  relatedIntents: [
    "answer-make-alien-species-believable",
    "answer-civilisation-strengths-weaknesses",
    "answer-scarcity-shortages-prices-conflict",
    "answer-believable-fantasy-economy",
    "answer-cultures-without-stereotypes",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-run-political-intrigue",
    "generator-nation",
    "generator-faction",
    "generator-alien-race",
    "for-space-opera",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-scarcity-shortages-prices-conflict",
      reason:
        "The scarcity answer runs shortages through access, group responses and visible pressure inside an economy where goods can run out; this answer designs the opposite condition, where a guaranteed material floor removes that pressure and conflict moves to finite attention, places, consent and competing values.",
    },
    {
      with: "answer-civilisation-strengths-weaknesses",
      reason:
        "The civilisation strengths answer profiles what polities can do through causes, capabilities and dependencies; this answer starts from one specific capability, universal material provision, and follows its effects on institutions, status, longevity, expansion and internal disagreement.",
    },
    {
      with: "answer-believable-fantasy-economy",
      reason:
        "The economy answer builds production, exchange and control for worlds where resources are limited; this answer covers what replaces wages, property and allocation when basic goods are guaranteed, and which limits remain.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-make-an-alien-species-feel-believable",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-does-magic-affect-a-fantasy-economy",
];

const summary: AnswerSummary = {
  slug: "how-do-i-build-a-believable-post-scarcity-civilisation",
  question: "How do I build a believable post-scarcity civilisation?",
  kind: "framework",
  shortAnswer:
    "Take the abundance seriously and follow its consequences. Decide which goods and services nobody can be deprived of, then name what stays finite: time, skilled attention, desirable places, trust, consent and the capacity to coordinate. Show who builds and repairs the systems that provide for everyone, how institutions change when survival no longer depends on wages or land, and where citizens still disagree. A prosperous civilisation becomes credible, and can still oppose the protagonists, when its conflicts come from competing values and policies rather than from a hidden cost that makes the prosperity fake.",
  category: "worldbuilding",
  publishedAt: "2026-10-25",
  labels: ["sci-fi", "fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Design a believable post-scarcity civilisation: define the guaranteed floor, show who maintains it, rebuild institutions and status, and find conflict in competing values.",
  },
};

export default { summary, discovery, relatedAnswers };
