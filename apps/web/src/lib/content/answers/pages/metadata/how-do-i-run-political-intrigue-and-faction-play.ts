import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-political-intrigue-and-faction-play.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-political-intrigue",
  parentCluster: "faction-creation",
  clusters: ["faction-creation"],
  primaryIntent:
    "how to run political intrigue and faction play in a tabletop rpg",
  intentAliases: [
    "how to run political intrigue in dnd",
    "how to make faction play interesting",
    "how to run court intrigue",
    "how to create political tension in a campaign",
    "how to make rpg politics feel dynamic",
    "how to create intrigue without confusing players",
  ],
  uniqueValue:
    "A system-neutral table workflow for political campaigns: incompatible factions with pressures, leverage that creates choices, uneven information, factions that act without the party, and a reusable prep worksheet.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-political-intrigue-system-selection",
    "answer-fantasy-faction",
    "answer-run-factions-sandbox",
    "answer-track-faction-turns-between-sessions",
    "answer-conspiracy-campaign",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-constitutional-crisis-or-coup",
      reason:
        "That page is setting-facing and designs the institutional fault lines behind a political crisis; this one is table-facing and covers running factions, leverage and scenes in play.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page runs factions as sandbox pressure with goals, resources and rivals; this one covers intrigue-specific craft such as leverage, uneven information, decision scenes and keeping the web legible.",
    },
    {
      with: "answer-track-faction-turns-between-sessions",
      reason:
        "That page gives the between-session turn procedure; this one builds the whole political situation the turns resolve, from pressures to consequences.",
    },
    {
      with: "answer-political-intrigue-system-selection",
      reason:
        "That page helps groups choose a system with political mechanics; this one teaches the table workflow inside any system, including D&D.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "This answer structures campaign-level faction conflicts and political pressure; the roles page explains how different PCs contribute inside those situations without duplicating the campaign framework.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-run-political-intrigue-and-faction-play",
  question: "How do I run political intrigue and faction play in an RPG?",
  kind: "how-to",
  shortAnswer:
    "Start with three to five factions that want incompatible things. Give each one a goal, a pressure forcing it to act now, something it can offer, something it fears, and a next move it will make if nobody interferes. Put the player characters where those interests overlap, let factions keep acting when the party does nothing, and treat information, obligations and leverage as seriously as combat power.",
  category: "running-the-game",
  publishedAt: "2026-09-21",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A system-neutral workflow for political campaigns: incompatible factions, pressures, leverage, uneven information, and a reusable prep worksheet.",
  },
};

export default { summary, discovery };
