import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-organise-a-dnd-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-dnd-campaign-organisation",
  parentCluster: "campaign-notes",
  primaryIntent:
    "how do i organise a dnd campaign and keep track of npcs factions and quests",
  intentAliases: [
    "how to organize a dnd campaign",
    "dnd campaign organisation for npcs factions and quests",
    "how to organise dnd campaign notes with npcs and factions",
    "dnd campaign management system for quests and locations",
    "d and d campaign tracker for npcs factions quests",
  ],
  uniqueValue:
    "A D&D-specific campaign management model that organises the campaign by things and relationships, separates canon, session history and prep, and pairs connected campaign pages in the Graph with a separately prepared table-ready run sheet.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-campaign-notes",
    "answer-track-npcs-long-campaign",
    "answer-npc-relationships",
    "answer-unresolved-plot-hooks",
    "answer-manage-campaign-timeline",
    "answer-track-faction-turns-between-sessions",
    "solution-campaign-manager",
    "solution-rpg-knowledge-graph",
    "tools-session-prep-builder",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-campaign-notes",
      reason:
        "That page teaches the general three-layer system for any RPG. This page applies it specifically to D&D campaigns through NPCs, factions, quests, locations and the canon versus prep distinction, and recommends a separately prepared session sheet rather than a generic one-page sheet.",
    },
    {
      with: "answer-in-person-gm-notes",
      reason:
        "That page covers the physical and digital setup brought to the table. This page covers how the underlying D&D campaign information is organised across entities, relationships, canon, history and prep, and what deserves tracking in the first place.",
    },
    {
      with: "answer-structure-dnd-campaign",
      reason:
        "This page organises campaign information by entities and relationships so facts stay retrievable; the D&D tier page organises campaign time by level band, with a distinct conflict and possible ending for each tier.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-organise-a-tales-of-the-valiant-campaign",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-prepare-a-dnd-session",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-organise-npc-relationships",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-i-take-useful-rpg-notes-during-play",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "what-should-i-look-for-in-an-rpg-campaign-manager",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "how-do-i-structure-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-organise-a-dnd-campaign",
  question:
    "How do I organise a D&D campaign and keep track of NPCs, factions and quests?",
  kind: "framework",
  shortAnswer:
    "Organise a D&D campaign by things and relationships, not as one long document. Promote an NPC, location, faction, quest or item to its own page when you expect to retrieve or update it independently. Keep world truth, what the party knows, session history and disposable prep distinct; that split keeps abandoned ideas from becoming canon and makes the fact you need during play easier to find.",
  category: "campaign-notes",
  publishedAt: "2026-10-07",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Organise a D&D campaign by things and relationships: linked pages for NPCs, factions, quests and locations, with canon, history and prep kept separate.",
  },
};

export default { summary, discovery, relatedAnswers };
