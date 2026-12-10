import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-pace-an-rpg-one-shot.ts reuses this summary.
 */
const discovery = {
  id: "answer-pace-rpg-one-shot",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping", "session-prep"],
  primaryIntent: "how to pace an rpg one shot",
  intentAliases: [
    "pacing a one shot session",
    "rpg one shot pacing",
    "how long should a ttrpg one shot be",
    "how much content for a 4 hour one shot",
    "how to keep a one shot on time",
    "one shot running too long",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Teaches Game Masters to pace single-session tabletop games by budgeting backwards from a hard stop, protecting the final hour, and cutting connective tissue rather than player decisions.",
  acknowledgedOverlap: [
    {
      with: "answer-write-one-shot-adventure",
      reason:
        "The cornerstone one-shot answer covers whole-scenario creation and four-beat structure; this answer focuses specifically on real-time table management, dynamic cuts, and system-speed budgeting.",
    },
    {
      with: "answer-write-call-of-cthulhu-one-shot",
      reason:
        "The Call of Cthulhu answer focuses on cosmic horror clue webs and sanity pacing, whereas this answer provides cross-genre table-time budgeting and real-time adjustment heuristics.",
    },
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "The session-prep answer provides a nine-step prep routine for weekly play, whereas this answer specifically addresses time budgeting and mid-session pruning for single-session one-shots.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "The heist answer focuses on four-phase infiltration scores with alarm tracks, whereas this answer provides broad table-time management and time-budgeting heuristics for one-shots.",
    },
    {
      with: "answer-ttrpg-session-length",
      reason:
        "This answer teaches how to pace content within a fixed single-session slot; the session-length answer compares general booked lengths across play contexts.",
    },
    {
      with: "answer-run-one-shot-rpg-session",
      reason:
        "This answer budgets table time and gives a cutting order; the run answer covers live facilitation, rulings and the ending without repeating those pacing tools.",
    },
  ],
  relatedIntents: [
    "answer-write-one-shot-adventure",
    "answer-write-call-of-cthulhu-one-shot",
    "answer-prepare-session-step-by-step",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-write-a-one-shot-adventure",
  "how-do-i-write-a-good-call-of-cthulhu-one-shot",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-long-should-a-ttrpg-session-be",
  "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  "stop-players-investigating-every-detail",
  "what-are-the-classic-must-play-tabletop-rpg-adventures",
  "how-do-i-run-a-one-shot-rpg-session",
  "how-do-i-plan-a-one-shot-rpg-session",
  "how-do-i-run-a-sci-fi-horror-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-pace-an-rpg-one-shot",
  question: "How do I pace an RPG one-shot?",
  kind: "framework",
  shortAnswer:
    "Pace an RPG one-shot by budgeting backward from your hard stop: reserve the final 50 to 70 minutes of usable play for the climax and epilogue, place one explicit checkpoint at the halfway mark to test momentum, and prepare an elastic middle encounter that can expand or vanish entirely depending on the table clock.",
  category: "adventure-design",
  publishedAt: "2026-09-25",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Master table-time pacing for single-session RPG one-shots. Learn backward time budgeting, halfway checkpoints, elastic middle scenes, and what to cut first.",
  },
};

export default { summary, discovery, relatedAnswers };
