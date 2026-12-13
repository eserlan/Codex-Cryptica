import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-portray-a-believable-modern-city-in-an-urban-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-believable-modern-city-urban-rpg",
  parentCluster: "settlement-creation",
  clusters: ["settlement-creation", "npc-creation", "worldbuilding"],
  primaryIntent: "how to portray a believable modern city in an urban rpg",
  intentAliases: [
    "believable contemporary city rpg",
    "how to gm a modern city convincingly",
    "portray ordinary people in vampire the masquerade",
    "urban rpg city portrayal for gms",
    "modern city npc routines rpg",
  ],
  uniqueValue:
    "A low-prep portrayal method for GMs who feel they lack first-hand experience of modern social life: checked research anchors, one neighbourhood heartbeat, a six-line resident scaffold that varies people within class and housing circumstances, and a rainy one-block Vampire example where domain and feeding needs create choices through ordinary routines.",
  userJob: "create",
  relatedIntents: [
    "answer-single-city-campaign",
    "answer-living-fantasy-city",
    "answer-cyberpunk-city-district",
    "answer-npc-relationships",
    "answer-npcs-memorable",
    "answer-run-political-intrigue",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-single-city-campaign",
      reason:
        "That page structures a whole campaign inside one city through districts, a recurring cast, permanent consequences, and layered secrets. This page answers a different worry: how to portray contemporary people, routines, and class differences believably when the GM feels they lack lived experience of them.",
    },
    {
      with: "answer-living-fantasy-city",
      reason:
        "That page makes a fantasy city feel active through daily rhythms, public spaces, competing groups, and persistent change. This page applies a narrower contemporary method covering efficient real-world research, modern services and transport, respectful portrayal of vulnerability, and how vampire domain and feeding pressures disturb ordinary arrangements.",
    },
    {
      with: "answer-cyberpunk-city-district",
      reason:
        "That page builds a cyberpunk district from its economic function, control, exclusion, and infrastructure. This page is system broader and person first: it starts from GM confidence, research limits, and individual residents who can then inhabit any modern district, including a cyberpunk one.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-to-create-a-cyberpunk-city-district",
  "how-do-you-organise-npc-relationships",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
  question: "How do I portray a believable modern city in an urban RPG?",
  kind: "framework",
  shortAnswer:
    "You do not need a wide social circle to portray a believable modern city: start with one neighbourhood, three recurring residents who each have an ordinary routine and an immediate need, and one everyday disagreement, then let checked research supply a few accurate details and let play decide what to expand. Portray people through what they want, what limits them, and how they react, rather than through a class label, job title, or accent, and show the supernatural changing ordinary arrangements instead of replacing them.",
  category: "worldbuilding",
  publishedAt: "2026-10-15",
  labels: ["vampire", "modern"],
  discovery: discovery,
  seo: {
    description:
      "Portray a convincing modern city without living every life in it: one neighbourhood, three residents, checked research, ordinary routines, and vampire pressures.",
  },
};

export default { summary, discovery, relatedAnswers };
