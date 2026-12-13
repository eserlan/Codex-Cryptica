import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-factions-in-a-sandbox-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-factions-sandbox",
  parentCluster: "faction-creation",
  primaryIntent: "how to run factions in a sandbox campaign",
  intentAliases: [
    "running factions in a tabletop campaign",
    "faction pressure sandbox rpg",
    "how to make factions active in a campaign",
  ],
  uniqueValue:
    "A four-part framework (goal, resource, rival, scheduled move) for treating factions as clocks that keep advancing between sessions, with a before/after worked example and a visible-consequence technique.",
  relatedIntents: [
    "answer-fantasy-faction",
    "answer-sandbox-campaign-prep",
    "generator-faction",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-fantasy-faction",
      reason:
        "That page covers designing a faction from scratch (goal, obstacle, recruits, limits, assets, next move). This page assumes a faction already exists and covers running it as ongoing pressure across a sandbox: scheduling its move, surfacing the consequence, and keeping several factions moving in parallel between sessions.",
    },
    {
      with: "answer-track-faction-turns-between-sessions",
      reason:
        "That page provides the concrete five-step downtime procedure (intent, action, outcome, consequence, history) for resolving off-screen faction clashes and updating the campaign timeline. This page covers running factions as continuous active pressure in a sandbox using the goal/resource/rival/scheduled-move concept.",
    },
    {
      with: "answer-rival-captains-navies-pirate-factions-matter",
      reason:
        "That page applies active faction clocks to pirate seas, rival captains, navies, trading companies, and visible port changes. This page gives the broader sandbox framework of goals, resources, rivals, and scheduled moves across any setting.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "This answer tracks factions as ongoing sandbox actors; the political roles page focuses on how PCs with different archetypes influence live political scenes and decisions.",
    },
    {
      with: "answer-gta-inspired-tabletop-campaign",
      reason:
        "This answer gives the general goal, resource, rival, and scheduled-move method for sandbox factions, whereas the GTA-inspired campaign answer uses a three-faction crime triangle where each job shifts turf, heat, and standing.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-organise-npc-relationships",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "is-my-rpg-campaign-idea-good",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
  "how-would-a-realistic-adventurers-guild-work",
  "how-do-i-structure-a-dnd-campaign",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-factions-in-a-sandbox-campaign",
  question: "How do you run factions in a sandbox campaign?",
  kind: "framework",
  shortAnswer:
    "Running factions in a sandbox means giving each one a goal, a resource it defends, a rival it is losing ground to, and a scheduled move it makes whether or not the party is watching, then surfacing that move through a visible consequence the players can react to. Treat every faction as a clock that keeps advancing between sessions rather than a paragraph of static lore, and the sandbox starts to feel like it moves on its own.",
  category: "running-the-game",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A four-part framework for running factions as active pressure in a sandbox: goal, resource, rival, and scheduled move, with a worked before/after example.",
  },
};

export default { summary, discovery, relatedAnswers };
