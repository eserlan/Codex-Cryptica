import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  parentCluster: "encounter-balance",
  intentAliases: [
    "how to make a boss fight memorable",
    "how to design a boss fight in an rpg",
    "how to make a dnd boss fight epic",
    "tabletop rpg final boss fight ideas",
    "how to design a climactic rpg encounter",
    "rpg boss fight design",
    "memorable final boss encounter",
  ],
  uniqueValue:
    "Frames a memorable boss fight as a campaign payoff encounter rather than merely a harder combat encounter. Covers active villain objectives, multiple simultaneous problems, phase changes that transform play, rewarding player preparation from earlier sessions and visible world consequences. Explicitly protects clever player plans and warns against secretly rewriting the encounter mid-fight.",
  acknowledgedOverlap: [
    {
      with: "answer-encounter-balance",
      reason:
        "Combat balance covers the maths and mechanics of a fair fight; boss fights cover making encounters narratively payoff campaign investment. Both apply to the same encounter but answer different questions.",
    },
    {
      with: "answer-how-do-you-make-a-single-enemy-boss-fight-interesting",
      reason:
        "This page covers making a boss fight a campaign payoff; the single-enemy answer covers round-by-round tactical engagement against one enemy, including off-turn activity, positioning, telegraphs and phases. The same fight can use both, but they answer different questions.",
    },
  ],
  relatedIntents: [
    "answer-encounter-balance",
    "answer-random-encounter",
    "generator-encounter",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "what-rpg-should-i-use-for-tactical-combat",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
  "how-do-you-make-a-single-enemy-boss-fight-interesting",
  "how-do-i-save-my-party-from-an-overpowered-encounter",
];

const summary: AnswerSummary = {
  slug: "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  question: "How do you make a boss fight memorable in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "A memorable boss fight is a payoff encounter, not merely a harder combat encounter. Connect the fight to earlier campaign material, give the villain an objective beyond surviving, create multiple simultaneous problems for the party, let phase changes alter play rather than just refill the boss's HP, reward preparation and earlier player choices, and show visible consequences when the fight ends.",
  category: "adventure-design",
  publishedAt: "2026-09-13",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Make boss fights payoff encounters, not just harder combat. Connect to earlier material, give villains active goals, create multiple problems, reward preparation.",
  },
};

export default { summary, discovery, relatedAnswers };
