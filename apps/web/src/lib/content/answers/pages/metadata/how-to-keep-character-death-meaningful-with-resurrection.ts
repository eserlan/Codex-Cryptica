import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-to-keep-character-death-meaningful-with-resurrection.ts reuses this summary.
 */
const discovery = {
  id: "answer-keep-death-meaningful-resurrection",
  parentCluster: "campaign-style-guides",
  primaryIntent:
    "how to keep character death meaningful when resurrection is possible",
  intentAliases: [
    "does resurrection make death meaningless in an rpg",
    "how to handle revivify without cheapening death",
    "rpg resurrection house rules and campaign stakes",
    "keeping death meaningful when raise dead exists",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A resurrection contract framework that moves stakes from permanent loss to time, cost, witnesses, and changed relationships, with a comparison of revival policies and the worldbuilding access questions each one raises.",
  relatedIntents: [
    "answer-handle-character-death",
    "answer-session-zero",
    "answer-create-magic-system",
    "answer-fictional-religion",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-handle-character-death",
      reason:
        "That answer covers handling a death at the table and its immediate aftermath; this answer covers reversible death, revival policy, and long-term campaign stakes.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-create-a-magic-system",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-design-limitations-for-a-magic-system",
];

const summary: AnswerSummary = {
  slug: "how-to-keep-character-death-meaningful-with-resurrection",
  question:
    "How do you keep character death meaningful when resurrection is possible?",
  kind: "framework",
  shortAnswer:
    "When resurrection is available in an RPG, character death stays meaningful through what the death and the return change, not through whether the character stays dead. Agree in advance how revival works in your campaign, what it costs, and who can obtain it, then let missed time, spent resources, a witnessed sacrifice, and changed relationships carry the weight. A return that follows the agreed rules honours the players' abilities; a surprise penalty added afterwards to manufacture grief does not.",
  category: "running-the-game",
  publishedAt: "2026-10-27",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Keep character death meaningful when resurrection is possible in your RPG: agree a revival contract, use story consequences, and compare your options.",
  },
};

export default { summary, discovery, relatedAnswers };
