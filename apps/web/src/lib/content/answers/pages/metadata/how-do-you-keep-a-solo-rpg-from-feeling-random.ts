import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-keep-a-solo-rpg-from-feeling-random.ts reuses this summary.
 */
const discovery = {
  parentCluster: "solo-rpg",
  clusters: ["solo-rpg"],
  primaryIntent: "how to keep a solo rpg from feeling random",
  intentAliases: [
    "how to make solo rpg feel less random",
    "how do you create unexpected twists in a solo rpg",
    "how to decide what happens next in solo rpg",
    "avoid getting stuck in a solo rpg session",
    "make solo ttrpg random results make sense",
    "turn random generator results into a story",
  ],
  uniqueValue:
    "Treats randomness as an interpretation problem rather than a dice problem, with an ordered set of anchors and a worked anchored-versus-unanchored example, plus what to do when you are stuck.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-solo-rpg-system-selection",
    "for-solo-worldbuilding",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-how-do-you-keep-notes-for-a-solo-rpg-campaign",
      reason:
        "This page is about interpreting results so they feel meaningful during play; the notes page is about recording facts between and during sessions so they stay consistent.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-play-a-tabletop-rpg-by-yourself",
  "what-is-a-solo-rpg-oracle",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-keep-a-solo-rpg-from-feeling-random",
  question: "How do you keep a solo RPG from feeling random?",
  kind: "framework",
  shortAnswer:
    "Solo play feels random when oracle and table results arrive with nothing to attach to. Anchor every roll to something already true: a goal your character wants, an open thread, or a fact you have recorded. Interpret each result using that material first, keep a short list of unresolved threads to draw on, and let earlier outcomes return as consequences. The dice supply the surprise, and your existing notes supply the meaning.",
  category: "running-the-game",
  publishedAt: "2026-10-17",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Make oracle and table results feel meaningful in solo play by anchoring them to character goals, open threads and recorded facts, and by letting consequences return.",
  },
};

export default { summary, discovery, relatedAnswers };
