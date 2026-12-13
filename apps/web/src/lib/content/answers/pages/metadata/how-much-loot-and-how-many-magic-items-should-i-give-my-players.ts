import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-much-loot-and-how-many-magic-items-should-i-give-my-players.ts reuses this summary.
 */
const discovery = {
  id: "answer-loot-and-magic-item-rewards",
  parentCluster: "rewards-and-treasure",
  clusters: ["rewards-and-treasure", "running-the-game"],
  primaryIntent:
    "how much loot and how many magic items should i give my players",
  intentAliases: [
    "how much treasure should i give my players",
    "how many magic items per level dnd",
    "dnd loot per session how much",
    "treasure hoard vs individual treasure",
    "how often should players find magic items",
    "does every enemy need loot rpg",
  ],
  uniqueValue:
    "Separates routine possessions, individual treasure, hoards and major adventure rewards, then paces magic items at campaign level with a D&D 5e level-band table, a level 10 party illustration, a rarity-versus-impact check and a worked example of a thorough search that finds no treasure.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-stop-players-investigating-every-detail",
    "answer-settlement-market-buy-sell",
    "answer-upgrade-weapon-without-replacing",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "generator-magic-item",
    "generator-item",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-stop-players-investigating-every-detail",
      reason:
        "That answer covers how description makes background detail look like a hook and how to scale an investigation. This answer covers what the investigation should find: reward categories, treasure pacing and magic item frequency.",
    },
    {
      with: "answer-settlement-market-buy-sell",
      reason:
        "That answer rules what a party can buy, commission or sell once it has treasure. This answer rules the earlier step of how much treasure and how many magic items enter play in the first place.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "That answer sets how prevalent magic is in a setting as a whole. This answer sets the narrower reward pace for one adventuring party inside such a setting.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "stop-players-investigating-every-detail",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
];

const summary: AnswerSummary = {
  slug: "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
  question: "How much loot and how many magic items should I give my players?",
  kind: "how-to",
  shortAnswer:
    "Give treasure where it makes sense in the fiction and pace magic items at campaign level rather than per fight. A thorough search can honestly find nothing: say so plainly and let the party move on. Reward curiosity, not compulsive searching.",
  category: "running-the-game",
  publishedAt: "2026-11-10",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Give treasure where it makes sense, pace magic items to your campaign, and reward exploration without turning every corpse into a prize.",
  },
};

export default { summary, discovery, relatedAnswers };
