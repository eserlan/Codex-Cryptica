import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-memorable-criminal-factions-and-rival-gangs.ts reuses this summary.
 */
const discovery = {
  id: "answer-memorable-criminal-factions-rival-gangs",
  parentCluster: "faction-creation",
  clusters: ["faction-creation", "heist"],
  primaryIntent:
    "how do you create memorable criminal factions and rival gangs",
  intentAliases: [
    "how to create a criminal faction for an rpg",
    "rival gang design for tabletop rpg",
    "memorable crime syndicate worldbuilding",
    "designing rival gangs for a campaign",
  ],
  userJob: "create",
  uniqueValue:
    "Designs criminal factions around income, a rule they will not break, a leader with a personal want, an internal crack and a forced relationship, with three contrasted original gangs and player-visible hooks.",
  relatedIntents: [
    "answer-criminal-underworld",
    "generator-faction",
    "answer-fantasy-faction",
    "answer-run-factions-sandbox",
    "topic-heists",
    "answer-wanted-levels-heat-tabletop-rpg",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-criminal-underworld",
      reason:
        "That page maps a whole underworld network of demand, territory, intermediaries, debts and outside pressure. This page designs individual gangs (income, limit, leader, internal crack) and the rivalries between them.",
    },
    {
      with: "answer-fantasy-faction",
      reason:
        "That page gives a general six-question framework for any fantasy faction. This page specialises in criminal groups: how they earn, what they refuse to do, how leaders and internal cracks work, and how rival gangs force choices.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page covers running factions that already exist as ongoing pressure in a sandbox. This page covers designing criminal factions and their rivalries before play, including leaders, tensions and hooks.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  question: "How do you create memorable criminal factions and rival gangs?",
  kind: "how-to",
  shortAnswer:
    "Give each criminal faction a distinct way of earning money, one rule it will not break even when breaking it would pay, a leader who wants something personal as well as profitable, a crack inside the group that an outsider can widen, and one relationship with a rival, patron or authority that forces it to choose. Players remember what a gang does differently, what it refuses to do, and what it does to them, far longer than they remember a name, colour or emblem.",
  category: "worldbuilding",
  publishedAt: "2026-12-09",
  labels: ["modern"],
  discovery: discovery,
  seo: {
    description:
      "Create criminal factions and rival gangs from income, limits, leaders, internal cracks and rivalries, with three contrasted original examples and table-ready hooks.",
  },
};

export default { summary, discovery, relatedAnswers };
