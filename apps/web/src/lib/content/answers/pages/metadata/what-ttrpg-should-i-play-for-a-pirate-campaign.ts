import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-ttrpg-should-i-play-for-a-pirate-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-pirate-ttrpg-selection",
  parentCluster: "pirates-high-seas",
  clusters: ["pirates-high-seas", "pirate"],
  primaryIntent: "what ttrpg should i play for a pirate campaign",
  intentAliases: [
    "best ttrpg for pirates",
    "best pirate tabletop rpg",
    "what pirate rpg should i play",
    "pirate ttrpg recommendations",
    "swashbuckling ttrpg for piracy",
    "pirate rpg for island hopping and exploration",
    "gritty age of sail ttrpg",
    "naval combat ttrpg for pirates",
    "rules light pirate rpg",
    "fantasy piracy vs historical piracy rpg",
    "pirate campaign setting books and third party material",
    "what system for a one piece style pirate campaign",
  ],
  uniqueValue:
    "Matches pirate campaign style to system by voyage loop, not by popularity, covering swashbuckling, sandbox exploration, gritty age-of-sail, naval combat, rules weight, fantasy against history, and ready-made campaign support.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-starter-ship-pirate",
    "answer-islands-ports-pirate-campaign",
    "answer-rival-captains-navies-pirate-factions-matter",
    "answer-sea-travel-interesting",
    "answer-ship-to-ship-combat-without-sidelining-party",
    "answer-pirate-campaign-exploration-not-naval-battles",
    "answer-dungeon-crawl-system-selection",
    "hub-pirate",
    "generator-ship-generator",
    "for-pirates-high-seas",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-dungeon-crawl-system-selection",
      reason:
        "Sibling system chooser for dungeon crawls. This page owns pirate and high-seas system choice and links across rather than repeating that pattern.",
    },
    {
      with: "answer-starter-ship-pirate",
      reason:
        "That answer helps pick a starter vessel and crew within a chosen system. This page helps pick the system itself, then points readers to the ship answer for the next decision.",
    },
    {
      with: "answer-pirate-campaign-exploration-not-naval-battles",
      reason:
        "That page structures a pirate campaign as a voyage, discovery, and consequence loop. This page helps choose the engine that best supports that loop or a different one.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
];

const summary: AnswerSummary = {
  slug: "what-ttrpg-should-i-play-for-a-pirate-campaign",
  question: "What TTRPG should I play for a pirate or high-seas campaign?",
  kind: "comparison",
  shortAnswer:
    "Pick by the voyage you want, not by cover art. For cinematic duels and panache, try 7th Sea Second Edition; for an open sandbox of island-hopping and buried chart leads, try 50 Fathoms for Savage Worlds; for spare, fast, and mean play you can teach in an evening, try Pirate Borg; for grounded age-of-sail handling of wind, supply, and hull damage, try a historical set such as Pirates of the Spanish Main or Privateers and Gentlemen with a Savage Worlds or similar light-sim core; and for a ready-made campaign with months of linked ports and treasure arcs, run Ghosts of Saltmarsh or Skull & Shackles on the 5E or Pathfinder chassis your group already knows.",
  category: "getting-started",
  publishedAt: "2026-10-06",
  labels: ["pirate"],
  discovery: discovery,
  seo: {
    description:
      "Pick a pirate system by campaign style: swashbuckling, sandbox island-hopping, gritty age-of-sail, naval combat, or rules-light play, with fantasy versus history and campaign support.",
  },
};

export default { summary, discovery, relatedAnswers };
