import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-wanted-levels-heat-tabletop-rpg",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "heist", "solo-rpg"],
  primaryIntent: "how to handle wanted levels and heat in a tabletop rpg",
  intentAliases: [
    "rpg wanted level mechanic",
    "heat mechanic tabletop rpg",
    "how to track police attention in an rpg",
    "crime campaign consequences rpg",
    "wanted stars tabletop rpg",
  ],
  uniqueValue:
    "Provides a system-neutral fictional Heat track with five telegraphed escalation tiers, proportionate triggers, faction reactions, player-led cooling, pacing guidance, and a worked harbour-city example.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-gta-style-campaign-system-selection",
    "answer-run-heist-in-tabletop-rpg",
    "answer-run-factions-sandbox",
    "answer-sandbox-campaign-prep",
    "answer-gta-inspired-tabletop-campaign",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "The heist answer runs one score through casing, alarm states, and getaway; this answer tracks attention and consequences across jobs and districts after the score ends.",
    },
    {
      with: "answer-run-stealth-mission-in-tabletop-rpg",
      reason:
        "The stealth answer resolves gradual detection inside one mission; this answer covers the campaign-level wanted state that detection can leave behind.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "The faction answer gives powers goals and scheduled moves; this answer shows how the watch, rivals, and contacts react as one crew becomes more wanted.",
    },
    {
      with: "answer-gta-inspired-tabletop-campaign",
      reason:
        "The GTA-inspired answer frames a whole crime sandbox with a city, factions, and a job loop, and names heat as one track; this answer is the detailed Heat procedure with tiers, triggers, faction reactions, and cooling prices.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
  "how-do-you-keep-a-solo-rpg-from-feeling-random",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  question: "How do you handle wanted levels and heat in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Track one visible Heat score for the crew in each fictional jurisdiction, rising only when witnesses, evidence, or faction interests give the authorities a reason to act, and falling when the crew spends fictional time, coin, or favours to let attention cool. Tie each level to consequences the players can see in advance, such as extra patrols, closed doors, or a named investigator, so a rising level changes their choices rather than arriving as a surprise punishment. This is a game abstraction for fictional campaigns, not a guide to real behaviour.",
  category: "running-the-game",
  publishedAt: "2026-12-09",
  labels: ["heist", "solo-rpg"],
  discovery: discovery,
  seo: {
    description:
      "Use a visible fictional Heat track with five wanted tiers, clear triggers, faction reactions, cooling choices and pacing for crime campaigns.",
  },
};

export default { summary, discovery, relatedAnswers };
