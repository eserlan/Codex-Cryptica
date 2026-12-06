import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-prepare-a-dnd-session.ts reuses this summary.
 */
const discovery = {
  id: "answer-prepare-dnd-session",
  parentCluster: "session-prep",
  primaryIntent: "how do i prepare a d&d session",
  intentAliases: [
    "how to prepare a dnd session",
    "how to prep a dnd session",
    "dnd session prep checklist",
    "dnd 5e session preparation guide",
    "how to prep tonight's dnd game",
    "dnd encounter prep without railroading",
    "how to prep a published dnd adventure",
    "dnd dm session prep framework",
  ],
  uniqueValue:
    "An eight-step D&D prep workflow covering the current party's abilities, flexible encounter prep, compact rules references, published versus homebrew pruning, and a table-ready run sheet, with a ledger hook worked through both styles.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-prepare-session-step-by-step",
    "answer-session-prep",
    "answer-prep-weekly-session-quickly",
    "tools-session-prep-builder",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "That page teaches a system-neutral nine-step prep procedure from hook to run sheet; this one is the D&D-shaped version covering party-specific abilities, flexible encounter prep, compact rules references and published versus homebrew pruning, with D&D worked examples.",
    },
    {
      with: "answer-session-prep",
      reason:
        "That page answers how much prep is enough and separates essential prep from worldbuilding; this one is the step-by-step D&D procedure for producing that essential prep for tonight.",
    },
    {
      with: "answer-prep-weekly-session-quickly",
      reason:
        "That page is a timeboxed routine for GMs already running a weekly campaign; this one teaches the full D&D prep workflow including the encounter, rules-strip and reserve decisions that the routine then timeboxes.",
    },
    {
      with: "tools-session-prep-builder",
      reason:
        "This answer teaches the D&D prep method for the reader to follow; the tool is an interactive workspace that applies the same steps to the GM's own hook.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-prepare-a-dnd-session",
  question: "How do I prepare a D&D session?",
  kind: "how-to",
  shortAnswer:
    "Prepare a D&D session by deciding what changed since last time, identifying tonight's main situation, and getting ready for the choices your group is likely to make. Prepare the kinds of play that fit the situation and give different characters meaningful ways to contribute. Look at the abilities and resources the current party can bring, work out likely NPCs and places, and give any key information more than one route to the players. Decide what important actors want, what they will do next, and what changes if the party intervenes or leaves things alone. Keep a small reserve of names, rumours and complications, then put the information you need during play somewhere easy to find.",
  category: "session-prep",
  publishedAt: "2026-10-07",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "An eight-step D&D prep workflow for the party at your table, with flexible encounters, compact rules references and published versus homebrew guidance.",
  },
};

export default { summary, discovery };
