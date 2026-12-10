import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../can-you-play-a-tabletop-rpg-in-30-minute-sessions.ts reuses this summary.
 */
const discovery = {
  id: "answer-short-session",
  parentCluster: "session-prep",
  clusters: ["first-time-gm"],
  primaryIntent: "can you play a tabletop rpg in 30 minute sessions",
  intentAliases: [
    "can you play dnd in 30 minute sessions",
    "can you play dnd for 30 minutes",
    "how short can a dnd session be",
    "how to run short dnd sessions",
    "30 minute dnd session ideas",
    "how to play dnd with limited time",
    "micro rpg sessions",
    "short tabletop rpg sessions",
    "how to run dnd during lunch break",
  ],
  uniqueValue:
    "Answers the short-session intent directly: reframes a 30-minute slot as one designed episode rather than a compressed normal session, addresses whether combat, roleplay, and exploration should get separate sessions, and gives a worked before/after example showing the same start-later-stop-earlier principle.",
  relatedIntents: [
    "answer-first-time-gm-hub",
    "answer-session-engagement",
    "answer-large-group-dnd",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-engagement",
      reason:
        "The session-engagement answer covers general techniques for keeping any table invested; this answer is specifically about designing a session to fit an unusually short time slot, a distinct structural constraint.",
    },
    {
      with: "answer-large-group-dnd",
      reason:
        "Both are companion scheduling-and-format answers in the session-prep cluster, but this answer addresses sessions constrained by time, while the large-group answer addresses sessions constrained by player count.",
    },
    {
      with: "answer-ttrpg-session-length",
      reason:
        "This page designs a complete episode for a constrained 30-minute slot; the session-length answer compares general booked lengths across play contexts.",
    },
    {
      with: "answer-introduce-children-to-dnd",
      reason:
        "This answer designs short episodes for any table with limited time; the children-focused answer uses a short adventure to suit a first D&D session for ages 8 to 12 and includes teaching and mixed-age table guidance.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "what-rpg-system-is-good-for-solo-play",
  "how-long-should-a-ttrpg-session-be",
  "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
  "how-do-i-enjoy-tabletop-rpgs-again",
];

const summary: AnswerSummary = {
  slug: "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  question: "Can you play a tabletop RPG in 30-minute sessions?",
  kind: "framework",
  shortAnswer:
    "Yes, but a 30-minute session has to be designed as a short episode rather than a compressed version of a normal three to four hour session. Prepare one meaningful scene, problem, decision, or encounter that can produce a real change in about half an hour, start at the interesting moment instead of narrating the approach to it, and move levelling, shopping, and long rules discussion outside the slot when the group is willing. Combat can work if it's scoped for the window: fewer, more meaningful enemies, a clear objective, and a willingness to let a fight run into next time rather than forcing it to finish. Stop the session once something has genuinely changed.",
  category: "running-the-game",
  publishedAt: "2026-09-16",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Running 30-minute RPG sessions: fast starts, one-scene prep, admin outside play, scoping combat for the window, and ending on a deliberate beat.",
  },
};

export default { summary, discovery, relatedAnswers };
