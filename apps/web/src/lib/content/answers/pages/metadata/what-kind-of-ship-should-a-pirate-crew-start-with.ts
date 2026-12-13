import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-kind-of-ship-should-a-pirate-crew-start-with.ts reuses this summary.
 */
const discovery = {
  id: "answer-starter-ship-pirate",
  parentCluster: "ship-creation",
  clusters: ["pirate"],
  primaryIntent: "what kind of ship should a pirate crew start with",
  intentAliases: [
    "best starter ship for a pirate rpg",
    "what type of ship is best for pirates",
    "should a pirate campaign start with a sloop or brig",
    "how big should a pirate crew ship be",
    "how many npc crew should a pirate rpg have",
    "should players start a pirate campaign with their own ship",
    "how do you make a pirate ship feel like a character",
  ],
  uniqueValue:
    "Six sailing-era pirate starter-ship archetypes tied to campaign play, plus a five-detail recipe that turns a vessel's speed, draft, crew, damage, ownership, and upgrades into recurring table decisions.",
  relatedIntents: [
    "answer-starter-ship-sci-fi",
    "generator-ship-generator",
    "generator-faction",
    "generator-settlement",
    "hub-pirate",
    "example-letters-of-marque-expired",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-starter-ship-sci-fi",
      reason:
        "Both pages help a party choose a starting vessel, but this page addresses sailing-era pirate hulls, crews, coastal sailing limits, and prize-taking, while the sci-fi page addresses starships and spacefaring campaign pressures.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  "what-should-players-be-able-to-upgrade-in-an-rpg-base",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "what-ttrpg-should-i-play-for-a-pirate-campaign",
];

const summary: AnswerSummary = {
  slug: "what-kind-of-ship-should-a-pirate-crew-start-with",
  question: "What kind of ship should a pirate crew start with?",
  kind: "framework",
  shortAnswer:
    "Start a pirate crew with a ship that can win a prize but cannot solve every problem: a fast sloop, modest schooner, or compromised brig gives the party a home, a reason to take jobs, and weaknesses that force choices. Give it one clear advantage, one serious flaw, a visible scar, and an owner or debt that can still make demands.",
  category: "getting-started",
  publishedAt: "2026-09-10",
  labels: ["pirate"],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Choose a starter pirate ship by campaign style, then give it weaknesses, crew pressures, a debt, and upgrades that create playable decisions.",
  },
};

export default { summary, discovery, relatedAnswers };
