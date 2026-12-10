import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-should-i-play-for-investigative-horror.ts reuses this summary.
 */
const discovery = {
  id: "answer-investigative-horror-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection"],
  primaryIntent: "choose a tabletop rpg system for investigative horror",
  intentAliases: [
    "best rpg for investigative horror",
    "tabletop rpg for mystery and horror",
    "cosmic horror rpg system",
    "rpg for conspiracy investigation",
    "call of cthulhu alternatives for investigation",
    "horror rpg with good investigation mechanics",
  ],
  uniqueValue:
    "Compares five investigative horror systems by investigator role, clue flow, lethality, and how much of the mystery the GM prepares before play.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-system-selection",
    "answer-tactical-combat-system-selection",
    "answer-run-mystery-without-railroading",
    "answer-conspiracy-campaign",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-tactical-combat-system-selection",
      reason:
        "Sibling vibe-to-system chooser for tactical combat; this page owns investigative-horror system choice and links across rather than repeating the pattern.",
    },
    {
      with: "answer-political-intrigue-system-selection",
      reason:
        "Sibling vibe-to-system chooser for political intrigue; this page owns investigative-horror system choice and links across rather than repeating the pattern.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "That page teaches GMs to run mysteries inside a chosen system; this one helps groups choose a system for investigative horror.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "This page compares systems for investigative horror; the investigator answer gives system-agnostic scene guidance for sharing clues and decisions among player characters.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-should-i-use-for-tactical-combat",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-write-a-good-call-of-cthulhu-one-shot",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery",
  "how-do-i-run-a-sci-fi-horror-rpg",
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
];

const summary: AnswerSummary = {
  slug: "what-rpg-should-i-play-for-investigative-horror",
  question: "What RPG should I play for investigative horror?",
  kind: "comparison",
  shortAnswer:
    "The right investigative horror system depends on the investigation your group wants. For classic cosmic horror with fragile researchers, Call of Cthulhu. For modern conspiracy horror played by competent federal agents, Delta Green. For folklore mysteries in a mythic Scandinavia, Vaesen. For investigations that cannot stall on a missed roll, Trail of Cthulhu. For collaborative mysteries where even the GM discovers the solution in play, Brindlewood Bay.",
  category: "getting-started",
  publishedAt: "2026-09-21",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Compare five investigative horror RPGs by investigator roles, clue flow, danger, and how much of the mystery the GM prepares.",
  },
};

export default { summary, discovery, relatedAnswers };
