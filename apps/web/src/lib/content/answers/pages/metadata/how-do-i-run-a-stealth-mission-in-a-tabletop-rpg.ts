import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-stealth-mission-in-a-tabletop-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-stealth-mission-in-tabletop-rpg",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "adventure-design"],
  primaryIntent: "how to run a stealth mission in a tabletop rpg",
  intentAliases: [
    "how to run stealth checks in a tabletop rpg",
    "single stealth check or multiple checks",
    "how many stealth rolls for a stealth mission",
    "how to handle failed stealth checks",
    "stealth mission escalation and suspicion track",
    "how to keep the whole party involved in stealth",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Teaches a zone-based stealth procedure that limits rolls to consequential exposure, uses fiction-first preparation and group resolution, applies an optional four-step suspicion track, and shows fail-forward costs that reach the town watch rather than rehashing heist planning.",
  relatedIntents: [
    "answer-run-heist-in-tabletop-rpg",
    "answer-run-spies-infiltrators-rpg",
    "answer-run-rogue-scout-without-splitting-party",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "The heist answer structures a full score through casing, engagement, alarms, and escape; this answer focuses on the moment-to-moment resolution of stealth within a mission and when to call for each check.",
    },
    {
      with: "answer-run-spies-infiltrators-rpg",
      reason:
        "The spy answer coordinates an infiltrator and an outside team across a covert operation; this answer covers stealth movement through guarded zones for the whole party and its escalating detection.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "The rogue and scout answer handles brief reconnaissance that returns information to the group; this answer handles a sustained stealth mission where every character needs a role and detection is gradual.",
    },
    {
      with: "answer-recruit-defeated-enemies",
      reason:
        "This answer covers covert movement, detection, and escalating mission risk; the captive-recruitment answer covers an NPC's motives, bargains, and feasible choices when the party approaches danger.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-improvise-npcs-in-dnd",
  "how-do-i-run-secret-doors-in-dnd",
  "how-do-i-run-a-sci-fi-horror-rpg",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
  question: "How do I run a stealth mission in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Plan a stealth mission as a short sequence of security zones where players choose how to approach each change in risk, and call for a roll only when the outcome is uncertain and failure would matter. One group check can cover a coherent crossing while new checks belong to new problems such as a fresh patrol, an exposed courtyard or a riskier plan. Use a light suspicion track to make detection gradual, and let a failed roll create a new choice rather than sounding the whole complex at once.",
  category: "running-the-game",
  publishedAt: "2026-10-14",
  labels: ["heist"],
  discovery: discovery,
  seo: {
    description:
      "Run tense, fair stealth missions with zones, group checks, fiction-first preparation, a light suspicion track, and fail-forward costs that matter beyond the alarm.",
  },
};

export default { summary, discovery, relatedAnswers };
