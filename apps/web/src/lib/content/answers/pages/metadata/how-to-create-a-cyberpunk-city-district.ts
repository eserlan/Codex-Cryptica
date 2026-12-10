import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-to-create-a-cyberpunk-city-district.ts reuses this summary.
 */
const discovery = {
  id: "answer-cyberpunk-city-district",
  parentCluster: "settlement-creation",
  primaryIntent: "how to create a cyberpunk city district",
  intentAliases: [
    "how to make a cyberpunk district",
    "cyberpunk district worldbuilding",
  ],
  uniqueValue:
    "A cyberpunk-specific district framework built around extraction, exclusion, stressed infrastructure, local control, and conflicting street-level jobs.",
  relatedIntents: [
    "answer-settlement-contents",
    "generator-settlement",
    "example-arc-hub",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-settlement-contents",
      reason:
        "The settlement answer gives general low-prep settlement design, while this answer applies that method to cyberpunk power, infrastructure, and social exclusion.",
    },
    {
      with: "example-arc-hub",
      reason:
        "Arc Hub shows a finished cyberpunk district; this page explains the reusable design process that can produce other districts.",
    },
    {
      with: "answer-create-fantasy-town-rumours",
      reason:
        "This answer builds a cyberpunk district through local power and infrastructure, while the fantasy-town rumours answer builds the information sources and consequences that expose a town's existing tensions.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-an-rpg-settlement-contain",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
];

const summary: AnswerSummary = {
  slug: "how-to-create-a-cyberpunk-city-district",
  question: "How do you create a cyberpunk city district?",
  kind: "framework",
  shortAnswer:
    "Create a cyberpunk district by deciding what work it does for the city, who extracts value from that work, and what daily cost residents pay for staying there. Give it one stressed piece of infrastructure, a visible social divide, a local authority with limits, and a problem that forces people into difficult bargains. Then prepare a few places where that pressure can meet the crew.",
  category: "worldbuilding",
  publishedAt: "2026-09-07",
  labels: ["cyberpunk"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Build a cyberpunk district through function, power, exclusion, infrastructure, tension, and street-level hooks. Includes a compact worked example.",
  },
};

export default { summary, discovery, relatedAnswers };
