import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-to-write-an-in-world-newspaper-for-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-in-world-newspaper",
  parentCluster: "player-handouts",
  primaryIntent: "how to write an in world newspaper for an rpg",
  intentAliases: [
    "how to make an rpg newspaper",
    "writing a fictional newspaper for a campaign",
  ],
  userJob: "create",
  uniqueValue:
    "A compact newspaper framework that separates public facts, editorial bias, sourced rumours and GM-only hooks, so a handout can move a session forward.",
  relatedIntents: ["generator-news-sheet-generator"],
  acknowledgedOverlap: [
    {
      with: "answer-immersive-handouts-online-rpg",
      reason:
        "That answer covers when and how to deliver any handout during a remote session, including private reveals and a lasting party record. This answer covers how to write one specific handout, a newspaper, with public facts, editorial bias and sourced rumours.",
    },
    {
      with: "generator-news-sheet-generator",
      reason:
        "The answer explains how to edit a playable handout around campaign truth; the generator drafts a news sheet as a starting artefact.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-you-keep-track-of-time-in-a-tabletop-campaign",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-create-a-fantasy-faction",
  "what-should-an-rpg-settlement-contain",
  "how-to-create-rumours-for-a-fantasy-town",
  "how-do-you-generate-useful-rpg-rumours",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
];

const summary: AnswerSummary = {
  slug: "how-to-write-an-in-world-newspaper-for-an-rpg",
  question: "How do you write an in-world newspaper for an RPG?",
  kind: "framework",
  shortAnswer:
    "Write an in-world RPG newspaper as a playable handout: give it a local headline, two or three public facts, a recognisable editorial voice, one clear bias, a rumour marked by its source, and a hook the players can pursue. Keep the truth behind each item in your GM notes, then connect names, places and dates to the campaign so the paper changes when the world does.",
  category: "campaign-notes",
  publishedAt: "2026-09-05",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Build a playable in-world RPG newspaper with headlines, bias, public facts, sourced rumours and hooks, plus a compact worked issue for your campaign.",
  },
};

export default { summary, discovery, relatedAnswers };
