import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-one-shot-rpg-session.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-one-shot-rpg-session",
  parentCluster: "session-prep",
  clusters: ["session-prep", "adventure-mapping"],
  primaryIntent: "how to run a one shot rpg session",
  intentAliases: [
    "how to run a one shot",
    "one shot dm tips",
    "running a one shot rpg",
    "gm a one shot for beginners",
    "how to gm a one-shot session",
    "running a single session rpg at the table",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Teaches Game Masters to facilitate a one-shot live at the table, from the opening contract and first decision through spotlight sharing, temporary rulings, unexpected plans and a complete ending with epilogues, using a repeatable describe, ask, resolve and narrate loop.",
  acknowledgedOverlap: [
    {
      with: "answer-plan-one-shot-rpg-session",
      reason:
        "The planning answer covers operational preparation before the players arrive, including pregens, the premise brief, a one-page run sheet and tested assets; this answer starts at the table opening and covers facilitating that prepared material through the epilogue. Together they form a Plan then Run path.",
    },
    {
      with: "answer-pace-rpg-one-shot",
      reason:
        "The pacing answer budgets table time backwards from the hard stop with checkpoints and a cutting order; this answer covers live facilitation, adjudication and closing the table, and links to the pacing budgets instead of repeating them.",
    },
    {
      with: "answer-write-one-shot-adventure",
      reason:
        "The writing answer designs the scenario before play with a four-beat structure; this answer assumes a scenario exists and teaches how to facilitate it at the table.",
    },
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "The step-by-step answer covers preparation before the session for ongoing play; this answer starts at the table opening and covers during-play decisions through the epilogue.",
    },
  ],
  relatedIntents: [
    "answer-plan-one-shot-rpg-session",
    "answer-pace-rpg-one-shot",
    "answer-write-one-shot-adventure",
    "answer-prepare-session-step-by-step",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-plan-a-one-shot-rpg-session",
  "how-do-i-pace-an-rpg-one-shot",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-start-gming-for-the-first-time",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-one-shot-rpg-session",
  question: "How do I run a one-shot RPG session?",
  kind: "how-to",
  shortAnswer:
    "Run a one-shot by opening with a short table contract and a situation that needs a decision at once. Repeat one loop: describe what the characters can see, ask what they do, resolve it fairly, and narrate what changes. Share the spotlight deliberately, use plain temporary rulings rather than pausing for research, and let failed or unexpected attempts change the route. Bring the central problem to a conclusion within the agreed slot, leaving time for consequences and a closing beat for each character.",
  category: "running-the-game",
  publishedAt: "2026-11-04",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run a one-shot RPG session from the first decision to the epilogue: a repeatable GM loop, spotlight sharing, honest failures, plain rulings and a live cheat sheet.",
  },
};

export default { summary, discovery, relatedAnswers };
