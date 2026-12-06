import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-generate-useful-rpg-rumours.ts reuses this summary.
 */
const discovery = {
  id: "answer-useful-rpg-rumours",
  parentCluster: "quest-design",
  clusters: ["rumour", "quest-design"],
  primaryIntent: "how to generate useful rpg rumours",
  intentAliases: [
    "how do i generate useful rpg rumours",
    "how to generate useful rpg rumors",
    "how to write tabletop rpg rumours",
    "campaign rumours and adventure hooks",
  ],
  uniqueValue:
    "A fixed six-rumour framework that separates four reliable leads, one exaggerated report, and one dangerous misconception, while keeping each line lighter than a quest hook and tied to a named campaign element.",
  relatedIntents: [
    "generator-rumour",
    "answer-create-fantasy-town-rumours",
    "answer-quest-hooks-without-railroading",
    "example-lowmere-rumour-table",
  ],
  acknowledgedOverlap: [
    {
      with: "generator-rumour",
      reason:
        "This page explains how to judge and use a rumour table, while the generator creates six entries for immediate table preparation.",
    },
    {
      with: "answer-create-fantasy-town-rumours",
      reason:
        "The fantasy-town answer focuses on building an information network inside one settlement, while this page defines the broader six-entry RPG rumour pattern across genres and campaigns.",
    },
    {
      with: "answer-quest-hooks-without-railroading",
      reason:
        "The quest-hook answer explains how to offer a playable situation without forcing a plot, while this page keeps overheard information lighter and preserves uncertainty about what is true.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-generate-useful-rpg-rumours",
  question: "How do you generate useful RPG rumours?",
  kind: "framework",
  shortAnswer:
    "Generate useful RPG rumours as a six-entry table: four are essentially true, one exaggerates a real situation, and one is a dangerous misconception. Give every entry a named source, a specific site, NPC, faction, or item to pursue, and a consequence if the party follows, repeats, or ignores it. Keep each rumour lighter than a quest hook so players choose what matters.",
  category: "running-the-game",
  publishedAt: "2026-09-09",
  labels: ["fantasy", "rumour"],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Build useful RPG rumours with four reliable leads, one exaggeration, one dangerous misconception, named sources, and concrete places, people, factions, or items to pursue.",
  },
};

export default { summary, discovery };
