import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-ttrpgs-let-you-build-and-upgrade-a-base.ts reuses this summary.
 */
const discovery = {
  id: "answer-base-building-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection", "base-building"],
  primaryIntent:
    "choose a tabletop rpg system with base building and upgrade mechanics",
  intentAliases: [
    "what ttrpg has base building",
    "rpg where you can upgrade your base",
    "tabletop rpg with settlement building rules",
    "rpg with stronghold upgrades",
    "ttrpg with a mobile base",
    "games where the party can improve a headquarters",
  ],
  userJob: "evaluate",
  uniqueValue:
    "Compares settlement, crew lair, mobile home, and stronghold systems by how central base progression is, what upgrades change, who directs them, and what drives improvement. It helps groups choose the campaign loop they want rather than presenting a generic list of games that include downtime.",
  relatedIntents: [
    "answer-system-selection",
    "answer-settlement-contents",
    "answer-solo-rpg-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-make-player-base-matter",
      reason:
        "That page teaches the table technique for making any base matter in play; this one helps a group choose a system whose rules support developing a base over time.",
    },
    {
      with: "answer-base-upgrade-ideas",
      reason:
        "That page helps GMs design upgrade options for any system; this one helps groups choose a system whose rules support base development.",
    },
    {
      with: "answer-system-selection",
      reason:
        "The general system chooser groups games by genre and play style; this answer compares the specific base-development procedures and campaign centrality for groups seeking an upgradeable home.",
    },
    {
      with: "answer-settlement-contents",
      reason:
        "The settlement answer helps GMs decide what to put in a settlement; this answer helps groups choose a system whose rules support developing a base over time.",
    },
    {
      with: "answer-solo-rpg-system-selection",
      reason:
        "Both compare RPG systems by campaign needs; this answer evaluates base progression and home development, while the solo answer evaluates rules for playing without a GM or group.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-system-should-we-try-instead-of-dnd",
  "what-should-an-rpg-settlement-contain",
  "what-rpg-system-is-good-for-solo-play",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "what-should-players-be-able-to-upgrade-in-an-rpg-base",
];

const summary: AnswerSummary = {
  slug: "what-ttrpgs-let-you-build-and-upgrade-a-base",
  question: "What TTRPGs let you build and upgrade a base?",
  kind: "comparison",
  shortAnswer:
    "Choose by the kind of base and campaign role you want: Mutant: Year Zero and Stonetop make community development a core loop; Salvage Union and Blades in the Dark offer a recurring subsystem, centred on a mobile home or crew lair; Forbidden Lands makes a stronghold an optional project. Systems named here belong to their respective publishers; mentioning one is not an endorsement of Codex Cryptica by that publisher, or the reverse.",
  category: "getting-started",
  publishedAt: "2026-09-24",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Compare TTRPGs for settlement growth, crew lairs, mobile bases, and strongholds. See how central upgrades are and what each system's rules support.",
  },
};

export default { summary, discovery, relatedAnswers };
