import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-track-faction-turns-between-rpg-sessions.ts reuses this summary.
 */
const discovery = {
  id: "answer-track-faction-turns-between-sessions",
  parentCluster: "faction-creation",
  primaryIntent: "how to track faction turns between sessions",
  intentAliases: [
    "track faction turns between rpg sessions",
    "how to resolve faction turns between sessions",
    "between session faction turn tracker",
    "tabletop rpg faction turn system",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A five-step between-session faction turn framework (intent, action, outcome, consequence, history) for resolving off-screen organisation activity and updating the campaign timeline without spreadsheet bloat.",
  relatedIntents: [
    "answer-run-factions-sandbox",
    "answer-fantasy-faction",
    "answer-manage-campaign-timeline",
    "generator-faction",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page establishes the core four-part faction concept (goal, resource, rival, scheduled move) and how to run factions under sandbox pressure. This page provides the concrete five-step downtime procedure (intent, action, outcome, consequence, history) for resolving off-screen faction clashes and updating the campaign timeline and relationship graph.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-you-organise-npc-relationships",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-i-build-a-believable-constitutional-crisis-or-coup",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "what-should-players-be-able-to-upgrade-in-an-rpg-base",
  "how-much-of-the-plot-should-a-dm-prepare",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-track-faction-turns-between-rpg-sessions",
  question: "How do you track faction turns between RPG sessions?",
  kind: "framework",
  shortAnswer:
    "A faction turn should answer one question: what changed in the world while the players were busy elsewhere? Track it with a five-step record for each active organisation: define its immediate intent, choose one action against a specific target, resolve the outcome, surface a visible consequence in the game world, and log the change on your campaign timeline. Limiting each organisation to one action per downtime cycle keeps that answer clear without turning prep into spreadsheet bookkeeping.",
  category: "campaign-notes",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Track between-session faction turns with a five-step framework: intent, action, outcome, consequence, and history, without spreadsheet bloat.",
  },
};

export default { summary, discovery, relatedAnswers };
