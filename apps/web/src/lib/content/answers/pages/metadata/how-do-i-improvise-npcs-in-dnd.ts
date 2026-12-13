import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-improvise-npcs-in-dnd.ts reuses this summary.
 */
const discovery = {
  id: "answer-improvise-npcs-in-dnd",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "session-prep"],
  primaryIntent: "how do i improvise npcs in dnd",
  intentAliases: [
    "improvise npcs dnd",
    "how to improvise npcs dungeons and dragons",
    "dnd npc improvisation technique",
    "how to roleplay unexpected npcs dnd",
    "dnd social checks not mind control",
    "dnd npc without stat block",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A six-part seconds-fast NPC sketch (role, want, attitude, one detail, useful knowledge, boundary) with D&D-specific guidance on stat blocks, Charisma checks, and promoting improvisations into campaign canon.",
  relatedIntents: [
    "answer-npc-tell-us-everything",
    "answer-interviewing-npcs-investigation",
    "answer-specialist-character-spotlight",
    "generator-npc",
    "generator-dnd-npc",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-roleplay-npcs-without-acting",
      reason:
        "This answer focuses on inventing an unexpected NPC from scratch with a six-part sketch; that answer focuses on portraying and switching between already-planned NPCs without acting talent using minimal non-accent cues.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "which-dice-do-i-roll-in-dnd-and-when",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
  "how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies",
];

const summary: AnswerSummary = {
  slug: "how-do-i-improvise-npcs-in-dnd",
  question: "How do I improvise NPCs in D&D?",
  kind: "framework",
  shortAnswer:
    "Use a tiny six-part sketch you can produce in seconds: role, want, attitude, one memorable detail, useful knowledge, and a boundary or secret they will not give away cheaply. Most improvised NPCs need motives and information more than a stat block, and Charisma checks should influence how far cooperation goes rather than function as mind control. Connect the NPC to an existing faction or location so the improvisation feels intentional, and only expand them into campaign canon if the party returns.",
  category: "running-the-game",
  publishedAt: "2026-10-07",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A six-part NPC you can build in seconds for D&D, plus how to handle Charisma checks, skip stat blocks, and turn improvisations into campaign canon.",
  },
};

export default { summary, discovery, relatedAnswers };
