import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-upgrade-a-player-characters-weapon-without-replacing-it.ts reuses this summary.
 */
const discovery = {
  id: "answer-upgrade-weapon-without-replacing",
  parentCluster: "equipment-progression",
  clusters: ["equipment-progression", "session-prep"],
  primaryIntent:
    "how to upgrade a player characters weapon without replacing it",
  intentAliases: [
    "upgrade weapons rpg",
    "improve player weapons without magic items",
    "weapon progression in tabletop rpgs",
    "how to make weapons progress with characters",
    "upgrade an existing weapon instead of replacing it",
    "evolving weapons tabletop rpg",
    "weapon upgrade system agnostic",
  ],
  uniqueValue:
    "A system-agnostic framework for letting a favoured weapon grow through physical refinement, situational properties, earned abilities, swappable modules and narrative reputation, with balance guidance and a clear rule for when to let the weapon retire.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-encounter-balance",
    "answer-create-magic-system",
    "answer-settlement-market-buy-sell",
  ],
  acknowledgedOverlap: [],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-create-a-magic-system",
  "what-can-players-actually-buy-and-sell-in-a-fantasy-settlement",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
];

const summary: AnswerSummary = {
  slug: "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
  question:
    "How do I upgrade a player character's weapon without replacing it?",
  kind: "framework",
  shortAnswer:
    "Let the weapon earn upgrades instead of swapping it: refine its physical qualities, add situational properties rather than flat damage, unlock abilities through training or story milestones, fit modular parts that can be swapped, and let its name and reputation grow with use. Reserve a flat damage increase for rare, story-earned moments and keep most upgrades about interesting choices, so the axe the fighter has carried since session one stays competitive without warping your numbers.",
  category: "session-prep",
  publishedAt: "2026-09-30",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A system-agnostic framework for evolving a favourite weapon through properties, abilities, modular parts and reputation without runaway damage.",
  },
};

export default { summary, discovery, relatedAnswers };
