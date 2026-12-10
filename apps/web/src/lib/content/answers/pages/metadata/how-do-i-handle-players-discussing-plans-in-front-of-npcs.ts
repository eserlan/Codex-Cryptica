import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-handle-players-discussing-plans-in-front-of-npcs.ts reuses this summary.
 */
const discovery = {
  id: "answer-players-discussing-plans-front-npcs",
  parentCluster: "running-the-game",
  clusters: ["running-the-game"],
  primaryIntent: "how do i handle players discussing plans in front of npcs",
  intentAliases: [
    "dnd players talk in front of npc",
    "in character vs out of character table talk",
    "pc sidebars",
    "can npcs hear players planning",
    "players discuss plans in front of npc rpg",
    "table talk during npc conversation",
    "ooc discussion during roleplay scene",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A system-neutral convention that separates player talk from character speech by default, ties NPC awareness strictly to observable cues, and gives GMs a clarifying question, proportionate NPC reactions, and an agreed pause signal instead of punishments for table discussion.",
  relatedIntents: [
    "answer-make-roleplay-more-engaging",
    "answer-interviewing-npcs-investigation",
    "answer-npc-tell-us-everything",
    "answer-roleplay-npcs-without-acting",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-make-roleplay-more-engaging",
      reason:
        "That answer designs social scenes around meaningful choices, NPC wants, and boundaries; this answer governs the narrower table convention for whether player discussion counts as character speech and what an NPC may perceive during it.",
    },
    {
      with: "answer-interviewing-npcs-investigation",
      reason:
        "That answer structures what a witness knows and how targeted questions draw it out; this answer settles whether the party's own conferences are audible in the fiction before any questioning continues.",
    },
    {
      with: "answer-roleplay-npcs-without-acting",
      reason:
        "That answer covers how a GM portrays and switches between NPCs without acting technique; this answer covers how much of the players' table discussion an NPC in the scene may fairly react to.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
];

const summary: AnswerSummary = {
  slug: "how-do-i-handle-players-discussing-plans-in-front-of-npcs",
  question: "How do I handle players discussing plans in front of NPCs?",
  kind: "framework",
  shortAnswer:
    "Let players discuss options without assuming their characters speak aloud. Set clear boundaries for NPC awareness and reactions.",
  category: "running-the-game",
  publishedAt: "2026-11-13",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Separate player talk from character speech. Let NPCs react only to what they can see or hear, clarify before ruling, and agree a pause convention.",
  },
};

export default { summary, discovery, relatedAnswers };
