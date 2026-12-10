import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-would-a-realistic-adventurers-guild-work.ts reuses this summary.
 */
const discovery = {
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding", "faction-creation", "economy-trade"],
  primaryIntent: "how would a realistic adventurers guild work",
  intentAliases: [
    "how does a realistic adventurers guild work",
    "how would a monster hunters guild work",
    "fantasy guild structure apprentice journeyman master",
    "realistic adventuring guild charter and ranks",
    "how do fantasy guilds organise monster hunting",
  ],
  uniqueValue:
    "Institutional design for a realistic adventurers' guild: charter and governance, apprentice to master advancement with succession rules, closed contracts versus open bounties, monster-specific liability and emergency powers, a comparison of guild forms, and a full contract lifecycle from intake to dispute.",
  userJob: "understand",
  relatedIntents: [
    "answer-how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
    "answer-fantasy-faction",
    "answer-believable-fantasy-economy",
    "generator-faction",
    "generator-settlement",
    "for-economy-trade",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
      reason:
        "That page sets wages, dues and shared expenses. This page covers charter, ranks, governance, contracts and accountability, and links to the finance page instead of repeating its rates.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-should-a-fantasy-adventuring-guild-handle-wages-dues-and-shared-expenses",
  "how-do-you-create-a-fantasy-faction",
  "how-do-i-build-a-believable-economy-for-a-fantasy-world",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
];

const summary: AnswerSummary = {
  slug: "how-would-a-realistic-adventurers-guild-work",
  question: "How Would a Realistic Adventurers' Guild Work?",
  kind: "framework",
  shortAnswer:
    "Yes. An apprentice, journeyman and master ladder is a sound starting point for a fantasy monster hunters' guild, because historic craft guilds did train people in stages, judge competence and speak for a trade. Treat the finished guild as a chartered professional body that licenses practitioners, sets standards and bargains with rulers, rather than a universal employer or a noticeboard that hands work to anyone who walks in. Whether it also posts bounties, pays wages or fields its own teams depends on the charter you give it, and monster work then adds hazard, liability and emergency duties that ordinary crafts rarely faced.",
  category: "worldbuilding",
  publishedAt: "2026-10-28",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Build a believable adventurers' guild: charter, ranks, contracts, bounties and monster liability, plus a worked contract from intake to payment.",
  },
};

export default { summary, discovery, relatedAnswers };
