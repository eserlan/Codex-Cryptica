import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-should-i-look-for-in-an-rpg-campaign-manager.ts reuses this summary.
 */
const discovery = {
  id: "answer-campaign-manager-criteria",
  parentCluster: "campaign-management",
  primaryIntent:
    "understand the criteria for evaluating rpg campaign management software",
  intentAliases: [
    "what should i look for in an rpg campaign manager",
    "what makes a good rpg campaign manager",
    "campaign manager features for gms",
    "what should a ttrpg campaign manager do",
    "how to choose rpg campaign software",
    "rpg campaign manager checklist",
  ],
  uniqueValue:
    "A tool-agnostic evaluation framework (organisation, relationships, maps, portability, local/cloud trade-offs, customisation, collaboration) prioritised by workflow, before naming any specific product.",
  relatedIntents: ["solution-campaign-manager", "answer-campaign-notes"],
  acknowledgedOverlap: [
    {
      with: "solution-campaign-manager",
      reason:
        "The answer teaches tool-agnostic evaluation criteria for any campaign manager; the solution page evaluates Codex specifically against them. Different jobs (understand versus evaluate) on the same subject, and the answer explicitly names workflows Codex fits less well.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-organise-rpg-campaign-notes",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "how-do-you-keep-track-of-time-in-a-tabletop-campaign",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-i-organise-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "what-should-i-look-for-in-an-rpg-campaign-manager",
  question: "What should I look for in an RPG campaign manager?",
  kind: "framework",
  shortAnswer:
    "There's no single best campaign manager: the right one depends on what kind of game you run and what actually causes you friction. Before comparing named tools, it's worth being clear on the dimensions that matter: how it organises notes and relationships, whether it handles maps or VTT play, how easily data gets in and out, whether it runs locally or requires the cloud, how well it adapts to a system you didn't design it for, and whether it slows you down or speeds you up during an actual session.",
  category: "campaign-notes",
  publishedAt: "2026-08-31",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A neutral evaluation framework for RPG campaign-management software: organisation, relationships, maps, portability, local/cloud trade-offs, customisation and collaboration.",
  },
};

export default { summary, discovery, relatedAnswers };
