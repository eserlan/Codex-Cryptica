import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-islands-ports-pirate-campaign",
  parentCluster: "pirates-high-seas",
  clusters: ["pirates-high-seas", "pirate"],
  primaryIntent:
    "how to create interesting islands and ports for a pirate campaign",
  intentAliases: [
    "how to make pirate islands interesting",
    "how to make pirate ports memorable ttrpg",
    "pirate harbour town creation guide",
    "how to design islands coves and harbour towns for piracy",
    "pirate port factions laws customs prices",
    "pirate island landmarks and navigational features",
    "pirate port trade exports imports and shortages",
    "hidden coves wrecks ruins reefs pirate campaign",
  ],
  uniqueValue:
    "A seven-detail harbour method with island-scale geography, ship services, overlapping authority, connected inland and offshore sites, and return-state changes that follow the crew's actions.",
  userJob: "create",
  relatedIntents: [
    "answer-rival-captains-navies-pirate-factions-matter",
    "answer-starter-ship-pirate",
    "answer-travel-interesting",
    "answer-settlement-contents",
    "answer-living-fantasy-city",
    "answer-create-fantasy-town-rumours",
    "answer-trade-routes-shape-cities-kingdoms",
    "answer-settlement-production-imports-exports",
    "answer-believable-fantasy-economy",
    "answer-scarcity-shortages-prices-conflict",
    "answer-point-crawl",
    "answer-run-factions-sandbox",
    "generator-settlement",
    "generator-faction",
    "generator-rumour",
    "generator-ship-generator",
    "hub-pirate",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-settlement-contents",
      reason:
        "That page gives general settlement prep sized to what gets used. This page applies that to pirate coasts, with tide, reef, and channel landmarks, port-centred trade imbalances, and offshore sites such as hidden coves and wrecks that make a harbour feel navigable.",
    },
    {
      with: "answer-living-fantasy-city",
      reason:
        "That answer makes a city feel alive through daily rhythms and visible district changes. This answer makes an island feel worth exploring through sailing geography, port law and custom, and return-visit consequences tied to trade decisions.",
    },
    {
      with: "answer-trade-routes-shape-cities-kingdoms",
      reason:
        "That page follows trade routes across regions and kingdoms. This page uses a single port's exports, imports, shortages, and strait control to set quayside prices and give the crew a reason to choose the next island.",
    },
    {
      with: "answer-rival-captains-navies-pirate-factions-matter",
      reason:
        "That page builds recurring rival captains and faction clocks that act between sessions. This page builds the harbours they contest, with harbour law, customs, and nearby sites that turn those faction moves into tide and price consequences.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "what-ttrpg-should-i-play-for-a-pirate-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  question:
    "How do I create interesting islands and ports for a pirate campaign?",
  kind: "framework",
  shortAnswer:
    "Give each island or port a clear identity, an active pressure locals are already responding to, and a reason outsiders could change the balance. Establish why ships come, where they can land or anchor, what the terrain and season make difficult, and who controls law, access, navigation, services, trade, and local legitimacy. Add a landmark, an economic role or trade need, useful ship services, and nearby or inland sites. Track the pressure, factions, and resources so the crew's actions and time away shape what they find on return.",
  category: "worldbuilding",
  publishedAt: "2026-10-03",
  labels: ["pirate"],
  discovery: discovery,
  seo: {
    description:
      "Make pirate islands and ports distinct with island geography, overlapping powers, ship services, active tensions, connected sites, and return visits shaped by the crew's actions.",
  },
};

export default { summary, discovery, relatedAnswers };
