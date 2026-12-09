import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-happens-when-magic-fails.ts reuses this summary.
 */
const discovery = {
  id: "answer-what-happens-when-magic-fails",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "what happens when magic fails",
  intentAliases: [
    "magic failure consequences fantasy worldbuilding",
    "spell failure outcomes ttrpg",
    "magical backlash partial success misdirection design",
    "what happens when a spell fails in a fantasy world",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A failure-mode framework for fantasy writers and GMs: five outcomes (partial success, backlash, misdirection, delay and uncertain result), a clear line between failure and the expected cost of casting, and trigger rules that keep mishaps earned rather than obligatory.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-handle-divination-magic-without-solving-every-mystery",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The magic-system answer designs source, cost, limits and societal ripples, and asks whether the failure state is interesting; this answer takes that one question and designs the failure outcomes themselves, with triggers and a worked casting.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society answer traces what reliable magic does to institutions; this answer covers the opposite case, what unreliable or failed magic does in a single scene and how institutions prepare for it.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
];

const summary: AnswerSummary = {
  slug: "what-happens-when-magic-fails",
  question: "What happens when magic fails?",
  kind: "framework",
  shortAnswer:
    "When magic fails, the spell should do something other than vanish: it works partly, works late, works on the wrong target, answers unclearly, or pushes its cost back onto the caster. Decide which of those outcomes your system allows before anyone casts, keep the price a successful casting always pays separate from failure, and let players see the risk coming so a failed spell changes the situation instead of cancelling their choice.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Design magic failure that keeps agency: partial success, backlash, misdirection, delay and uncertain outcomes, plus the line between failure and casting cost.",
  },
};

export default { summary, discovery, relatedAnswers };
