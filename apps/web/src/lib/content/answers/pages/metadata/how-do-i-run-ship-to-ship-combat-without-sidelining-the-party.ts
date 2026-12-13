import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-ship-to-ship-combat-without-sidelining-the-party.ts reuses this summary.
 */
const discovery = {
  id: "answer-ship-to-ship-combat-without-sidelining-party",
  parentCluster: "pirates-high-seas",
  clusters: ["pirates-high-seas", "pirate"],
  primaryIntent: "how to run ship to ship combat without sidelining the party",
  intentAliases: [
    "how to run naval combat so every player has something to do",
    "naval combat roles for players ttrpg",
    "ship combat stations without locking characters into jobs",
    "abstract vs tactical naval combat tabletop",
    "how to run ship combat for non martial characters",
    "naval encounter simultaneous objectives ttrpg",
    "ship combat environmental complications reef squall fire",
    "how to transition from ship combat to boarding chase or escape",
  ],
  uniqueValue:
    "A fiction-first naval encounter framework with concurrent shipboard problems, environmental complications, specialist contributions, crew capacity, and a clean handover to boarding, chase, escape, or surrender.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-starter-ship-pirate",
    "answer-travel-interesting",
    "answer-islands-ports-pirate-campaign",
    "answer-rival-captains-navies-pirate-factions-matter",
    "answer-large-battle-pcs-in-army",
    "answer-run-chase-in-tabletop-rpg",
    "answer-settlement-contents",
    "answer-sandbox-campaign-prep",
    "generator-ship-generator",
    "generator-settlement",
    "generator-faction",
    "generator-encounter",
    "hub-pirate",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-large-battle-pcs-in-army",
      reason:
        "That page nests character-scale objectives inside an army battle tracked with a few visible states. This page nests character-scale problems inside a ship tracked the same way, with helm, guns, damage control, lookout, and morale as the shared platform rather than a battlefield front.",
    },
    {
      with: "answer-travel-interesting",
      reason:
        "That page makes sea and land journeys interesting through branching routes and travel roles. This page applies simultaneous shipboard functions and environmental pressures at combat tempo, with range, wind, and coastline changing the objective each round rather than each day.",
    },
    {
      with: "answer-rival-captains-navies-pirate-factions-matter",
      reason:
        "That page builds the rival captains and faction clocks that produce a naval encounter. This page runs the encounter itself, using faction goals to set what each ship wants and when it will break off.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "what-ttrpg-should-i-play-for-a-pirate-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  question:
    "How do I run ship-to-ship combat without sidelining half the party?",
  kind: "framework",
  shortAnswer:
    "Treat the ship as a shared battlefield with several simultaneous problems, so specialist actions change what the rest of the party can do next. Present shipboard functions such as helm, guns, damage control, lookout, boarding, command, and setting-specific support; let character expertise shape who leads, assists, or finds another approach. The ordinary crew handles routine work while the PCs make exceptional decisions, direct crises, and choose priorities. Use the game’s normal rules, visible consequences, environmental complications, and a clear handover to boarding, chase, escape, or surrender.",
  category: "running-the-game",
  publishedAt: "2026-10-03",
  labels: ["pirate"],
  discovery: discovery,
  seo: {
    description:
      "Run naval combat through shared problems, specialist contributions, crew capacity, and changing weather, then hand over to boarding, chase, escape, or surrender.",
  },
};

export default { summary, discovery, relatedAnswers };
