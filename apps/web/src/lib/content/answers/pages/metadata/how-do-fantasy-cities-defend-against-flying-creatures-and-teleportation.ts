import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation.ts reuses this summary.
 */
const discovery = {
  id: "answer-fantasy-city-defence-flight-teleportation",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding", "settlement-creation"],
  primaryIntent:
    "how do fantasy cities defend against flying creatures and teleportation",
  intentAliases: [
    "fantasy city defence against flying mounts",
    "how do fantasy walls work against teleportation",
    "defending a fantasy castle from dragons and teleport",
    "fantasy city aerial defence and anti teleport wards",
    "how to design fantasy fortifications for flying enemies",
  ],
  userJob: "understand",
  uniqueValue:
    "A layered framework for fantasy fortification when walls are bypassed from above or by magic, tying every defence to threat limits, infrastructure priorities, and trade-offs rather than sealed bunkers.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-living-fantasy-city",
    "answer-settlement-contents",
    "answer-large-battle-pcs-in-army",
    "answer-civilisation-strengths-weaknesses",
    "answer-cultures-without-stereotypes",
  ],
  acknowledgedOverlap: [
    {
      with: "resource-castle-floorplans",
      reason:
        "Both serve readers thinking about castles, but this answer explains how a city adapts to aerial and teleport threats while the resource page curates external floorplans and layout references.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "what-should-an-rpg-settlement-contain",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "how-do-i-give-different-civilisations-distinct-strengths-and-weaknesses",
  "how-do-i-make-different-cultures-feel-distinct-without-relying-on-stereotypes",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-does-magic-affect-politics-and-government",
  "how-would-a-realistic-adventurers-guild-work",
  "how-does-magic-change-warfare",
  "how-do-you-design-limitations-for-a-magic-system",
  "how-do-you-find-loopholes-in-a-magic-system",
  "how-do-you-make-a-magic-system-internally-consistent",
];

const summary: AnswerSummary = {
  slug: "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  question:
    "How do fantasy cities defend against flying creatures and teleportation?",
  kind: "framework",
  shortAnswer:
    "Fantasy cities keep their walls because walls still control ordinary movement, trade, taxation, and conventional siege, then add layered defences for the new vectors. Define how common, fast, heavy, and vulnerable your fliers and teleporters are, harden critical infrastructure such as granaries, wells, armouries, and command posts rather than every roof, and treat teleportation as access control through wards, registered arrival points, and compartmented layouts that carry clear costs and trade-offs.",
  category: "worldbuilding",
  publishedAt: "2026-09-30",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Walls still matter, but they are not enough. Define flight and teleport limits, layer aerial and ward defences, and prioritise critical infrastructure.",
  },
};

export default { summary, discovery, relatedAnswers };
