import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-conspiracy-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-conspiracy-campaign",
  parentCluster: "conspiracy-campaigns",
  primaryIntent: "how do you run a conspiracy campaign",
  intentAliases: ["running a mystery campaign", "conspiracy campaign prep"],
  uniqueValue:
    "Write the truth first, then design the leak: three prep documents, the three-clue redundancy rule, and one fact reached three ways.",
  relatedIntents: ["for-conspiracy"],
  acknowledgedOverlap: [
    {
      with: "for-conspiracy",
      reason:
        "The answer teaches how to run the campaign; the /for page shows how Codex holds the evidence map. Technique versus tooling, and each is useful without the other.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-conspiracy-campaign",
  question: "How do you run a conspiracy campaign?",
  kind: "how-to",
  shortAnswer:
    "Decide the truth in full before the first session, then design how it leaks. A conspiracy campaign works when you know exactly who did what and why, and the play consists of the party assembling that picture from partial, contradictory and deliberately planted evidence. If the truth is still undecided, the trail cannot be consistent, and players notice inconsistency in a mystery faster than in any other genre.",
  category: "adventure-design",
  publishedAt: "2026-08-30",
  labels: ["modern"],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Decide the truth in full, then design how it leaks. The three documents to write first, why every conclusion needs three routes, and how to keep the trail consistent.",
  },
};

export default { summary, discovery };
