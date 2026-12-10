import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-rival-captains-navies-and-pirate-factions-matter.ts reuses this summary.
 */
const discovery = {
  id: "answer-rival-captains-navies-pirate-factions-matter",
  parentCluster: "pirates-high-seas",
  clusters: ["pirates-high-seas", "pirate"],
  primaryIntent: "how to make rival captains navies and pirate factions matter",
  intentAliases: [
    "how to make pirate factions matter in a campaign",
    "how to run rival captains in a pirate rpg",
    "pirate faction turns and clocks",
    "how to make navies matter in a pirate campaign",
    "pirate trading company rivalries ttrpg",
    "how to run bounties blockades and letters of marque",
    "reputation consequences pirate campaign between ports",
    "recurring rival captains who evolve",
  ],
  uniqueValue:
    "A six-line faction engine that makes rival captains, navies, companies, and pirate factions change the sea through fiction-driven moves, visible port consequences, and local reputation.",
  relatedIntents: [
    "answer-starter-ship-pirate",
    "answer-run-factions-sandbox",
    "answer-track-faction-turns-between-sessions",
    "answer-fantasy-faction",
    "answer-travel-interesting",
    "generator-faction",
    "generator-settlement",
    "generator-ship-generator",
    "hub-pirate",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page provides the general four-part active faction framework for any sandbox. This page applies that structure to pirate seas, with naval squadrons, trading companies, rival captains, bounties, blockades, letters of marque, and port-control changes that carry between harbours.",
    },
    {
      with: "answer-track-faction-turns-between-sessions",
      reason:
        "That page teaches the five-step procedure for resolving off-screen faction turns and logging them on the timeline. This page uses a lighter 4-step clock and pirate-specific signals (prices, patrols, flags, rumours, reputation) to show how recurring rivals evolve and reshape the map.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-generate-useful-rpg-rumours",
  "what-should-an-rpg-settlement-contain",
  "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
  "how-do-i-create-interesting-islands-and-ports-for-a-pirate-campaign",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
  "how-do-i-run-a-pirate-campaign-focused-on-exploration",
  "what-ttrpg-should-i-play-for-a-pirate-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-make-rival-captains-navies-and-pirate-factions-matter",
  question: "How do I make rival captains, navies, and pirate factions matter?",
  kind: "framework",
  shortAnswer:
    "Give each rival captain, navy, company, or pirate faction a concrete goal, an asset or dependency, and a move that can change the sea around the crew. Review factions at natural breaks in fictional time, often between sessions, and advance only moves that had the time, means, and opportunity to progress. Show the results in prices, patrols, routes, port access, and local reputation; let recurring rivals change their relationship with the crew as well as their plans.",
  category: "worldbuilding",
  publishedAt: "2026-10-02",
  labels: ["pirate"],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Give each rival and faction a goal, asset or dependency, and fiction-driven move; show the result in rumours, prices, patrols, routes, and port access.",
  },
};

export default { summary, discovery, relatedAnswers };
