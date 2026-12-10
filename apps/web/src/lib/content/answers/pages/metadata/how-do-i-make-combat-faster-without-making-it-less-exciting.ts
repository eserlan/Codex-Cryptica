import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-combat-faster-without-making-it-less-exciting.ts reuses this summary.
 */
const discovery = {
  id: "answer-faster-exciting-combat",
  parentCluster: "session-prep",
  primaryIntent: "make tabletop rpg combat faster without losing excitement",
  intentAliases: [
    "how to speed up tabletop rpg combat",
    "how to make dnd combat go faster",
    "how to reduce waiting during rpg combat",
    "how to speed up dnd combat with many players",
    "how to make combat faster for a large group",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Shows how to cut pauses and GM bookkeeping while preserving tactical choices, tension, and time for newer players. It connects initiative flow, encounter objectives, changing conditions, group size, and morale into one practical combat loop.",
  relatedIntents: [
    "answer-large-group-dnd",
    "answer-encounter-balance",
    "answer-session-engagement",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-large-group-dnd",
      reason:
        "The large-group answer addresses attention, spotlight, and group management across the session; this answer focuses on combat pacing for groups of any size and the tactical stakes that should remain.",
    },
    {
      with: "answer-encounter-balance",
      reason:
        "The encounter-balance answer addresses difficulty and TPK risk; this answer addresses turn flow and reducing waiting while preserving combat tension.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-prepare-a-dnd-session",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
  "how-do-i-balance-one-powerful-enemy-against-many-weaker-enemies",
];

const summary: AnswerSummary = {
  slug: "how-do-i-make-combat-faster-without-making-it-less-exciting",
  question: "How do I make combat faster without making it less exciting?",
  kind: "framework",
  shortAnswer:
    "Speed up the gaps around combat decisions, not the decisions themselves: show the initiative order, tell the next player they are up soon, and let everyone plan while another turn resolves. Reduce GM bookkeeping with grouped initiative, average damage, and fewer distinct enemy abilities; give the fight an objective and a changing battlefield; then let enemies retreat or surrender once the outcome is clear. Players still get consequential choices, with less time spent waiting for them.",
  category: "running-the-game",
  publishedAt: "2026-10-04",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Speed up tabletop combat by reducing dead time, simplifying GM turns, adding objectives, and ending fights when the outcome is clear, while keeping tactical choices meaningful.",
  },
};

export default { summary, discovery, relatedAnswers };
