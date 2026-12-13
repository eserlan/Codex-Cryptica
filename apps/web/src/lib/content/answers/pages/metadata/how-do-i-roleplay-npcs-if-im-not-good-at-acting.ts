import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-roleplay-npcs-if-im-not-good-at-acting.ts reuses this summary.
 */
const discovery = {
  id: "answer-roleplay-npcs-without-acting",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "getting-started"],
  primaryIntent: "how do i roleplay npcs if i am not good at acting",
  intentAliases: [
    "how to roleplay npcs without acting",
    "how to do npc voices without accents",
    "dm not good at acting npc tips",
    "how to switch between npcs as dm",
    "third person roleplay vs first person npc",
    "should i invite guest player to play npcs",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A beginner DM framework that treats third-person narration as full roleplay, separates NPCs with a three-part cue and minimal non-accent signals, and shows the same gatehouse scene in dialogue, cue, and narration forms with an optional prep exercise.",
  relatedIntents: [
    "answer-run-scene-multiple-npcs",
    "answer-make-roleplay-more-engaging",
    "answer-first-time-gm-hub",
    "answer-improvise-npcs-in-dnd",
    "answer-npcs-memorable",
    "answer-npc-tell-us-everything",
    "answer-interviewing-npcs-investigation",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-players-discussing-plans-front-npcs",
      reason:
        "That answer governs whether an NPC may react to the players' table discussion; this answer helps a GM portray and switch between NPCs without relying on acting technique.",
    },
    {
      with: "answer-improvise-npcs-in-dnd",
      reason:
        "That answer gives a six-part sketch for inventing an unexpected NPC and handling Charisma checks; this answer gives a three-part cue and minimal non-accent signals for portraying and switching between planned NPCs without acting talent.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-i-improvise-npcs-in-dnd",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies",
  "how-can-i-practise-being-a-dungeon-master-without-a-group",
  "stop-players-investigating-every-detail",
  "how-do-i-handle-players-discussing-plans-in-front-of-npcs",
];

const summary: AnswerSummary = {
  slug: "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  question: "How do I roleplay NPCs if I'm not good at acting?",
  kind: "framework",
  shortAnswer:
    'You do not need acting talent to roleplay believable NPCs: speaking in third person such as "The guard explains the gate stays shut until sunrise" is full roleplay, not a lesser version of it. Give each NPC a want, an attitude toward the party, and one small behavioural or speech habit, then use simple signals like tempo, word choice, or posture to mark who is speaking and name the speaker when you switch.',
  category: "running-the-game",
  publishedAt: "2026-10-14",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Roleplaying is not voice acting. Use third-person narration, a 3-part NPC cue, and simple non-accent signals to run clear, believable NPCs without impressions.",
  },
};

export default { summary, discovery, relatedAnswers };
