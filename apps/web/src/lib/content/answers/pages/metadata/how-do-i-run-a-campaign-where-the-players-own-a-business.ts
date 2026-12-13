import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-campaign-where-the-players-own-a-business.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-player-owned-business",
  parentCluster: "base-building",
  clusters: ["base-building", "session-prep"],
  primaryIntent: "how to run a campaign where the players own a business",
  intentAliases: [
    "how to run a player owned tavern in dnd",
    "how to run a player owned shop in an rpg",
    "player business mechanics for tabletop rpg",
    "running a player guildhall or mercenary company",
    "tavern management rules for rpg campaign",
    "player owned inn business rpg hooks",
  ],
  uniqueValue:
    "A system-neutral framework for player-owned businesses: six lightweight traits, a five-step business turn, investment options, ten adventure-generating complications and a multi-turn tavern example.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-make-player-base-matter",
    "answer-base-upgrade-ideas",
    "answer-believable-fantasy-economy",
    "answer-economic-pressures-adventure-hooks",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-make-player-base-matter",
      reason:
        "That page covers making any base or stronghold matter through purpose, capabilities and a homecoming loop; this one focuses specifically on running a commercial business with traits, turns and profit-related complications.",
    },
    {
      with: "answer-base-upgrade-ideas",
      reason:
        "That page provides a general upgrade framework for any base; this one applies the same thinking to commercial investments, supply relationships and reputation in a business context.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "what-should-players-be-able-to-upgrade-in-an-rpg-base",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-turn-economic-pressures-into-rpg-adventure-hooks",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-generate-useful-rpg-rumours",
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  "how-do-i-encourage-party-bonding-during-downtime",
  "how-would-a-realistic-adventurers-guild-work",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-campaign-where-the-players-own-a-business",
  question: "How do I run a campaign where the players own a business?",
  kind: "framework",
  shortAnswer:
    "Let the business generate adventures, not replace adventuring. Track five or six abstract traits such as profit, reputation, staff, supplies, security and debt rather than coin-by-coin bookkeeping, resolve business activity in turns between adventures, let players invest in visible improvements, and turn every complication and success into relationships and hooks the party must handle in normal play.",
  category: "session-prep",
  publishedAt: "2026-09-30",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run a player-owned tavern, shop or guildhall without the spreadsheets: traits, a five-step business turn, investments and hooks that keep the business generating adventures.",
  },
};

export default { summary, discovery, relatedAnswers };
