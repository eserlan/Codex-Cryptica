import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-start-gming-for-the-first-time.ts reuses this summary.
 */
const discovery = {
  id: "answer-first-time-gm-hub",
  parentCluster: "getting-started",
  clusters: ["first-time-gm"],
  primaryIntent: "how do i start gming for the first time",
  intentAliases: [
    "how to start dming for the first time",
    "first time gm guide",
    "beginner dungeon master tips",
    "how do i become a game master",
    "how to run my first rpg session",
    "first time dm what do i need",
  ],
  uniqueValue:
    "The beginner-GM entry point: a seven-step path to a first session, an explicit list of what a new GM genuinely doesn't need (voices, rules mastery, worldbuilding, props), and a worked minimal prep packet, routing into the deeper existing session-prep and campaign-organisation answers rather than duplicating them.",
  relatedIntents: [
    "topic-new-gm",
    "answer-beginner-start",
    "answer-session-zero",
    "answer-session-prep",
    "answer-session-engagement",
  ],
  acknowledgedOverlap: [
    {
      with: "topic-new-gm",
      reason:
        "This standalone Answer explains how to begin GMing; the new GM hub is a curated cross-article first-session journey and tool navigator.",
    },
    {
      with: "answer-beginner-start",
      reason:
        "That answer is for a first-time player wondering how to get into the hobby; this answer is for someone specifically taking on the GM role, a distinct and narrower intent.",
    },
    {
      with: "answer-session-engagement",
      reason:
        "The session-engagement answer is the deeper technique page on making play itself compelling; this hub is the broader beginner path and links out to it rather than duplicating its content.",
    },
    {
      with: "answer-new-dnd-player-first-game",
      reason:
        "This answer is for someone taking on the GM role and preparing a first session in any system; the new-player page is for a player joining a D&D game and learning how to participate during play.",
    },
    {
      with: "answer-introduce-children-to-dnd",
      reason:
        "This hub gives a general first-session path for a new GM; the children-focused answer is for an adult running D&D specifically for children aged 8 to 12, with staged rules teaching and a ready-to-run short adventure.",
    },
    {
      with: "answer-practise-dm-without-a-group",
      reason:
        "This hub guides a new GM through preparing a first session for a group that exists; the linked answer helps an aspiring GM rehearse DM mechanics and session flow alone before assembling a group.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-organise-npc-relationships",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-start-a-dnd-campaign",
  "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
  "how-can-i-practise-being-a-dungeon-master-without-a-group",
  "how-to-adapt-a-video-game-into-a-tabletop-rpg",
  "how-do-i-run-a-one-shot-rpg-session",
];

const summary: AnswerSummary = {
  slug: "how-do-i-start-gming-for-the-first-time",
  question: "How do I start GMing for the first time?",
  kind: "framework",
  shortAnswer:
    "Pick a system or a beginner-friendly published scenario you can actually run soon, prepare the next session rather than an entire world, and hold at least a short Session 0 to align expectations before play. Build only the NPCs, places, factions, and conflicts the players are likely to encounter, expect them to go off script and prepare situations rather than a fixed plot, and focus on clear choices, pacing, and spotlight over elaborate lore or performance. After the first session, keep only the notes that actually became real at the table. You do not need voices, acting skill, encyclopedic rules knowledge, or hours of prep to run a good first session.",
  category: "getting-started",
  publishedAt: "2026-09-12",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A seven-step path to your first GMed session, what you genuinely don't need (voices, rules mastery, worldbuilding), and a worked minimal prep example.",
  },
};

export default { summary, discovery, relatedAnswers };
