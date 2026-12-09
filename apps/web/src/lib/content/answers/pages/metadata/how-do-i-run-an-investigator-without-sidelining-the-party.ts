import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-an-investigator-without-sidelining-the-party.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-investigator-without-sidelining-party",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "adventure-mapping"],
  primaryIntent:
    "how to run an investigator character without sidelining the party in an rpg",
  intentAliases: [
    "how to make a detective character feel useful in an rpg",
    "how to run an investigator without making other players irrelevant",
    "how to stop one character solving every rpg mystery",
    "how to share clues across an rpg party",
    "how to run a clue specialist in a tabletop rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Shows how to preserve investigator competence while sharing clue access, interpretation, and decisions across the party. It focuses on the investigator's role and clue distribution, distinct from general mystery structure or broad specialist spotlight advice.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-run-mystery-without-railroading",
    "answer-investigative-horror-system-selection",
    "answer-run-spies-infiltrators-rpg",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-diplomats-nobles-courtiers",
      reason:
        "Both answers give system-agnostic guidance for a specialist PC, but the diplomat answer structures negotiation, status, and durable agreements while this answer structures clue discovery, interpretation, and shared decisions in investigations.",
    },
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The specialist spotlight answer covers scene structures for any expert role; this answer focuses on clue access, inference, and decision-making around an investigator character.",
    },
    {
      with: "answer-run-bard-face-without-sidelining-party",
      reason:
        "Both answers keep a specialist character central without sidelining the party; the bard and face answer structures social access, negotiation and shared promises, while this answer focuses on clue discovery, interpretation and shared decisions in mysteries.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "The mystery answer covers resilient scenario structure and clue redundancy; this answer focuses on sharing investigative work among PCs while keeping a detective character competent.",
    },
    {
      with: "answer-investigative-horror-system-selection",
      reason:
        "The system-selection page compares games for investigative horror; this answer provides system-agnostic advice for running an investigator as one member of a party.",
    },
    {
      with: "answer-run-spies-infiltrators-rpg",
      reason:
        "The infiltrator answer structures covert access and operations; this answer focuses on clue discovery and interpretation by investigator characters across mystery genres.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "The hacker answer connects digital intrusion to physical security pressure; this answer covers clue discovery and interpretation across investigative roles and genres.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "Both pages preserve a specialist's competence while keeping the party involved; this one covers evidence and interpretation, while the rogue and scout guide covers physical reconnaissance, stealth, and hazards.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-run-a-mystery-without-railroading",
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  "how-do-i-write-a-good-call-of-cthulhu-one-shot",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-you-handle-players-reaching-the-wrong-conclusion-in-an-rpg-mystery",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-an-investigator-without-sidelining-the-party",
  question:
    "How do I run an investigator or detective without making other PCs irrelevant?",
  kind: "framework",
  shortAnswer:
    "Let the investigator reduce uncertainty; let the party decide what to do with what they learn. The investigator can excel at finding evidence and noticing what it suggests without owning the group's interpretation or next move. Give the party multiple routes to necessary conclusions, and let failed rolls change the information's quality, cost, timing, or safety rather than stop the investigation.",
  category: "running-the-game",
  publishedAt: "2026-09-24",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Keep detective characters brilliant without making other PCs irrelevant. Share clues, interpretation, and choices while failures change the case instead of stopping it.",
  },
};

export default { summary, discovery, relatedAnswers };
