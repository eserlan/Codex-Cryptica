import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-roleplay-more-engaging.ts reuses this summary.
 */
const discovery = {
  id: "answer-make-roleplay-more-engaging",
  parentCluster: "social-play",
  clusters: ["social-play", "running-the-game"],
  primaryIntent: "how to make roleplay more engaging in a tabletop rpg",
  intentAliases: [
    "how to make roleplay more engaging in dnd",
    "how to run roleplay heavy campaigns",
    "players resolve every conversation with persuasion checks",
    "how to make social encounters interesting",
    "how to transition from dungeon crawls to roleplay heavy sessions",
    "why do my rpg social scenes feel flat",
    "how to make social scenes engaging without extended dialogue",
    "make rpg conversations more engaging for shy players",
  ],
  uniqueValue:
    "A GM-facing framework for social scenes that need a meaningful player choice: situation prep for NPCs, an approach or commitment before a request is resolved, and rolls that can settle the request or adjust terms when the stakes allow.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-player-engagement",
    "answer-run-bard-face-without-sidelining-party",
    "answer-interviewing-npcs-investigation",
    "answer-run-diplomats-nobles-courtiers",
    "answer-run-scene-multiple-npcs",
    "answer-npcs-memorable",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-player-engagement",
      reason:
        "The player engagement answer reframes lore attention as a mechanism of choices and callbacks; this answer applies that principle specifically to social scenes, diagnosing flat versus short roleplay and structuring NPC wants, friction, and dice support.",
    },
    {
      with: "answer-run-bard-face-without-sidelining-party",
      reason:
        "The bard and face answer keeps the specialist central while sharing promises with the group; this answer covers scene design for any social encounter so the conversation contains meaningful alternatives regardless of which PC speaks.",
    },
    {
      with: "answer-interviewing-npcs-investigation",
      reason:
        "The investigation interview answer separates observations, interpretations, and omissions to handle fragile clues; this answer structures negotiations around competing goals, trade-offs, and terms that change resources or relationships.",
    },
    {
      with: "answer-players-discussing-plans-front-npcs",
      reason:
        "That answer establishes whether player discussion counts as character speech and what an NPC can perceive; this answer structures social scenes around meaningful choices, NPC wants, and boundaries.",
    },
    {
      with: "answer-run-diplomats-nobles-courtiers",
      reason:
        "The diplomat answer focuses on status, authority, and durable formal commitments; this answer addresses everyday social scenes and duration judgement, showing when a brief exchange is the right outcome.",
    },
    {
      with: "answer-run-scene-multiple-npcs",
      reason:
        "The multi-NPC answer prevents the GM talking to themself by breaking large gatherings into sub-scenes; this answer prevents flat one-roll conversations by giving a single NPC situation with visible stakes and alternatives.",
    },
    {
      with: "answer-npcs-memorable",
      reason:
        "The memorable NPC answer builds instant surface cues and hooks; this answer builds the situation around an NPC, using wants, resistance, and boundaries to create decisions rather than character colour.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-organise-npc-relationships",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  "how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies",
  "how-do-i-encourage-party-bonding-during-downtime",
  "how-do-i-handle-players-discussing-plans-in-front-of-npcs",
];

const summary: AnswerSummary = {
  slug: "how-do-i-make-roleplay-more-engaging",
  question: "How do I make roleplay more engaging in a tabletop RPG?",
  kind: "framework",
  shortAnswer:
    "Make social scenes engaging by giving players an approach or commitment to choose before resolving the request. One roll can settle it; continue only while meaningful decisions remain. Give important NPCs a want, a reason to hesitate, something useful they know, and a boundary they will not cross, then let the players choose how to engage with those pressures and let the dice support the fiction when the outcome is genuinely uncertain.",
  category: "running-the-game",
  publishedAt: "2026-10-11",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Make roleplay more engaging by giving players meaningful choices: prepare an NPC situation, invite an approach or commitment, and use one roll when the rules call for it.",
  },
};

export default { summary, discovery, relatedAnswers };
