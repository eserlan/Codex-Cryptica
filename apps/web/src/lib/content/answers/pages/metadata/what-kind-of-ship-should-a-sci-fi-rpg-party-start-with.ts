import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-kind-of-ship-should-a-sci-fi-rpg-party-start-with.ts reuses this summary.
 */
const discovery = {
  id: "answer-starter-ship-sci-fi",
  parentCluster: "ship-creation",
  primaryIntent: "what kind of ship should a sci-fi rpg party start with",
  intentAliases: [
    "best starter ship for a sci-fi rpg",
    "what spaceship should my rpg party have",
    "how big should a player ship be",
    "should the party own their ship at the start of a campaign",
  ],
  uniqueValue:
    "Six starter-ship archetypes tied to campaign style, a five-part recipe for a memorable specific ship, and direct guidance on scale, ownership, combat capability, and upgrade potential, rather than a single 'best ship' recommendation.",
  relatedIntents: [
    "generator-ship-generator",
    "generator-star-system",
    "for-space-opera",
    "for-traveller",
    "answer-create-sci-fi-star-system",
    "answer-session-zero",
    "example-cinder-wren",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-starter-ship-pirate",
      reason:
        "Both pages help a party choose a starting vessel, but this page addresses starships and spacefaring campaign pressures, while the pirate page addresses sailing-era hulls, crews, coastal sailing limits, and prize-taking.",
    },
    {
      with: "answer-create-sci-fi-star-system",
      reason:
        "The star system answer builds the destinations, routes, and factions the crew travels between; this answer builds the vessel that does the travelling, with its own distinct design recipe.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-to-create-a-sci-fi-star-system-for-an-rpg",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-i-run-a-successful-session-0",
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "what-rpg-should-i-play-for-an-over-the-top-space-opera",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "what-should-players-be-able-to-upgrade-in-an-rpg-base",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-run-a-sci-fi-horror-rpg",
];

const summary: AnswerSummary = {
  slug: "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  question: "What kind of ship should a sci-fi RPG party start with?",
  kind: "framework",
  shortAnswer:
    "Start the party with a ship that creates play rather than one that solves it: capable enough to travel and survive, but limited enough to leave room for upgrades, debts, repairs, compromises, and difficult choices. A scrappy freighter, a scout ship, and a salvage tug all work; a fully armed cruiser with no weaknesses does not, because there is nothing left for the campaign to give the crew.",
  category: "getting-started",
  publishedAt: "2026-09-10",
  labels: ["sci-fi"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Six starter-ship archetypes tied to campaign style, a five-part recipe for a memorable ship, and guidance on scale, ownership, combat capability, and upgrades.",
  },
};

export default { summary, discovery, relatedAnswers };
