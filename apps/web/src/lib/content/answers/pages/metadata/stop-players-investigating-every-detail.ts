import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../stop-players-investigating-every-detail.ts reuses this summary.
 */
const discovery = {
  id: "answer-stop-players-investigating-every-detail",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "session-prep"],
  primaryIntent: "how to stop players investigating every detail",
  intentAliases: [
    "players investigate everything rpg",
    "how much detail should a gm describe",
    "rpg session pacing exploration",
    "how to describe locations without railroading",
    "players investigate every npc",
    "players talk to every npc session too long",
    "how to signal what matters in an rpg description",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Teaches GMs to distinguish atmosphere, optional interactions, and clear leads through presentation, then scale any investigation from a one-line answer to a full scene without refusing player curiosity or turning every detail into a plot hook.",
  acknowledgedOverlap: [
    {
      with: "answer-quest-hooks-without-railroading",
      reason:
        "The quest hooks answer covers how to build hooks players can decline; this answer covers how everyday description makes background detail look like a hook in the first place, and how to handle the investigation that follows.",
    },
    {
      with: "answer-pace-rpg-one-shot",
      reason:
        "The one-shot answer budgets table time across a whole session; this answer works at scene level, on description, signposting, and shortening routine interactions in any session shape.",
    },
    {
      with: "answer-players-going-off-script",
      reason:
        "The off-script answer covers major departures from prepared material; this answer covers small, repeated diversions into background detail and how to answer them proportionately.",
    },
  ],
  relatedIntents: [
    "answer-quest-hooks-without-railroading",
    "answer-run-mystery-without-railroading",
    "answer-players-going-off-script",
    "answer-sandbox-campaign-prep",
    "answer-pace-rpg-one-shot",
    "answer-npcs-per-town",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-i-pace-an-rpg-one-shot",
  "how-many-npcs-does-an-rpg-town-need",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
];

const summary: AnswerSummary = {
  slug: "stop-players-investigating-every-detail",
  question: "How do I stop players from investigating every detail?",
  kind: "framework",
  shortAnswer:
    "Keep the detail and change what your description asks players to do with it. Give atmosphere briefly and move on, make optional interactions easy to take or leave, and mark real leads with an anomaly, a stake, or someone who needs help. When players investigate background detail anyway, answer at the scale it earns: a sentence, a short summary, or a full scene if their interest and the consequences justify it.",
  category: "running-the-game",
  publishedAt: "2026-10-27",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Describe places so atmosphere, invitations, and clear hooks read differently. Scale brief answers, summaries, and full scenes without shutting down curiosity.",
  },
};

export default { summary, discovery, relatedAnswers };
