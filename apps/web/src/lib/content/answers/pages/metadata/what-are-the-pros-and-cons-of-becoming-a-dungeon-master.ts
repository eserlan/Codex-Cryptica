import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-are-the-pros-and-cons-of-becoming-a-dungeon-master.ts reuses this summary.
 */
const discovery = {
  id: "answer-pros-cons-becoming-dungeon-master",
  parentCluster: "getting-started",
  clusters: ["getting-started", "dnd-beginner", "new-player"],
  primaryIntent: "what are the pros and cons of becoming a dungeon master",
  intentAliases: [
    "should i become a dungeon master",
    "pros and cons of being a dm",
    "is dming worth it",
    "do i want to be a dungeon master",
    "should i try dming while still a player",
    "dm vs player comparison",
    "is dming hard for beginners",
    "critical role expectations vs home game",
  ],
  uniqueValue:
    "Decision guide for curious D&D players weighing whether to DM, with a balanced pro and con review, a player versus DM comparison table, guidance on trying a one-shot without leaving the current campaign, and realistic expectations for Critical Role and published settings.",
  relatedIntents: [
    "topic-dnd-beginners",
    "answer-first-time-gm-hub",
    "answer-start-dnd-campaign",
    "answer-session-prep",
    "answer-pace-rpg-one-shot",
    "answer-session-zero",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-new-dnd-player-first-game",
      reason:
        "The first-game guide helps a player take part in D&D through the play loop, dice, and table conversation; this page helps a player decide whether to try DMing by weighing its rewards and demands and planning a low-risk one-shot.",
    },
    {
      with: "answer-first-time-gm-hub",
      reason:
        "The existing first-time GM guide teaches how to run a first session in any system; this page decides whether to try DMing at all, with D&D-specific pros and cons, a player versus DM comparison, and a low-risk one-shot test that points to that guide for the next step.",
    },
    {
      with: "answer-start-dnd-campaign",
      reason:
        "The D&D campaign start guide covers framing a campaign as a playable opening situation; this page stays earlier in the decision chain and does not duplicate its eight-step campaign setup or published versus homebrew comparison.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-gming-for-the-first-time",
  "how-do-i-start-a-dnd-campaign",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-run-a-successful-session-0",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-pace-an-rpg-one-shot",
  "what-should-a-new-dnd-player-know-before-their-first-game",
];

const summary: AnswerSummary = {
  slug: "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  question: "What are the pros and cons of becoming a Dungeon Master?",
  kind: "comparison",
  shortAnswer:
    "Becoming a Dungeon Master may appeal if you enjoy setting up situations, improvising around unexpected player choices, and helping the group have memorable moments at the table. The role brings different responsibilities from playing: you prepare situations, make rulings, and share attention fairly. A low-risk way to find out is to run a short standalone one-shot for your group or a few friends while you keep playing in your current campaign.",
  category: "getting-started",
  publishedAt: "2026-10-13",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Weigh the joys and pressures of DMing, see how player and DM differ, and try a low-risk one-shot without leaving your group.",
  },
};

export default { summary, discovery, relatedAnswers };
