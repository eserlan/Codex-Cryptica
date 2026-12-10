import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-systems-work-best-for-a-gta-style-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-gta-style-campaign-system-selection",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection"],
  primaryIntent: "choose a tabletop rpg system for a gta-style crime campaign",
  intentAliases: [
    "best rpg for a gta style campaign",
    "grand theft auto style tabletop rpg",
    "modern crime rpg systems",
    "tabletop rpg like gta",
    "crime sandbox rpg system",
    "open world crime campaign rpg",
  ],
  uniqueValue:
    "Compares published modern crime, cinematic action, crew and sandbox systems for a GTA-style campaign by direct fit versus adaptation, heat and turf mechanics, campaign length and solo suitability, and states that no official GTA tabletop RPG exists.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-gta-inspired-tabletop-campaign",
    "answer-wanted-levels-heat-tabletop-rpg",
    "answer-investigative-horror-system-selection",
    "answer-political-intrigue-system-selection",
    "answer-run-heist-in-tabletop-rpg",
    "answer-solo-rpg-system-selection",
    "answer-believable-modern-city-urban-rpg",
    "answer-run-chase-in-tabletop-rpg",
    "answer-cyberpunk-party-roles",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-political-intrigue-system-selection",
      reason:
        "Sibling system chooser for political intrigue and faction play; this page owns modern crime and GTA-style campaign system choice and links across rather than repeating the pattern.",
    },
    {
      with: "answer-investigative-horror-system-selection",
      reason:
        "Sibling system chooser for investigative horror; this page owns modern crime, cinematic action and urban sandbox system choice.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "That page teaches GMs to run a single heist score inside a chosen system; this one helps groups choose a system for a whole modern crime campaign.",
    },
    {
      with: "answer-space-opera-system-selection",
      reason:
        "Sibling system chooser for space opera; this page owns modern crime and GTA-style campaign system choice.",
    },
    {
      with: "answer-dungeon-crawl-system-selection",
      reason:
        "Sibling system chooser for fantasy dungeon crawls; this page owns modern crime and GTA-style campaign system choice.",
    },
    {
      with: "answer-solo-rpg-system-selection",
      reason:
        "That page compares dedicated solo engines across genres; this one covers modern crime systems and explains which of them need an external emulator for solo play.",
    },
    {
      with: "answer-gta-inspired-tabletop-campaign",
      reason:
        "The campaign answer builds the city, factions, and job loop; this page compares systems that can support that style of play.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "what-rpg-system-is-good-for-solo-play",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "what-rpg-should-i-play-for-investigative-horror",
];

const summary: AnswerSummary = {
  slug: "what-rpg-systems-work-best-for-a-gta-style-campaign",
  question: "What tabletop RPG systems work best for a GTA-style campaign?",
  kind: "comparison",
  shortAnswer:
    "No official Grand Theft Auto tabletop RPG has been published, so choose by the campaign loop you want. For a present-day criminal crew that gains turf and attracts police attention, Copperhead County adapts the crew, heat and downtime rules of Blades in the Dark to modern crime, and Blades itself works if you reskin its haunted industrial city. For familiar classes, firearms and vehicle rules in a modern city, Everyday Heroes is the direct fit. For cinematic one-shots, Outgunned or Fiasco fit better than a long campaign. Cyberpunk RED and Cities Without Number give you a rich urban sandbox only if the group accepts a near-future setting instead of the present day.",
  category: "getting-started",
  publishedAt: "2026-12-09",
  labels: ["modern", "heist"],
  discovery: discovery,
  seo: {
    description:
      "Compare Copperhead County, Blades in the Dark, Everyday Heroes, Outgunned, Cyberpunk RED, Cities Without Number and Fiasco for a modern crime campaign.",
  },
};

export default { summary, discovery, relatedAnswers };
