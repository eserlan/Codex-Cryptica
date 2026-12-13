import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-character-roles-in-an-investigative-horror-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-character-roles-investigative-horror",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "investigative-horror"],
  primaryIntent: "how to run character roles in an investigative horror rpg",
  intentAliases: [
    "investigative horror rpg roles",
    "horror investigator archetypes",
    "how to gm investigators in horror",
    "how to run occult experts in rpgs",
    "call of cthulhu investigator roles gm tips",
    "how to run authority figures in horror rpgs",
    "investigative horror character archetypes gm advice",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A genre-entry framework for seven investigative horror archetypes that shows what each role changes about clue flow, authority, danger, and spotlight, with a shared-investigation technique and links to investigator, journalist, and specialist spotlight deep dives.",
  relatedIntents: [
    "answer-investigative-horror-system-selection",
    "answer-run-mystery-without-railroading",
    "answer-conspiracy-campaign",
    "answer-run-investigator-without-sidelining-party",
    "answer-journalist-media-character-rpg",
    "answer-specialist-character-spotlight",
    "answer-run-character-roles-political-intrigue",
    "answer-cyberpunk-party-roles",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-investigative-horror-system-selection",
      reason:
        "That page compares systems for investigative horror; this page gives system-agnostic guidance for running the character roles inside a chosen system.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "That page teaches resilient mystery structure and clue redundancy; this page focuses on how different player-character roles contribute to and distort that structure.",
    },
    {
      with: "answer-conspiracy-campaign",
      reason:
        "That page structures a campaign's underlying truth and evidence map; this page explains how investigator, journalist, scholar, doctor, authority, witness, and fixer roles interact with that trail.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "The investigator answer is the detailed deep dive for one role; this page situates that role among six others and links to it for specialist detail.",
    },
    {
      with: "answer-journalist-media-character-rpg",
      reason:
        "The journalist answer is the detailed deep dive for reporting and publication; this page summarises that role's contribution within the wider investigative horror roster.",
    },
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives reusable scene structures for any expert; this page applies those structures to seven investigative horror archetypes and adds genre-specific pressures.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles page covers overlapping archetypes such as journalist and fixer in a faction campaign; this page covers the same roles as they function inside investigative horror, with distinct clue, danger, and authority pressures.",
    },
    {
      with: "answer-cyberpunk-party-roles",
      reason:
        "The cyberpunk roles page situates specialists inside a shared physical job; this page situates specialist roles inside a shared investigation with clue-flow and horror-specific constraints.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-hackers-or-netrunners-without-splitting-the-party",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery",
  "does-an-rpg-party-need-balanced-roles",
  "how-do-i-run-a-sci-fi-horror-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  question:
    "How do I run the different character roles that show up in an investigative horror RPG?",
  kind: "framework",
  shortAnswer:
    "Run investigative horror roles through what each one changes about the case. Let the investigator deepen a clue, the journalist decide who else learns it, the occultist explain what it costs to know, the doctor make it a medical decision, the authority open a door that comes with scrutiny, the witness carry personal risk, and the fixer trade access for a favour. Keep expertise as better, faster, or safer information rather than exclusive permission to learn, and bring every discovery back to a shared decision.",
  category: "running-the-game",
  publishedAt: "2026-09-28",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "System-agnostic GM guidance for investigative horror roles: investigator, journalist, occultist, doctor, authority, witness, and fixer, with clue flow and spotlight techniques.",
  },
};

export default { summary, discovery, relatedAnswers };
