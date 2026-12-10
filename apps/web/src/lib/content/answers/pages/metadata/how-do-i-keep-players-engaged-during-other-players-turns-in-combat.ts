import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-keep-players-engaged-during-other-players-turns-in-combat.ts reuses this summary.
 */
const discovery = {
  id: "answer-player-engagement-combat-turns",
  parentCluster: "session-prep",
  primaryIntent:
    "how to keep players engaged during other players turns in combat",
  intentAliases: [
    "how to keep players engaged between turns in combat",
    "players disengage during combat turns",
    "how to stop players checking phones during combat",
    "how to keep players paying attention during initiative",
  ],
  uniqueValue:
    "Starts by diagnosing the wait between meaningful combat decisions, then shows how initiative cues, meaningful changes, shared stakes, responsive preparation, and beginner support help players follow the fight without demanding constant visible attention.",
  relatedIntents: [
    "answer-session-engagement",
    "answer-large-group-dnd",
    "answer-encounter-balance",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-party-cohesion",
      reason:
        "The party-cohesion answer addresses cooperation and shared stakes between characters; this answer focuses on attention and decision-making between combat turns, including when the party already works well together.",
    },
    {
      with: "answer-session-engagement",
      reason:
        "The session-engagement answer covers scene purpose and spotlight across a whole session; this answer is specifically about giving players useful attention and choices between combat turns.",
    },
    {
      with: "answer-large-group-dnd",
      reason:
        "The large-group answer covers the structural overhead of running many players; this answer applies to parties of any size and focuses on attention during the gaps between combat turns.",
    },
    {
      with: "answer-encounter-balance",
      reason:
        "The encounter-balance answer helps set fair combat difficulty; this answer addresses player attention and shared decision-making while a fight is underway.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-prepare-a-dnd-session",
  "what-can-i-do-on-my-turn-in-dnd-combat",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
];

const summary: AnswerSummary = {
  slug: "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  question:
    "How do I keep players engaged during other players' turns in combat?",
  kind: "framework",
  shortAnswer:
    "Measure how long players wait between meaningful decisions and reduce avoidable delays. Give players a reason to follow each turn: make the initiative order visible, announce who is acting and who is next, and let meaningful changes make other characters' choices matter. Invite planning without locking in a choice, and treat phones or side conversations as clues about waiting time and encounter design before treating them as a discipline problem.",
  category: "running-the-game",
  publishedAt: "2026-10-04",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Measure waiting time between meaningful combat decisions, shorten avoidable delays, then use clear changes and shared stakes to keep players engaged.",
  },
};

export default { summary, discovery, relatedAnswers };
