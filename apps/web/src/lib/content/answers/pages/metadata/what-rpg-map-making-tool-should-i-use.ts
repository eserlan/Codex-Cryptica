import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-map-making-tool-should-i-use.ts reuses this summary.
 */
const discovery = {
  id: "answer-rpg-map-making-tool-chooser",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping"],
  primaryIntent: "what rpg map making tool should i use",
  intentAliases: [
    "best map maker for tabletop rpgs",
    "what map tool should i use for dnd",
    "rpg world map maker",
    "rpg dungeon map maker",
    "rpg hex map tool",
    "map maker for foundry roll20",
    "rpg battle map maker",
    "rpg town map maker",
  ],
  uniqueValue:
    "A task-based chooser that matches map purpose to tool category and representative examples, covering grid, VTT export, control versus automation, and GM versus player-facing needs, with guidance on when not to map.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-build-a-point-crawl",
    "answer-point-crawl-vs-hex-crawl",
    "answer-point-crawl",
    "answer-sandbox-campaign-prep",
    "answer-travel-interesting",
    "generator-world",
    "generator-settlement",
    "generator-dungeon-generator",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-point-crawl-vs-hex-crawl",
      reason:
        "That comparison helps GMs choose between two exploration structures for travel. This chooser covers the broader decision of which map-making tool category fits each job, including world, town, dungeon, hexcrawl, and VTT maps.",
    },
    {
      with: "answer-build-a-point-crawl",
      reason:
        "The point-crawl build guide shows how to construct one regional structure. This tool chooser helps decide whether a hex tool, point-crawl tool, dungeon builder, or illustration app is the right category before any construction begins.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-build-a-point-crawl-for-an-rpg",
  "point-crawl-vs-hex-crawl",
  "what-is-a-point-crawl",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "what-should-an-rpg-settlement-contain",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
  "how-can-i-make-free-custom-maps-for-online-tabletop-rpgs",
];

const summary: AnswerSummary = {
  slug: "what-rpg-map-making-tool-should-i-use",
  question: "What RPG map-making tool should I use?",
  kind: "framework",
  shortAnswer:
    "Do not choose a map maker until you know what the map must communicate at the table. A world map needs fast geography and political layers, a town map needs streets and buildings you can edit, a battle map needs precise grids and walls, and a hexcrawl needs hex control and keyed locations. Name the job first, then pick the category of tool that serves it, and treat individual products as examples rather than ranked winners.",
  category: "worldbuilding",
  publishedAt: "2026-09-28",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Choose an RPG map maker by what the map must do: world, town, dungeon, hexcrawl, or VTT battle map. Compare categories, example tools, and key criteria.",
  },
};

export default { summary, discovery, relatedAnswers };
