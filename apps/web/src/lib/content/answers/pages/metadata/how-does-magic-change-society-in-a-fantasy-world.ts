import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-does-magic-change-society-in-a-fantasy-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-how-does-magic-change-society-in-a-fantasy-world",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how does magic change society in a fantasy world",
  intentAliases: [
    "how magic affects society fantasy worldbuilding",
    "magic and everyday life in fantasy worlds",
    "fantasy society with magic guide",
    "what changes when magic is real in worldbuilding",
    "rare magic vs common magic society effects",
  ],
  userJob: "understand",
  uniqueValue:
    "A hub framework that starts from five properties of magic and traces their consequences through schooling, work, faith, law, war, status and government, with a rare versus common comparison and a practical audit.",
  relatedIntents: [
    "answer-how-common-should-magic-be-in-a-fantasy-world",
    "answer-magic-creates-social-classes-and-inequality",
    "answer-magic-discovery-origin",
    "answer-magic-affects-politics-and-government",
    "answer-create-magic-system",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The magic-system answer designs magical rules, costs and limits; this hub assumes a system exists and shows how those properties reshape schooling, economy, faith, law, war, status and government.",
    },
    {
      with: "answer-how-common-should-magic-be-in-a-fantasy-world",
      reason:
        "The prevalence answer sets the access and distribution dial that determines how widely magic is available; this hub maps that choice plus cost, reliability, power and detectability across every social domain to link the whole cluster.",
    },
    {
      with: "answer-magic-creates-social-classes-and-inequality",
      reason:
        "The social-classes answer follows magic through dynasties, guilds and household wealth; this hub places that inequality within the wider picture that also covers religion, law, warfare and the state.",
    },
    {
      with: "answer-magic-affects-politics-and-government",
      reason:
        "The politics answer follows magic through courts, succession and state offices; this hub sets the everyday and institutional context that those political pressures grow from.",
    },
    {
      with: "answer-magic-discovery-origin",
      reason:
        "The discovery answer explains how cultures first learned to use magic; this hub picks up where discovery ends and traces what that knowledge does to ongoing social structure.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-does-magic-change-society-in-a-fantasy-world",
  question: "How does magic change society in a fantasy world?",
  kind: "framework",
  shortAnswer:
    "Magic reshapes a society according to five properties: who can use it, what it costs, how reliable it is, how much power it offers, and how easily it can be detected or stopped. When those answers shift, so do schooling, work, faith, law, war, status and government, because every institution must decide whether to train, hire, licence, tax, forbid or counter magical ability.",
  category: "worldbuilding",
  publishedAt: "2026-10-02",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Trace magic through schooling, work, faith, law, war and government from five properties, with a rare versus common comparison.",
  },
};

export default { summary, discovery };
