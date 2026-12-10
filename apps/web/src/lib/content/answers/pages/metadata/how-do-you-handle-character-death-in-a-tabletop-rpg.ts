import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-handle-character-death-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-handle-character-death",
  parentCluster: "campaign-style-guides",
  primaryIntent: "how to handle character death in a tabletop rpg",
  intentAliases: [
    "how to handle pc death dnd",
    "what to do when a character dies in an rpg",
    "tabletop rpg character death rules",
    "how to introduce a new character after death",
    "managing player death in dnd 5e",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A humane, practical three-step death protocol that gives players narrative agency over their final moments while preserving dramatic stakes and campaign continuity.",
  relatedIntents: [
    "answer-session-zero",
    "answer-npc-relationships",
    "answer-keep-death-meaningful-resurrection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-keep-death-meaningful-resurrection",
      reason:
        "This answer covers handling a death at the table and its immediate aftermath; the resurrection answer covers reversible death, revival policy, and long-term campaign stakes.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-a-successful-session-0",
  "how-do-you-organise-npc-relationships",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-create-a-magic-system",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression",
  "how-to-keep-character-death-meaningful-with-resurrection",
  "how-do-i-save-my-party-from-an-overpowered-encounter",
];

const summary: AnswerSummary = {
  slug: "how-do-you-handle-character-death-in-a-tabletop-rpg",
  question: "How do you handle character death in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Handle it in three steps: pause the table to confirm the character has died under the rules that apply, then check what revival, if any, your campaign contract allows before treating the departure as permanent. Give the dying character a last action or parting words, then take a short break before anyone touches a replacement sheet. Don't rush a dead character out of the room or slide a new one across the table in the same breath. Honouring the moment keeps the death feeling like a real story beat, and agreeing the process in advance stops it from turning into resentment.",
  category: "campaign-notes",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "A compassionate, practical guide for Game Masters handling player character death. Transform lethal moments into legendary campaign milestones.",
  },
};

export default { summary, discovery, relatedAnswers };
