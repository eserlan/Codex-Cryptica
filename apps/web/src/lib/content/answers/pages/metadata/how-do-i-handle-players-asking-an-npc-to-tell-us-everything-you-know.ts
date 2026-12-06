import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know.ts reuses this summary.
 */
const discovery = {
  id: "answer-npc-tell-us-everything",
  parentCluster: "session-prep",
  clusters: ["session-prep"],
  primaryIntent:
    "how do i handle players asking an npc to tell us everything you know",
  intentAliases: [
    "rpg players ask npc everything they know",
    "how to handle broad npc questions rpg",
    "players ask witness everything in rpg",
    "npc interview tell us everything",
    "avoiding conversational pixel hunting in rpgs",
    "how to run npc questioning in mystery rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A practical method for resolving broad witness questioning by returning an in-character summary, offering core clues freely, and using targeted follow-up questions to uncover memory and context without gating progress.",
  relatedIntents: [
    "answer-interviewing-npcs-investigation",
    "answer-run-mystery-without-railroading",
    "answer-run-investigator-without-sidelining-party",
    "answer-run-scene-multiple-npcs",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-interviewing-npcs-investigation",
      reason:
        "The companion interview answer covers overall witness texture, social stakes, and separating facts from interpretations; this answer resolves the specific table dilemma of players asking an NPC to tell them everything they know.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "The mystery answer covers overall scenario structure and clue distribution across locations; this answer focuses on conversational mechanics at the table when questioning an individual witness.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  question:
    'How do I handle players asking an NPC to "tell us everything you know"?',
  kind: "framework",
  shortAnswer:
    "Treat 'tell us everything you know' as a request for the witness's best relevant summary, not an exhaustive transcript of memory. Resolve the scope first—everything about the burglary, the victim, or last night—then give the account, including what the witness recalls, believes, and remains unsure about. Follow the game's clue procedure, but keep investigation moving through a reliable route that does not depend on one exact phrase or fragile check. Targeted questions can clarify prepared or fictionally supported details, uncertainty, and sources without creating new evidence through repetition.",
  category: "running-the-game",
  publishedAt: "2026-10-03",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Handle broad NPC questions in RPG investigations without clue dumps or pixel-hunting. Give summaries freely and use follow-ups for depth.",
  },
};

export default { summary, discovery };
