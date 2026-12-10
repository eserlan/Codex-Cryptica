import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-quest-hooks-without-railroading.ts reuses this summary.
 */
const discovery = {
  id: "answer-quest-hooks-without-railroading",
  parentCluster: "quest-design",
  primaryIntent: "how to create quest hooks without railroading",
  intentAliases: [
    "how to make quest hooks without railroading",
    "quest hooks without railroading",
    "how to write open quest hooks",
    "rpg quest hooks without railroading",
  ],
  uniqueValue:
    "A non-railroaded quest design method framing hooks as volatile situations with visible information, tangible stakes, multiple entry points, and living consequences for inaction.",
  relatedIntents: [
    "tools-quest-hook-generator",
    "generator-quest",
    "answer-unresolved-plot-hooks",
    "answer-sandbox-campaign-prep",
    "for-sandbox-campaigns",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "is-my-rpg-campaign-idea-good",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-to-adapt-a-video-game-into-a-tabletop-rpg",
  "stop-players-investigating-every-detail",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-quest-hooks-without-railroading",
  question: "How do you create quest hooks without railroading?",
  kind: "framework",
  shortAnswer:
    "Create quest hooks without railroading by framing every hook as a visible situation with clear information, tangible stakes, and an actionable choice rather than an assignment from an untouchable authority. Offer at least three distinct entry points to any major scenario, ensure players can decline or approach the problem on their own terms, and attach an escalating world consequence to inaction so the situation develops dynamically whether the party intervenes or walks away.",
  category: "adventure-design",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: {
    ...{ clusters: [], userJob: "understand", acknowledgedOverlap: [] },
    ...discovery,
  },
  seo: {
    description:
      "Design compelling RPG quest hooks that protect player agency. Frame leads as living situations with visible stakes, multiple entry points, and real consequences.",
  },
};

export default { summary, discovery, relatedAnswers };
