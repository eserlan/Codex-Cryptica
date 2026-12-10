import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-should-i-play-for-an-over-the-top-space-opera.ts reuses this summary.
 */
const discovery = {
  id: "answer-space-opera-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection", "space-opera"],
  primaryIntent:
    "choose a tabletop rpg system for an over-the-top space opera campaign in the style of borderlands or guardians of the galaxy",
  intentAliases: [
    "what rpg feels like borderlands",
    "what rpg feels like guardians of the galaxy",
    "what tabletop rpg is good for colourful space opera",
    "what rpg is good for a chaotic crew of space adventurers",
    "what rpg should i use for pulpy cinematic sci-fi",
    "what rpg should i play for an over-the-top space opera",
  ],
  uniqueValue:
    "Matches four mechanically distinct systems to the table experience each produces, so a group picks by how it wants to play rather than by franchise resemblance.",
  userJob: "evaluate",
  relatedIntents: ["answer-system-selection", "for-space-opera"],
  acknowledgedOverlap: [
    {
      with: "answer-system-selection",
      reason:
        "That page helps groups leaving D&D choose across all genres; this page matches one specific vibe to systems and links back rather than repeating the framework.",
    },
    {
      with: "answer-solo-rpg-system-selection",
      reason:
        "That page evaluates systems and emulators for solitary play; this page evaluates systems for over-the-top space opera multiplayer group campaigns.",
    },
    {
      with: "answer-simpler-dnd-alternative",
      reason:
        "That page evaluates rules-light fantasy systems that feel like D&D; this page matches over-the-top space opera multiplayer campaigns.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-system-should-we-try-instead-of-dnd",
  "how-to-create-a-sci-fi-star-system-for-an-rpg",
  "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  "what-rpg-system-is-good-for-solo-play",
];

const summary: AnswerSummary = {
  slug: "what-rpg-should-i-play-for-an-over-the-top-space-opera",
  question: "What RPG should I play for an over-the-top space opera?",
  kind: "comparison",
  shortAnswer:
    "There is no single best system for over-the-top space opera: the right pick depends on the table experience your group wants. For cinematic crew drama with jobs, flashbacks and a shared ship, Scum and Villainy fits best; for colourful tactical science-fantasy with deep character builds and proper starship combat, Starfinder Second Edition; for fast pulpy action your group can bend to any setting, Savage Worlds with its Science Fiction Companion; and for rules-light gonzo science-fantasy with almost no prep, Solar Blades and Cosmic Spells. Systems named here belong to their publishers; naming one is not an endorsement of Codex Cryptica by that publisher, or the reverse.",
  category: "getting-started",
  publishedAt: "2026-09-16",
  labels: ["sci-fi"],
  discovery: discovery,
  seo: {
    description:
      "Match the system to your table: cinematic crew jobs, tactical science-fantasy, pulpy toolkit play or rules-light gonzo adventure, with four verified picks.",
  },
};

export default { summary, discovery, relatedAnswers };
