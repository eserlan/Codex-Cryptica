import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-works-for-political-intrigue-and-faction-play.ts reuses this summary.
 */
const discovery = {
  id: "answer-political-intrigue-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection", "faction-creation"],
  primaryIntent:
    "choose a tabletop rpg system for political intrigue and faction play",
  intentAliases: [
    "best rpg for political intrigue",
    "tabletop rpg for faction play",
    "rpg with political mechanics",
    "rpg for court intrigue",
    "rpg with faction system",
    "tabletop rpg for social politics",
  ],
  uniqueValue:
    "Compares five intrigue systems by the kind of politics they produce, from criminal turf to courts, belief-driven drama, organisation strategy and vampire society, instead of a ranked best list.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-system-selection",
    "answer-tactical-combat-system-selection",
    "answer-investigative-horror-system-selection",
    "answer-fantasy-faction",
    "answer-run-factions-sandbox",
    "answer-track-faction-turns-between-sessions",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-tactical-combat-system-selection",
      reason:
        "Sibling vibe-to-system chooser for tactical combat; this page owns political-intrigue system choice and links across rather than repeating the pattern.",
    },
    {
      with: "answer-investigative-horror-system-selection",
      reason:
        "Sibling vibe-to-system chooser for investigative horror; this page owns political-intrigue system choice and links across rather than repeating the pattern.",
    },
    {
      with: "answer-track-faction-turns-between-sessions",
      reason:
        "That page teaches GMs to resolve faction turns inside a chosen campaign; this one helps groups choose a system whose rules support faction play.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "This page compares systems for political play; the roles guide provides system-agnostic advice for running different PCs inside a political campaign.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-system-should-we-try-instead-of-dnd",
  "how-do-i-run-political-intrigue-and-faction-play",
  "what-rpg-should-i-play-for-investigative-horror",
  "what-rpg-should-i-use-for-tactical-combat",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "how-do-i-build-a-believable-constitutional-crisis-or-coup",
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
];

const summary: AnswerSummary = {
  slug: "what-rpg-works-for-political-intrigue-and-faction-play",
  question: "What RPG works for political intrigue and faction play?",
  kind: "comparison",
  shortAnswer:
    "The right system for political intrigue depends on which politics your group wants. For criminal crews seizing turf, Blades in the Dark. For courtly alliances and social manoeuvring, Court of Blades. For character-belief-driven drama resolved through social conflict, Burning Wheel. For organisation-level strategy where players direct factions as well as characters, Reign. For supernatural social politics built on status and debt, Vampire: The Masquerade.",
  category: "getting-started",
  publishedAt: "2026-09-21",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Compare five RPGs for political play by faction rules, social conflict and scale, from criminal crews and courts to belief-driven drama and vampire society.",
  },
};

export default { summary, discovery, relatedAnswers };
