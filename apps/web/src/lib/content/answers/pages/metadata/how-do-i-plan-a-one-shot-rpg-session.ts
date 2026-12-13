import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-plan-a-one-shot-rpg-session.ts reuses this summary.
 */
const discovery = {
  id: "answer-plan-one-shot-rpg-session",
  parentCluster: "session-prep",
  clusters: ["session-prep", "adventure-mapping"],
  primaryIntent: "how to plan a one shot rpg",
  intentAliases: [
    "how to prep a one-shot rpg",
    "one shot dm checklist",
    "prepare to run one shot",
    "one shot session prep",
    "how to plan a one-shot rpg session",
    "planning a one shot rpg session",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Covers pre-session organisation for a one-shot the GM already has: scoping it to the actual slot, the player premise brief, pregens and connections, a one-page run sheet, a dry-run of rules and tools, and marked cuttable material, with a worked watchtower rescue and a copyable planning checklist.",
  acknowledgedOverlap: [
    {
      with: "answer-write-one-shot-adventure",
      reason:
        "That Answer teaches how to design a one-shot scenario and its scene structure; this one covers organising, confirming and rehearsing an existing premise or published scenario before the players arrive.",
    },
    {
      with: "answer-pace-rpg-one-shot",
      reason:
        "That Answer budgets table time during play, with checkpoints and real-time cuts; this one prepares the cuttable scene, alternate clue route and escalation in advance so those cuts are available.",
    },
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "That Answer gives a general step-by-step prep method for any session, including ongoing campaigns; this one applies pre-session planning specifically to a single self-contained evening with a hard stop and no follow-up session.",
    },
    {
      with: "answer-run-one-shot-rpg-session",
      reason:
        "This Answer prepares a one-shot before play with a premise brief, pregens and a run sheet; the run answer starts at the table and covers live facilitation through the epilogue.",
    },
    {
      with: "answer-session-zero",
      reason:
        "That Answer covers the full expectations and boundaries conversation for a group; this one covers the short premise brief and comfort check a one-shot needs before play.",
    },
  ],
  relatedIntents: [
    "answer-write-one-shot-adventure",
    "answer-pace-rpg-one-shot",
    "answer-prepare-session-step-by-step",
    "answer-session-zero",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-a-one-shot-rpg-session",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-i-pace-an-rpg-one-shot",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-i-run-a-successful-session-0",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
];

const summary: AnswerSummary = {
  slug: "how-do-i-plan-a-one-shot-rpg-session",
  question: "How do I plan a one-shot RPG session?",
  kind: "how-to",
  shortAnswer:
    "Plan a one-shot by working backward from the session you actually have: fix the hard stop, group size, system and tone, then scope one adventure to that slot, send players a short premise brief, prepare characters with a reason to act together, and reduce everything else to a one-page run sheet. Before the day, test the slow rules, maps, links and handouts, mark one scene you can drop and one alternate route for any essential fact, and decide your first spoken line. Design and pacing are separate jobs, covered by the linked Answers; this one ends with a game you can open and run tomorrow.",
  category: "session-prep",
  publishedAt: "2026-11-04",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Plan a one-shot you can run tomorrow: scope it to your slot, brief the players, prepare pregens, build a one-page run sheet and test the friction in advance.",
  },
};

export default { summary, discovery, relatedAnswers };
