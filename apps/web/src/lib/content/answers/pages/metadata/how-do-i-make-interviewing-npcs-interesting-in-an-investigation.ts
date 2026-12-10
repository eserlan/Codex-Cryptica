import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-interviewing-npcs-interesting-in-an-investigation.ts reuses this summary.
 */
const discovery = {
  id: "answer-interviewing-npcs-investigation",
  parentCluster: "investigative-horror",
  clusters: ["investigative-horror", "adventure-mapping", "session-prep"],
  primaryIntent:
    "how do i make interviewing npcs interesting in an investigation",
  intentAliases: [
    "how to run npc interviews rpg",
    "rpg witness interview",
    "investigation rpg npcs",
    "how to roleplay interrogations rpg",
    "mystery rpg conversations",
    "make npc questioning interesting",
    "detective rpg gm advice",
    "rpg npc interrogation techniques",
    "how to run witness questioning in an rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A witness-centred framework that separates remembered observations, interpretations, and omissions, gives essential information a reliable route without magic wording, and uses active scene goals, targeted questions, and social stakes to change quality and consequence rather than gate progress.",
  relatedIntents: [
    "answer-npc-tell-us-everything",
    "answer-run-mystery-without-railroading",
    "answer-run-investigator-without-sidelining-party",
    "answer-run-scene-multiple-npcs",
    "answer-conspiracy-campaign",
    "answer-specialist-character-spotlight",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-npc-tell-us-everything",
      reason:
        "This answer covers overall witness texture, social stakes, and separating facts from interpretations; the companion answer resolves the specific table dilemma of players asking an NPC to tell them everything they know.",
    },
    {
      with: "answer-players-discussing-plans-front-npcs",
      reason:
        "That answer sets the table convention for whether player conferences are audible to an NPC; this answer structures witness knowledge and how targeted questions draw it out.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "The mystery answer covers resilient scenario structure and clue redundancy across an investigation; this answer covers the distinct skill of running individual witness interviews through personal perspective, social stakes, and follow-up questions.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "Both address investigations, but the investigator answer distributes clue discovery and interpretation among PCs while preserving a specialist's competence; this answer structures what a single NPC knows, withholds, or misreads and how the conversation reacts to the party.",
    },
    {
      with: "answer-run-scene-multiple-npcs",
      reason:
        "The multi-NPC answer structures crowded council scenes through brief friction beats and sub-scenes; this answer structures one-to-one or small-group interviews through remembered observations, interpretations, omissions, and targeted follow-ups.",
    },
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives a framework for any specialist PC to contribute without isolating the party; this answer gives a framework for shaping interview NPC behaviour and testimony regardless of which PC is present.",
    },
    {
      with: "answer-stalled-investigation-recovery",
      reason:
        "This answer structures individual witness interviews through memory, interpretation and omission; the stalled-investigation answer uses witnesses as one of several honest routes for restoring a lead when the whole investigation has stalled.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-i-improvise-npcs-in-dnd",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  "how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery",
  "how-do-i-handle-players-discussing-plans-in-front-of-npcs",
  "how-do-i-get-a-stalled-rpg-investigation-moving-again",
];

const summary: AnswerSummary = {
  slug: "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  question: "How do I make interviewing NPCs interesting in an investigation?",
  kind: "framework",
  shortAnswer:
    "Make the NPC a person with their own view of events and a reason to shape the conversation, not a clue dispenser. Follow the game's clue procedure, but ensure essential information has a reliable route that does not depend on one exact phrase or fragile check. Let specific questions change what the NPC remembers, reveals, or revises. Separate fallible recollections from interpretations and omissions: confidence is not accuracy, and hearsay is not eyewitness testimony.",
  category: "running-the-game",
  publishedAt: "2026-10-03",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Make NPC interviews active and fallible. Separate memory, interpretation and omission, and let questions change context and consequences without relying on magic wording.",
  },
};

export default { summary, discovery, relatedAnswers };
