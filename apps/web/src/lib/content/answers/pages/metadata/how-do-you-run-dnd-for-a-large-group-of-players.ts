import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-dnd-for-a-large-group-of-players.ts reuses this summary.
 */
const discovery = {
  id: "answer-large-group-dnd",
  parentCluster: "session-prep",
  clusters: ["first-time-gm"],
  primaryIntent: "how do you run dnd for a large group of players",
  intentAliases: [
    "how to dm for 8 players",
    "is 8 players too many for dnd",
    "how to run dnd for a big group",
    "tips for dming 7 players",
    "how to keep everyone engaged in a large dnd group",
    "how to dm a large group of beginners",
  ],
  uniqueValue:
    "Answers the large-table intent directly, distinguishing the attention and turn-time constraint from encounter balance, giving concrete criteria for when splitting a group beats pushing through, and covering beginner onboarding at scale, rather than folding it into general session-engagement advice.",
  relatedIntents: [
    "answer-first-time-gm-hub",
    "answer-session-engagement",
    "answer-encounter-balance",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-engagement",
      reason:
        "The session-engagement answer covers general techniques for keeping any table invested; this answer addresses the distinct structural problems, turn overhead, spotlight distribution, and decision-making time, that specifically appear once a table grows past roughly six players.",
    },
    {
      with: "answer-encounter-balance",
      reason:
        "The encounter-balance answer addresses combat difficulty and TPK risk; this answer explicitly separates that concern from the large-table problem, which is attention and time rather than whether the fight is fair.",
    },
    {
      with: "answer-faster-exciting-combat",
      reason:
        "This answer covers combat pacing for any table size and preserving tactical tension; the large-group answer covers the wider attention, spotlight, and decision-time problems of running many players across the session.",
    },
    {
      with: "answer-run-scene-multiple-npcs",
      reason:
        "Both sit in the session-prep cluster and touch crowded scenes, but this answer is about running many players at once regardless of NPC count, while the multi-NPC answer addresses running many NPCs at once regardless of party size.",
    },
    {
      with: "answer-party-cohesion",
      reason:
        "This answer covers pacing and spotlight at a crowded table; the party-cohesion answer covers shared stakes and cooperation for parties of any size. The discovery audit's vocabulary match is only the generic phrase 'players up'.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-i-run-a-successful-session-0",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-dnd-for-a-large-group-of-players",
  question: "How do you run D&D for a large group of players?",
  kind: "framework",
  shortAnswer:
    "A table of seven to ten players works when the GM deliberately cuts dead time and structures spotlight, rather than running it exactly like a four-player table. Keep scene goals and stakes obvious from the first line, use visible initiative and prompt the next player before their turn arrives, and let players decide their action while someone else is still resolving theirs. Eight players is not automatically too many: the real constraint is attention and turn time, not encounter balance, and if the table keeps waiting more than playing, splitting into two smaller groups is a legitimate fix rather than a failure.",
  category: "running-the-game",
  publishedAt: "2026-09-16",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Running D&D for 7 to 10 players: cutting dead time between turns, structuring spotlight, whether 8 players is too many, and onboarding beginners at scale.",
  },
};

export default { summary, discovery, relatedAnswers };
