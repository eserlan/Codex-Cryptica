import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-are-the-classic-must-play-tabletop-rpg-adventures.ts reuses this summary.
 */
const discovery = {
  id: "answer-classic-must-play-adventures",
  parentCluster: "adventure-design",
  clusters: ["adventure-design"],
  primaryIntent: "classic must-play tabletop rpg adventures",
  intentAliases: [
    "best classic rpg adventures",
    "famous tabletop rpg modules",
    "iconic dnd adventures to play",
    "classic adventures every gm should know",
    "must play rpg modules",
    "best published adventures across rpg systems",
  ],
  uniqueValue:
    "Groups nine recognised adventures by experience and commitment across Dungeons and Dragons, Pathfinder, Dungeon Crawl Classics, Call of Cthulhu and Warhammer Fantasy Roleplay, naming the current edition to buy for each and separating historical influence from fit for a group today.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-dungeon-crawl-system-selection",
    "answer-sandbox-campaign-prep",
    "answer-write-one-shot-adventure",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-i-pace-an-rpg-one-shot",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
];

const summary: AnswerSummary = {
  slug: "what-are-the-classic-must-play-tabletop-rpg-adventures",
  question: "What are the classic must-play tabletop RPG adventures?",
  kind: "comparison",
  shortAnswer:
    "There is no single canon that every tabletop group has to play, but a small set of adventures is worth knowing because so many groups still reference them: The Keep on the Borderlands and Tomb of Horrors for early Dungeons and Dragons, Ravenloft for gothic horror, Lost Mine of Phandelver and The Delian Tomb as modern starters, Sailors on the Starless Sea as a funnel, and Masks of Nyarlathotep, The Enemy Within and Rise of the Runelords as long campaigns from different traditions. Treat the list as a menu by experience and time commitment, not as a duty. Some entries are historically influential rather than automatically the best choice for a new group today.",
  category: "getting-started",
  publishedAt: "2026-11-01",
  labels: [],
  discovery: { ...{ acknowledgedOverlap: [] }, ...discovery },
  seo: {
    description:
      "Nine classic RPG adventures across D&D, Pathfinder, DCC, Call of Cthulhu and Warhammer, each with the current edition to buy, grouped by experience and commitment.",
  },
};

export default { summary, discovery, relatedAnswers };
