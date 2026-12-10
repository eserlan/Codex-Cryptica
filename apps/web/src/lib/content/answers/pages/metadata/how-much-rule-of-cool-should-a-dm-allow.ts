import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-much-rule-of-cool-should-a-dm-allow.ts reuses this summary.
 */
const discovery = {
  id: "answer-how-much-rule-of-cool-should-a-dm-allow",
  parentCluster: "gm-improvisation",
  primaryIntent: "how much rule of cool should a dm allow",
  intentAliases: [
    "rule of cool dnd",
    "does rule of cool override raw",
    "how to use rule of cool without breaking the game",
    "rule of cool examples for dms",
    "when to say no as a dm",
  ],
  uniqueValue:
    "A five-tier ruling framework for Dungeon Masters that separates fictional permission from mechanical effect, allowing creative player actions without breaking game balance or setting overpowered precedents.",
  relatedIntents: [
    "answer-players-going-off-script",
    "answer-session-zero",
    "answer-encounter-balance",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-players-going-off-script",
      reason:
        "The off-script page covers broad narrative direction and repositioning prep when players ignore hooks; this page focuses specifically on resolving tactical and mechanical stunts through the five-tier Rule of Cool framework without breaking game balance.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "what-do-you-do-with-murder-hobos-in-an-rpg-campaign",
];

const summary: AnswerSummary = {
  slug: "how-much-rule-of-cool-should-a-dm-allow",
  question: "How much Rule of Cool should a DM allow?",
  kind: "framework",
  shortAnswer:
    "Use the Rule of Cool when a player attempts something creative that fits the fictional situation, but resolve it using existing game mechanics whenever possible. Let creativity change what a character can attempt within the narrative world, rather than automatically granting a numerically superior mechanical result. By separating narrative permission from mechanical resolution, Dungeon Masters reward clever thinking while preserving tactical balance and avoiding broken campaign precedents.",
  category: "running-the-game",
  publishedAt: "2026-09-10",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Learn how to use the Rule of Cool in tabletop RPGs without breaking game balance. Use our 5-tier ruling framework to reward player creativity fairly.",
  },
};

export default { summary, discovery, relatedAnswers };
