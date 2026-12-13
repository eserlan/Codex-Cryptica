import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-use-player-backstories-in-an-rpg-campaign-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-player-backstories",
  parentCluster: "player-engagement",
  primaryIntent: "how do you use player backstories in an rpg campaign",
  intentAliases: [
    "how to incorporate player backstories",
    "using character backstory in a campaign",
    "player backstory hooks",
  ],
  uniqueValue:
    "Treats a backstory as raw material to extract and wire into the existing world, then reintroduced through consequence, rather than a subplot built around one character.",
  relatedIntents: [
    "answer-player-engagement",
    "answer-npc-relationships",
    "answer-fantasy-faction",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-player-engagement",
      reason:
        "The engagement answer covers turning existing lore into choices in general. This page is specifically about extracting and reintroducing player-authored backstory material, a narrower and more concrete case.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-you-organise-npc-relationships",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
];

const summary: AnswerSummary = {
  slug: "how-do-you-use-player-backstories-in-an-rpg-campaign-world",
  question: "How do you use player backstories in an RPG campaign world?",
  kind: "how-to",
  shortAnswer:
    "Break each backstory into reusable pieces (specific people, places, debts and goals) and wire them into the world you already run, rather than building a subplot around one character. Bring those pieces back through consequences that surface naturally in play, not through sessions engineered to spotlight a single backstory, and every player gets material without any one of them owning the campaign.",
  category: "session-prep",
  publishedAt: "2026-09-08",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Extract the people, places, debts and goals from a backstory, link them to your existing world, and bring them back through consequence. A worked example included.",
  },
};

export default { summary, discovery, relatedAnswers };
