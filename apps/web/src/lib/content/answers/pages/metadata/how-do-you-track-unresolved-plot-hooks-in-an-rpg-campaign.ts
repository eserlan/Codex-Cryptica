import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-unresolved-plot-hooks",
  parentCluster: "campaign-notes",
  primaryIntent: "how to track unresolved plot hooks in an rpg campaign",
  intentAliases: [
    "how to track plot hooks rpg",
    "tracking open quests ttrpg",
    "manage quest hooks gm",
    "unresolved plot threads campaign",
    "how to manage rpg plot hooks",
  ],
  uniqueValue:
    "A five-attribute living hook framework replacing static quest checklists with anchored entities, a four-stage lifecycle, urgency clocks, and default consequences for player inaction.",
  relatedIntents: [
    "answer-campaign-notes",
    "answer-npc-relationships",
    "for-sandbox-campaigns",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-campaign-notes",
      reason:
        "Campaign notes teaches a broad three-layer document architecture for the whole campaign; plot hooks teaches an operational lifecycle and clock framework specifically for tracking open leads. Different questions on campaign organisation.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-organise-a-tales-of-the-valiant-campaign",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-organise-npc-relationships",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-run-a-mystery-without-railroading",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-to-create-rumours-for-a-fantasy-town",
  "how-do-you-use-player-backstories-in-an-rpg-campaign-world",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-you-recap-a-ttrpg-session",
  "what-rpg-system-is-good-for-solo-play",
  "how-do-i-take-useful-rpg-notes-during-play",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-you-keep-a-solo-rpg-from-feeling-random",
  "how-do-you-keep-notes-for-a-solo-rpg-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  question: "How do you track unresolved plot hooks in an RPG campaign?",
  kind: "framework",
  shortAnswer:
    "Unresolved plot hooks are tracked by treating them as living status states attached to existing campaign entities rather than entries on an endless quest checklist. Record each hook with five lightweight attributes: the origin source, the affected faction or NPC, current lifecycle status (dormant, simmering, active, or rotting), its urgency clock, and the concrete consequence that manifests in the world if the players choose to ignore it.",
  category: "campaign-notes",
  publishedAt: "2026-09-04",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Keep open RPG quest leads and campaign plot threads manageable using a 5-point living framework: source, anchor, lifecycle, urgency, and inaction consequences.",
  },
};

export default { summary, discovery, relatedAnswers };
