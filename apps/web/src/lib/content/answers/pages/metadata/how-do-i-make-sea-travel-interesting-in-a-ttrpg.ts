import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-sea-travel-interesting-in-a-ttrpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-sea-travel-interesting",
  parentCluster: "pirates-high-seas",
  clusters: ["pirates-high-seas", "pirate"],
  primaryIntent: "how to make sea travel interesting in a ttrpg",
  intentAliases: [
    "how to make sea voyages interesting ttrpg",
    "how to run sailing travel without random encounter slog",
    "sea travel weather navigation supplies repairs crew pressure",
    "sea travel rumours sightings wrecks landmarks route choices",
    "sea travel speed vs safety vs secrecy vs profit",
    "sea voyage recurring consequences previous voyages",
    "how to avoid repetitive sea encounter tables",
    "when to montage sea travel vs play in detail",
  ],
  uniqueValue:
    "A flexible voyage framework that uses only the pressures that matter, offers meaningful course or sailing-strategy choices, and carries discoveries and consequences between passages.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-islands-ports-pirate-campaign",
    "answer-rival-captains-navies-pirate-factions-matter",
    "answer-starter-ship-pirate",
    "answer-ship-to-ship-combat-without-sidelining-party",
    "answer-travel-interesting",
    "answer-random-encounter",
    "answer-point-crawl",
    "answer-settlement-contents",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-run-factions-sandbox",
    "answer-run-chase-in-tabletop-rpg",
    "generator-ship-generator",
    "generator-settlement",
    "generator-faction",
    "generator-rumour",
    "generator-encounter",
    "hub-pirate",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-travel-interesting",
      reason:
        "That answer gives a general overland travel structure with branching routes and camp roles. This page applies that philosophy to sea voyages, with voyage-scope decisions, maritime pressures, four-way route trade-offs, and sightings and wreck mechanics that only apply at sea.",
    },
    {
      with: "answer-islands-ports-pirate-campaign",
      reason:
        "That page builds memorable islands, ports, and nearby coves, reefs, and wrecks as destinations. This page builds the sailing between them, with weather, navigation, supplies, and recurring chart consequences that connect one harbour to the next.",
    },
    {
      with: "answer-ship-to-ship-combat-without-sidelining-party",
      reason:
        "That page runs combat once ships meet, with claimable stations and simultaneous objectives. This page runs the voyage before ships meet, with route choices and sightings that set up whether combat, chase, or parley is even needed.",
    },
    {
      with: "answer-rival-captains-navies-pirate-factions-matter",
      reason:
        "That page keeps rival captains and factions acting between sessions on clocks. This page shows how those faction moves appear at sea as patrol routes, prices, and pulled markers that change the next voyage.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "what-makes-a-good-random-encounter",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "what-is-a-point-crawl",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "what-ttrpg-should-i-play-for-a-pirate-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  question: "How do I make sea travel interesting in a TTRPG?",
  kind: "framework",
  shortAnswer:
    "Make sea travel interesting by deciding which passages can be summarised and where a meaningful choice deserves close attention. Offer different courses or sailing strategies, then bring in only the pressures, sightings, and discoveries that matter to this voyage. Let consequences carry forward whether the crew sails for merchants or a navy, leads an expedition, works a fishing fleet, or raids as pirates.",
  category: "adventure-design",
  publishedAt: "2026-10-04",
  labels: ["pirate"],
  discovery: discovery,
  seo: {
    description:
      "Make TTRPG sea voyages matter without the slog. Use voyage scope, weather and crew pressures, route trade-offs, and sightings that carry consequences.",
  },
};

export default { summary, discovery, relatedAnswers };
