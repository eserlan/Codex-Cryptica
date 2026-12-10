import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-design-limitations-for-a-magic-system.ts reuses this summary.
 */
const discovery = {
  id: "answer-magic-system-limitations",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how do you design limitations for a magic system",
  intentAliases: [
    "magic system limitations design guide",
    "how to limit magic in fantasy worldbuilding",
    "hard limits vs costs in a magic system",
    "magic system restrictions that create choices",
    "designing magic rules exceptions and reliability",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A limitation-first framework that separates scope, prerequisites, capacity, hard prohibitions, reliability and exceptions from prices paid, with a worked drowned-register example showing how each boundary creates a player choice.",
  relatedIntents: [
    "topic-magic-systems",
    "answer-create-magic-system",
    "answer-interesting-costs-of-using-magic",
    "answer-how-does-magic-change-society-in-a-fantasy-world",
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-handle-divination-magic-without-solving-every-mystery",
    "answer-find-loopholes-in-a-magic-system",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-interesting-costs-of-using-magic",
      reason:
        "This answer defines what magic cannot do or the conditions under which it works; the costs answer distinguishes those boundaries from what a successful working demands and who pays for it.",
    },
    {
      with: "answer-find-loopholes-in-a-magic-system",
      reason:
        "This answer chooses the boundaries a magic system should have; the loopholes answer stress-tests a draft rule to find which unstated permission needs one of those boundaries.",
    },
    {
      with: "answer-create-magic-system",
      reason:
        "The creation answer builds a whole magic system from source, cost, limits and societal ripples; this answer isolates limitation design itself, separating six kinds of boundary from prices paid and showing how each one creates choices or preserves mystery.",
    },
    {
      with: "answer-how-does-magic-change-society-in-a-fantasy-world",
      reason:
        "The society hub assumes a magic system exists and traces its properties through institutions; this answer works earlier, at design time, on how to set the boundaries that give a system those properties in the first place.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer decides how widely magic is distributed and encountered; this answer decides what any single working of magic can and cannot do, regardless of how many practitioners exist.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-find-loopholes-in-a-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "how-do-you-create-a-magic-system",
  "how-do-you-balance-a-magic-system",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-create-social-classes-and-inequality",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-to-keep-character-death-meaningful-with-resurrection",
  "how-do-you-create-an-original-magic-system",
  "how-do-you-make-a-magic-system-internally-consistent",
];

const summary: AnswerSummary = {
  slug: "how-do-you-design-limitations-for-a-magic-system",
  question: "How do you design limitations for a magic system?",
  kind: "framework",
  shortAnswer:
    "Design limitations by deciding separately what magic can reach (scope), what must be true before it works (prerequisites), how much it can do at once (capacity), what it can never do (hard prohibitions), how often it fails or misleads (reliability), and where the stated rule bends (exceptions). Keep prices paid, such as fatigue, time or scarce reagents, distinct from those boundaries: a price makes a use expensive, while a limitation can make a particular use impossible, conditional or uncertain, and that difference creates choices and preserves mystery.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Separate scope, prerequisites, capacity, prohibitions, reliability and exceptions from cost, with a worked example that turns limits into choices.",
  },
};

export default { summary, discovery, relatedAnswers };
