import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-write-a-one-shot-adventure.ts reuses this summary.
 */
const discovery = {
  id: "answer-write-one-shot-adventure",
  parentCluster: "adventure-mapping",
  primaryIntent: "how to write a one shot adventure",
  intentAliases: [
    "writing a one shot dnd adventure",
    "one shot adventure structure",
    "designing a single session tabletop adventure",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Provides a structured four-beat single-session framework with elastic encounters to guarantee tabletop adventures finish on time without rushed finales.",
  acknowledgedOverlap: [
    {
      with: "answer-pace-rpg-one-shot",
      reason:
        "This cornerstone page provides the overall four-beat scenario structure, whereas the pacing answer focuses specifically on table-time budgeting, checkpoints, and real-time pruning.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "Heist focuses on specific 4-phase infiltration scores with alarm tracks, whereas one-shot addresses general single-session time pacing.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "Mystery addresses non-linear clue distribution, whereas one-shot covers pacing and time management across a full session.",
    },
    {
      with: "answer-run-one-shot-rpg-session",
      reason:
        "This answer designs the scenario and its four-beat structure before play; the run answer assumes a scenario exists and explains how to facilitate it live.",
    },
  ],
  relatedIntents: [
    "answer-prep-weekly-session-quickly",
    "answer-run-heist-in-tabletop-rpg",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "what-makes-a-good-random-encounter",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-i-write-a-good-call-of-cthulhu-one-shot",
  "how-do-i-pace-an-rpg-one-shot",
  "what-are-the-classic-must-play-tabletop-rpg-adventures",
  "how-do-i-run-a-one-shot-rpg-session",
  "how-do-i-plan-a-one-shot-rpg-session",
];

const summary: AnswerSummary = {
  slug: "how-do-you-write-a-one-shot-adventure",
  question: "How do you write a one-shot adventure?",
  kind: "framework",
  shortAnswer:
    "Design backward from a strict session time limit, using a four-beat structure: an immediate inciting incident, an investigative exploration scene, a high-stakes complication, and a decisive final confrontation. Build in at least one elastic middle encounter that can be expanded or cut entirely depending on the clock, so the party reaches the climax before the session ends.",
  category: "adventure-design",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "A complete framework for designing and running single-session tabletop RPG adventures. Master pacing, elastic encounters, and tight four-beat structures.",
  },
};

export default { summary, discovery, relatedAnswers };
