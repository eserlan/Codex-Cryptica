import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-improvise-npcs-on-the-spot.ts reuses this summary.
 */
const discovery = {
  id: "answer-npcs-improvise-on-the-spot",
  parentCluster: "npc-creation",
  primaryIntent: "how to improvise npcs on the spot",
  intentAliases: [
    "improvise npcs on the spot",
    "how to make up npcs during a session",
    "quick npc improvisation method",
  ],
  uniqueValue:
    "A fixed five-beat sequence (role, immediate want, attitude, one behaviour, one connection) run live during play, distinct from the memorable-NPC page's prep-time framework for characters written ahead of the session.",
  relatedIntents: ["generator-npc", "answer-npcs-memorable"],
  acknowledgedOverlap: [
    {
      with: "answer-npcs-memorable",
      reason:
        "Both cover fast NPC characterisation, but this page is a live, at-the-table improvisation sequence for unplanned characters, while the memorable-NPC page is a prep-time framework applied before the session.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-organise-npc-relationships",
  "how-many-npcs-does-an-rpg-town-need",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-i-prepare-an-rpg-session-step-by-step",
];

const summary: AnswerSummary = {
  slug: "how-do-you-improvise-npcs-on-the-spot",
  question: "How do you improvise NPCs on the spot?",
  kind: "how-to",
  shortAnswer:
    "Improvise an NPC on the spot by fixing five things in the order the table will notice them: role, immediate want, attitude toward the party, one distinguishing behaviour you can repeat every time they speak, and one connection to something already in the campaign. Say the role out loud first so the scene has a name to react to, then let the rest surface through dialogue instead of description.",
  category: "running-the-game",
  publishedAt: "2026-09-07",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Improvise usable RPG NPCs in seconds with a 5-beat method: role, immediate want, attitude, one distinguishing behaviour, and one campaign connection.",
  },
};

export default { summary, discovery, relatedAnswers };
