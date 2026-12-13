import type { DiscoveryEntryInput } from "../schema";

/**
 * `/resources/*`: practical reference pages and reusable worksheets. Distinct
 * from `/answers` (a direct explanatory answer), `/for` (a campaign workflow
 * guide), and `/tools` (interactive AI-assisted builders).
 */
export const resourceEntries: DiscoveryEntryInput[] = [
  {
    id: "resource-castle-floorplans",
    pageKind: "other",
    canonicalPath: "/resources/castle-floorplans",
    primaryIntent: "castle floorplans for rpgs",
    intentAliases: [
      "medieval castle maps",
      "realistic castle layouts",
      "castle floorplans for dnd",
      "how is a castle laid out",
    ],
    userJob: "understand",
    uniqueValue:
      "Curated, editorially annotated links to real castle and palace floor plans hosted elsewhere, with notes on scale and RPG use rather than reproduced imagery.",
    parentCluster: "worldbuilding",
    relatedIntents: [
      "answer-settlement-contents",
      "answer-heist-target-design",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "resource-magic-system-evaluation-worksheet",
    pageKind: "other",
    canonicalPath: "/resources/magic-system-evaluation-worksheet",
    primaryIntent: "magic system evaluation worksheet",
    intentAliases: [
      "magic system self assessment worksheet",
      "magic system audit template",
      "printable magic system checklist",
      "magic system critique worksheet",
    ],
    audience:
      "Fantasy authors, worldbuilders, and TTRPG GMs auditing a magic system draft",
    userJob: "evaluate",
    uniqueValue:
      "Free, offline-capable, copyable Markdown and print-ready self-assessment worksheet across ten evaluation dimensions, supporting N/A verdicts, intended design goals, revision priorities, and a completed original example without any account or AI.",
    parentCluster: "worldbuilding",
    clusters: ["worldbuilding"],
    relatedIntents: [
      "answer-create-magic-system",
      "answer-how-does-magic-change-society-in-a-fantasy-world",
      "answer-how-common-should-magic-be-in-a-fantasy-world",
      "answer-magic-affects-politics-and-government",
    ],
    acknowledgedOverlap: [
      {
        with: "answer-create-magic-system",
        reason:
          "The creation Answer teaches how to build a magic system from scratch; this resource is a reusable, copyable, and printable ten-dimension self-assessment worksheet for auditing an existing draft against its own design goals.",
      },
    ],
    indexable: true,
    status: "live",
  },
];
