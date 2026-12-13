import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-organise-a-tales-of-the-valiant-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-organise-tales-of-the-valiant-campaign",
  parentCluster: "campaign-notes",
  clusters: ["campaign-notes", "system-guides"],
  primaryIntent: "how to organise a tales of the valiant campaign",
  intentAliases: [
    "how do i organise a tales of the valiant campaign",
    "organising a tov campaign",
    "running tales of the valiant tips",
    "tales of the valiant campaign prep",
    "black flag roleplaying campaign notes",
  ],
  uniqueValue:
    "A practical ToV campaign structure that connects character details and open threads with session journals, run sheets and accurately labelled rules tracking.",
  relatedIntents: [
    "for-tales-of-the-valiant",
    "answer-dnd-campaign-organisation",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-organise-a-dnd-campaign",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-organise-a-tales-of-the-valiant-campaign",
  question: "How do I organise a Tales of the Valiant campaign?",
  kind: "framework",
  shortAnswer:
    "Build a campaign hub that links characters, locations, factions and quests; keep events in a session journal, then prepare a one-screen run sheet for the next game. Track ToV rules state alongside that structure: record each character's current Luck, and note whether you use the optional BFRD Doom rule or a house rule. Store conversion choices with the encounters where they apply.",
  category: "campaign-notes",
  publishedAt: "2026-10-16",
  labels: [],
  discovery: {
    ...{ userJob: "understand", acknowledgedOverlap: [] },
    ...discovery,
  },
  seo: {
    description:
      "Organise a Tales of the Valiant campaign with linked character, location, faction and quest notes, a session journal, a focused run sheet and accurate Luck and Doom tracking.",
  },
};

export default { summary, discovery, relatedAnswers };
