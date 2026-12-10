import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-believable-fictional-religion.ts reuses this summary.
 */
const discovery = {
  id: "answer-fictional-religion",
  parentCluster: "gods-and-faith",
  clusters: ["religion", "gods-and-faith"],
  primaryIntent: "how do you create a believable fictional religion",
  intentAliases: [
    "how to write a fictional religion",
    "designing religions for worldbuilding",
  ],
  uniqueValue:
    "Practice before doctrine: one rite, one prohibition, who funds it, what adherents dispute, and why total coherence reads as fake.",
  relatedIntents: [
    "answer-pantheon",
    "answer-gods-vs-demon-lords",
    "answer-overlapping-divine-domains",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-gods-vs-demon-lords",
      reason:
        "Religion covers mortal practice and institutions; the gods and demon lords answer defines the cosmic beings those traditions may worship or bargain with.",
    },
    {
      with: "answer-overlapping-divine-domains",
      reason:
        "Religion design centres on the rites and institutions people practise; the overlapping-domains answer centres on supernatural claims and the conflicts those claims create.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
  "what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
  "can-multiple-gods-share-a-domain",
  "how-do-you-create-a-fictional-language-for-an-rpg",
  "how-do-you-create-a-pantheon",
  "how-do-you-create-a-fantasy-faction",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-does-magic-affect-politics-and-government",
  "how-should-magic-have-been-discovered-in-my-world",
  "how-does-magic-create-social-classes-and-inequality",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-to-keep-character-death-meaningful-with-resurrection",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-believable-fictional-religion",
  question: "How do you create a believable fictional religion?",
  kind: "how-to",
  shortAnswer:
    "Start with what adherents do, and let belief follow from that. A religion becomes believable through practice: the rites people perform, the days they cannot work, who pays for it, the questions it will not permit, because that is how a religion is encountered from outside. Doctrine is the last thing a visitor learns and the first thing most invented religions over-specify.",
  category: "worldbuilding",
  publishedAt: "2026-08-30",
  labels: ["fantasy", "religion"],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Write the practice before the doctrine: one rite, one prohibition, who pays, and what adherents disagree about. A worked example, and why coherence reads as fake.",
  },
};

export default { summary, discovery, relatedAnswers };
