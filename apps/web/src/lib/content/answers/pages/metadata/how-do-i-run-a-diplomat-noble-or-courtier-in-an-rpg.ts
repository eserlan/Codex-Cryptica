import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-diplomats-nobles-courtiers",
  parentCluster: "specialist-roles",
  primaryIntent:
    "how to run diplomats nobles and courtiers in an rpg without one social roll deciding everything",
  intentAliases: [
    "how do i make a diplomat useful in an rpg",
    "how to run a noble character in a tabletop rpg",
    "how to make courtier characters matter in a campaign",
    "how to run political negotiations in an rpg",
    "how to make a face character useful without one persuasion roll",
    "how to run a diplomat in a space opera rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A system- and genre-neutral framework for making status, negotiation, and formal authority consequential without letting one social roll end the scene, while giving the whole party ways to change the available deal and tracking promises as campaign state.",
  relatedIntents: [
    "answer-run-political-intrigue",
    "answer-run-factions-sandbox",
    "answer-specialist-character-spotlight",
    "answer-political-intrigue-system-selection",
    "answer-cyberpunk-party-roles",
    "answer-journalist-media-character-rpg",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-political-intrigue",
      reason:
        "The political intrigue answer structures a campaign's factions and ongoing pressures; this answer focuses on the diplomat's negotiation scene, status, authority, party contributions, and durable commitments.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "The sandbox answer tracks faction goals and turns between sessions; this answer handles a character negotiating among those interests in a live scene.",
    },
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives reusable ways to involve the party around any specialist; this answer makes the diplomat central to negotiation while specifying distinct supporting contributions and authority boundaries.",
    },
    {
      with: "answer-political-intrigue-system-selection",
      reason:
        "The system-selection answer helps choose a game for political play; this answer is a GM procedure that works within the chosen system's existing social rules.",
    },
    {
      with: "answer-cyberpunk-party-roles",
      reason:
        "The cyberpunk roles answer briefly identifies what a fixer contributes to a cyberpunk crew; this page focuses on diplomats, nobles, and courtiers across courtly, political, and space-opera campaigns.",
    },
    {
      with: "answer-journalist-media-character-rpg",
      reason:
        "The journalist answer makes public reporting a specialist source of influence; this answer covers negotiated agreements, formal authority, and court or diplomatic access.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "The hacker answer structures a digital intrusion around shared physical stakes; this answer structures a diplomat's negotiation around status, authority, and commitments. Both serve specialist characters, but their scene procedures and campaign roles are distinct.",
    },
    {
      with: "answer-run-spies-infiltrators-rpg",
      reason:
        "The spy answer focuses on covert access, cover, and an outside team's infiltration roles; this answer focuses on formal negotiation, political authority, and durable agreements. Their shared specialist-role framing does not make their user jobs interchangeable.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles page gives brief genre-level guidance for a range of PCs; this answer is the detailed procedure for negotiation, status, authority, and commitments.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-give-specialist-characters-spotlight",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
  "how-do-i-make-roleplay-more-engaging",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  question:
    "How do I make a diplomat, noble or courtier useful in an RPG without relying on one social roll?",
  kind: "framework",
  shortAnswer:
    "Make status change who will hear the character, what they can request, and what commitments they can make, not what everyone must obey. Build negotiations around each side's interests, limits, leverage and costs; let the diplomat lead the exchange while other characters bring evidence, protect people, win support or change the available deal. Record promises and favours as campaign state, then show what they change after the scene.",
  category: "running-the-game",
  publishedAt: "2026-09-24",
  labels: ["fantasy", "sci-fi"],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Make RPG diplomats and courtiers matter through status, leverage, party contributions, and lasting agreements, without letting one social roll end a negotiation.",
  },
};

export default { summary, discovery, relatedAnswers };
