import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-pirate-campaign-focused-on-exploration.ts reuses this summary.
 */
const discovery = {
  id: "answer-pirate-campaign-exploration-not-naval-battles",
  parentCluster: "pirates-high-seas",
  clusters: ["pirates-high-seas", "pirate"],
  primaryIntent:
    "how to run a pirate campaign focused on exploration not naval battles",
  intentAliases: [
    "how to run pirate campaign exploration not just ship combat",
    "pirate campaign structure island hopping not naval battles",
    "voyage discovery consequence loop pirate campaign",
    "how to make pirate campaign about discovery and treasure hunting",
    "islands as adventure sites pirate campaign",
    "pirate campaign rumours maps treasure leads competing destinations",
    "mixing social exploration mystery survival combat pirate game",
  ],
  uniqueValue:
    "A flexible voyage, discovery, and consequence rhythm that turns leads or player-declared goals into discoveries across an open chart, with causal world changes carried between voyages.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-sea-travel-interesting",
    "answer-islands-ports-pirate-campaign",
    "answer-rival-captains-navies-pirate-factions-matter",
    "answer-ship-to-ship-combat-without-sidelining-party",
    "answer-starter-ship-pirate",
    "answer-travel-interesting",
    "answer-create-fantasy-town-rumours",
    "answer-point-crawl",
    "answer-run-factions-sandbox",
    "answer-settlement-contents",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-run-chase-in-tabletop-rpg",
    "answer-random-encounter",
    "generator-settlement",
    "generator-faction",
    "generator-rumour",
    "generator-ship-generator",
    "generator-encounter",
    "hub-pirate",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-sea-travel-interesting",
      reason:
        "That page provides the per-voyage seamanship framework with scope, pressures, route trade-offs, and sightings. This page provides the campaign pacing that those voyages sit inside, with the charter-wide loop that decides which island the table visits and how discoveries rewrite later voyages.",
    },
    {
      with: "answer-islands-ports-pirate-campaign",
      reason:
        "That page builds memorable islands and ports as destinations with landmarks, law, and trade imbalances. This page decides which of those destinations the table chases at any time, how rumours and maps compete, and how return visits show consequence across the archipelago.",
    },
    {
      with: "answer-rival-captains-navies-pirate-factions-matter",
      reason:
        "That page develops fiction-driven rival and faction moves in detail. This page briefly shows how independent goals and available opportunities can change an exploration campaign's chart, routes, prices, and access.",
    },
    {
      with: "answer-ship-to-ship-combat-without-sidelining-party",
      reason:
        "That page runs combat once ships meet, with claimable stations and simultaneous objectives. This page keeps combat as one of several handles inside a voyage leg alongside parley, pilotage, and mystery, so a voyage can resolve without ships meeting at all.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "what-is-a-point-crawl",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "what-should-an-rpg-settlement-contain",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "what-makes-a-good-random-encounter",
  "what-ttrpg-should-i-play-for-a-pirate-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  question:
    "How do I run a pirate campaign that feels like exploration rather than a series of naval battles?",
  kind: "framework",
  shortAnswer:
    "Structure a pirate campaign around a flexible voyage, discovery, and consequence loop: offer a few competing rumours or maps as a useful starting point, while keeping the chart open to destinations and goals the players choose for themselves. Let discoveries change what the crew knows and what they find on later voyages; use deadlines selectively, and let rivals act when their motives and opportunities give them cause. Treat the sea as terrain and connective tissue, not empty travel between fights.",
  category: "adventure-design",
  publishedAt: "2026-10-05",
  labels: ["pirate"],
  discovery: discovery,
  seo: {
    description:
      "Run a pirate campaign around discovery, player-led voyages, and consequences that shape later journeys.",
  },
};

export default { summary, discovery, relatedAnswers };
