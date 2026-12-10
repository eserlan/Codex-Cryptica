import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-heist-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-heist-in-tabletop-rpg",
  parentCluster: "adventure-mapping",
  clusters: ["heist", "adventure-mapping"],
  primaryIntent: "how to run a heist in a tabletop rpg",
  intentAliases: [
    "how to run an rpg heist",
    "dnd 5e heist rules",
    "running a heist tabletop session",
    "rpg heist prep guide",
    "heist structure for game masters",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Provides a four-beat heist running framework using optional flashback opportunities, layered security, a five-state alarm track, and a pressured getaway, with guidance for different rulesets.",
  relatedIntents: [
    "answer-rpg-puzzles",
    "answer-prep-weekly-session-quickly",
    "answer-heist-target-design",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-stealth-mission-in-tabletop-rpg",
      reason:
        "This answer frames the complete score from casing through escape; the stealth mission answer provides a zone-based procedure for resolving movement, group roles, and gradual detection during the mission itself.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "This answer covers the full heist score and its preparation; the rogue and scout guide handles the narrower reconnaissance scene and how its discoveries return decisions to the party.",
    },
    {
      with: "answer-gta-inspired-tabletop-campaign",
      reason:
        "This answer frames a single heist score from casing through getaway, whereas the GTA-inspired campaign answer structures the wider crime sandbox around many jobs, including session zero, city districts, factions, heat, and reputation.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-makes-a-good-heist-target-in-a-tabletop-rpg",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-design-rpg-puzzles-that-do-not-stall-the-game",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "what-makes-a-good-random-encounter",
  "how-do-you-keep-track-of-time-in-a-tabletop-campaign",
  "how-do-you-write-a-one-shot-adventure",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-run-an-open-world-urban-sandbox-campaign",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-heist-in-a-tabletop-rpg",
  question: "How do you run a heist in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Start with a score that gives the crew a target, casing intel, layered security, an escalating alarm track, complications, and a pressured getaway. Use those details to frame choices during play, and let players establish plausible preparations with flashbacks when obstacles arise instead of planning for every possibility in advance.",
  category: "adventure-design",
  publishedAt: "2026-09-04",
  labels: ["cyberpunk", "heist"],
  discovery: discovery,
  seo: {
    description:
      "Run RPG heists with useful casing intel, security rings, optional flashbacks, a five-state alarm track and a getaway that forces new choices.",
  },
};

export default { summary, discovery, relatedAnswers };
