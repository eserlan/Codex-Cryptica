import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies.ts reuses this summary.
 */
const discovery = {
  id: "answer-recruit-defeated-enemies",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "social-play"],
  primaryIntent:
    "how do i handle players who keep trying to recruit defeated enemies",
  intentAliases: [
    "players keep trying to recruit defeated enemies",
    "how to handle players recruiting captured enemies rpg",
    "surrender is not allegiance npc loyalty",
    "dnd persuasion is not mind control captured enemy",
    "would it be unfair to have a captive betray the party",
    "how to run press-ganged npc captives fairly",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A provisional NPC decision card and a signposted dragon-lair example show how captivity, cooperation, loyalty, and changed convictions can overlap while contract-bound and freedom-seeking captives respond to feasible choices and explicit bargains.",
  relatedIntents: [
    "answer-improvise-npcs-in-dnd",
    "answer-make-roleplay-more-engaging",
    "answer-campaign-threat-without-railroading",
    "answer-npc-tell-us-everything",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-improvise-npcs-in-dnd",
      reason:
        "That answer covers inventing an unexpected NPC in seconds; this answer covers what happens after an enemy is captured, including states of cooperation, social check limits, and fair consequences over later scenes.",
    },
    {
      with: "answer-make-roleplay-more-engaging",
      reason:
        "That answer covers structuring social scenes around a meaningful choice; this answer applies motive and boundary work specifically to captives the party wants to recruit, including contracts, coercion, and telegraphed betrayal risk.",
    },
    {
      with: "answer-run-stealth-mission-in-tabletop-rpg",
      reason:
        "The stealth-mission answer guides covert movement and detection; this answer covers captive motives, bargains, and how an NPC may respond when the party approaches danger.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-improvise-npcs-in-dnd",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
];

const summary: AnswerSummary = {
  slug: "how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies",
  question:
    "How do I handle players who keep trying to recruit defeated enemies?",
  kind: "framework",
  shortAnswer:
    "Surrender is not allegiance. A captive who stops fighting has chosen survival, not loyalty, and a social check does not automatically rewrite their convictions or establish loyalty. Having a captive act on established motives is fair when you have shown the warning signs, given the party a real chance to earn trust or strike a bargain, and let different captives respond in different ways.",
  category: "running-the-game",
  publishedAt: "2026-10-18",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Surrender is not allegiance. Handle captive recruitment fairly: track motives, signal risk, and remember a check does not automatically rewrite convictions or establish loyalty.",
  },
};

export default { summary, discovery, relatedAnswers };
