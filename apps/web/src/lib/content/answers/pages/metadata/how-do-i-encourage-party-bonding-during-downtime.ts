import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-encourage-party-bonding-during-downtime.ts reuses this summary.
 */
const discovery = {
  id: "answer-encourage-party-bonding-downtime",
  parentCluster: "social-play",
  clusters: ["social-play", "running-the-game"],
  primaryIntent:
    "how to encourage party bonding during downtime without forcing roleplay",
  intentAliases: [
    "how to get rpg characters to bond during downtime",
    "party goes home after every mission how to encourage downtime scenes",
    "how to encourage character conversations between adventures",
    "optional downtime scenes without forced roleplay",
    "how to run post mission debrief scenes in an rpg",
  ],
  uniqueValue:
    "An opt-in return-to-town procedure for character bonding that preserves separate homes and player autonomy: check interest first, offer a shared reason and place, use one prompt tied to recent play, and allow montage, third-person summary, or a skip with no penalty.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-party-cohesion",
    "answer-make-player-base-matter",
    "answer-make-roleplay-more-engaging",
    "answer-run-player-owned-business",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-party-cohesion",
      reason:
        "Party cohesion covers shared stakes, group decisions, and cooperation during adventures. This answer covers optional social downtime after missions, including whether the players want such scenes at all.",
    },
    {
      with: "answer-make-player-base-matter",
      reason:
        "The player base answer covers a party-owned place and how it anchors a campaign. This answer uses ordinary shared places without shared housing and focuses on brief, voluntary meetings.",
    },
    {
      with: "answer-make-roleplay-more-engaging",
      reason:
        "The roleplay answer covers making social scenes engaging through choices and NPC situations. This answer covers whether and how to offer post-mission bonding scenes, including montage, summary, and skipping them.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
  "how-do-i-structure-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-encourage-party-bonding-during-downtime",
  question:
    "How do I encourage party bonding during downtime without forcing roleplay?",
  kind: "how-to",
  shortAnswer:
    "Ask the players whether they want more character-to-character time, then offer short, optional ways to meet after a mission: a debrief, a shared meal, a montage, or a quick skip to the next job. Keep separate homes, use a shared place and a prompt tied to recent play, and let anyone pass, summarise in third person, or head home without a penalty.",
  category: "running-the-game",
  publishedAt: "2026-10-20",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Encourage RPG party bonding with an optional 10-minute return-to-town routine: shared reasons to meet, one prompt from recent play, and a real skip option.",
  },
};

export default { summary, discovery, relatedAnswers };
