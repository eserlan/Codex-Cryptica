import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../should-i-share-worldbuilding-notes-with-my-players.ts reuses this summary.
 */
const discovery = {
  id: "answer-share-worldbuilding-notes",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding", "campaign-notes"],
  primaryIntent: "should i share worldbuilding notes and lore with my players",
  intentAliases: [
    "should i give my d&d players worldbuilding notes",
    "should gms share lore with players",
    "player-facing campaign wiki",
    "player-facing setting primer",
    "how much lore should i give players before a campaign",
    "show don't tell worldbuilding notes rpg",
    "should you give notes to your players rpg",
  ],
  uniqueValue:
    "A three-layer test for deciding what to publish (common knowledge, character-known specifics, GM-only truths), a worked harvest festival example with an attributed rumour, and an explicit no-required-reading rule that separates player memory from character knowledge.",
  relatedIntents: [
    "answer-lore-memory-expectations",
    "answer-campaign-memory-hub",
    "answer-player-engagement",
    "answer-session-zero",
    "answer-campaign-notes",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-lore-memory-expectations",
      reason:
        "That answer covers how much lore players can fairly be expected to recall between sessions. This answer covers the earlier decision: what to publish before and between sessions, what to hold back for discovery, and how to keep play working for players who never read it.",
    },
    {
      with: "answer-campaign-memory-hub",
      reason:
        "The campaign memory hub covers techniques for helping players retain what happened in play. This answer covers making setting lore available up front as a primer or wiki, with a spoiler boundary between public, discoverable, and GM-only information.",
    },
    {
      with: "answer-immersive-handouts-online-rpg",
      reason:
        "That answer covers how to present and deliver a prop during a remote session, including private reveals and a lasting party record. This answer covers which setting information belongs in a player-facing reference and what should remain GM-only.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-much-campaign-lore-should-players-be-expected-to-remember",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
];

const summary: AnswerSummary = {
  slug: "should-i-share-worldbuilding-notes-with-my-players",
  question: "Should I share worldbuilding notes and lore with my players?",
  kind: "framework",
  shortAnswer:
    "Yes, selectively: share what the characters plausibly know, including attributed rumours and useful details about places and people, in a short primer they can skim. Keep unrevealed truths private, and treat the notes as an invitation to play rather than required reading. Anything the party needs to make a decision should also come up at the table, so play works for someone who never opened the document.",
  category: "worldbuilding",
  publishedAt: "2026-10-16",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Share what characters know, including attributed rumours and setting details; keep undiscovered truths private. A three-layer guide, festival example, and no required reading.",
  },
};

export default { summary, discovery, relatedAnswers };
