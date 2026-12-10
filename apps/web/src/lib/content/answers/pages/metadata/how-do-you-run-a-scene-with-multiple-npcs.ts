import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-scene-with-multiple-npcs.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-scene-multiple-npcs",
  parentCluster: "session-prep",
  primaryIntent:
    "how do you run a scene with multiple npcs without talking to yourself",
  intentAliases: [
    "how do i roleplay multiple npcs in one scene",
    "how do i run a council scene in an rpg",
    "how do i avoid talking to myself as the gm",
    "how do i introduce several npcs at once",
    "how do i run court politics without overwhelming players",
  ],
  uniqueValue:
    "Provides the camera-and-catalyst framework to run multi-NPC council and court scenes through short friction beats, factual contradiction, and sub-scenes without GM monologues.",
  relatedIntents: ["answer-npc-relationships", "solution-rpg-knowledge-graph"],
  acknowledgedOverlap: [
    {
      with: "answer-session-zero",
      reason:
        "Both sit in the session-prep cluster, but session zero addresses campaign alignment before play begins, while this answer provides mid-session GM techniques for running crowded multi-NPC encounters.",
    },
    {
      with: "answer-session-engagement",
      reason:
        "Both address table engagement during play, but this answer specifically tackles the logistical challenge of running multiple non-player characters in a single scene without GM monologues.",
    },
    {
      with: "answer-large-group-dnd",
      reason:
        "Both sit in the session-prep cluster and touch crowded scenes, but this answer is about running many NPCs at once regardless of party size, while the large-group answer addresses running many players at once regardless of NPC count.",
    },
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "This answer structures scenes around several non-player characters; the specialist-spotlight answer structures scenes around a player character's specialist ability and the rest of the party's choices.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-organise-npc-relationships",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-improvise-npcs-on-the-spot",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-make-interviewing-npcs-interesting-in-an-investigation",
  "how-do-i-handle-players-asking-an-npc-to-tell-us-everything-you-know",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-scene-with-multiple-npcs",
  question:
    "How do you run a scene with multiple NPCs without talking to yourself?",
  kind: "framework",
  shortAnswer:
    "Do not perform a screenplay at the table: player characters must remain the camera and the catalyst for every scene. Keep dialogue between non-player characters to brief, purposeful friction beats of one or two sentences, such as an accusation, an interruption, or a sharp contradiction, then immediately pivot to the party with a direct question or prompt. Give each character one visible want in the room, break large gatherings into discrete conversational sub-scenes, and let the players choose who to approach so discovering relationships becomes active gameplay rather than a private monologue.",
  category: "running-the-game",
  publishedAt: "2026-09-14",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "How to run scenes with multiple NPCs without talking to yourself: the camera-and-catalyst framework, contradiction beats, sub-scenes, and table-ready prep.",
  },
};

export default { summary, discovery, relatedAnswers };
