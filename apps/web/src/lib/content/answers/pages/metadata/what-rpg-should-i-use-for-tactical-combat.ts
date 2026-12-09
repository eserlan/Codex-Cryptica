import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-should-i-use-for-tactical-combat.ts reuses this summary.
 */
const discovery = {
  id: "answer-tactical-combat-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection"],
  primaryIntent: "choose a tabletop rpg system for tactical combat",
  intentAliases: [
    "best tactical tabletop rpg",
    "rpg with deep tactical combat",
    "tabletop rpg like dnd with better tactical combat",
    "best rpg for grid combat",
    "tactical fantasy rpg system",
  ],
  uniqueValue:
    "Separates build depth, positioning and party teamwork so a group picks a system for the kind of tactics it enjoys instead of a ranked popularity list.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-dungeon-crawl-system-selection",
    "answer-system-selection",
    "answer-encounter-balance",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-dungeon-crawl-system-selection",
      reason:
        "That page chooses systems by dungeon procedures and lethality; this one chooses by tactical depth and may name some of the same games for different reasons.",
    },
    {
      with: "answer-encounter-balance",
      reason:
        "That page teaches GMs to balance fights inside a chosen system; this one helps groups choose a system for tactical play.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "what-rpg-feels-like-dnd-but-is-simpler",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "what-rpg-should-i-play-for-investigative-horror",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "which-tabletop-rpgs-have-squad-and-mass-battle-rules",
  "what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression",
];

const summary: AnswerSummary = {
  slug: "what-rpg-should-i-use-for-tactical-combat",
  question: "What RPG should I use for tactical combat?",
  kind: "comparison",
  shortAnswer:
    "Tactical can mean deep character builds, positioning on a grid, party teamwork, or fast decisions with little rules weight, and different games serve each. For fantasy teamwork and build depth, Pathfinder Second Edition is the usual first pick. For mech combat where the map and your loadout decide everything, Lancer. For arena-style fantasy fights with roles and cooldown-style abilities, ICON. If you like D&D fights but want them faster, Dragonbane keeps meaningful choices with far less bookkeeping.",
  category: "getting-started",
  publishedAt: "2026-09-19",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Pick a tactical RPG by the tactics you enjoy: deep builds, grid positioning, party teamwork or fast choices, with Pathfinder 2e, Lancer, ICON and more.",
  },
};

export default { summary, discovery, relatedAnswers };
