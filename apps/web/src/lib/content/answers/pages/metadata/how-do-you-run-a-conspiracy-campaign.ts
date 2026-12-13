import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-conspiracy-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-conspiracy-campaign",
  parentCluster: "conspiracy-campaigns",
  primaryIntent: "how do you run a conspiracy campaign",
  intentAliases: ["running a mystery campaign", "conspiracy campaign prep"],
  uniqueValue:
    "Write the truth first, then design the leak: three prep documents, the three-clue redundancy rule, and one fact reached three ways.",
  relatedIntents: ["for-conspiracy"],
  acknowledgedOverlap: [
    {
      with: "for-conspiracy",
      reason:
        "The answer teaches how to run the campaign; the /for page shows how Codex holds the evidence map. Technique versus tooling, and each is useful without the other.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-organise-npc-relationships",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "what-rpg-should-i-play-for-investigative-horror",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-conspiracy-campaign",
  question: "How do you run a conspiracy campaign?",
  kind: "how-to",
  shortAnswer:
    "Decide the truth in full before the first session, then design how it leaks. A conspiracy campaign works when you know exactly who did what and why, and the play consists of the party assembling that picture from partial, contradictory and deliberately planted evidence. If the truth is still undecided, the trail cannot be consistent, and players notice inconsistency in a mystery faster than in any other genre.",
  category: "adventure-design",
  publishedAt: "2026-08-30",
  labels: ["modern"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Decide the truth in full, then design how it leaks. The three documents to write first, why every conclusion needs three routes, and how to keep the trail consistent.",
  },
};

export default { summary, discovery, relatedAnswers };
