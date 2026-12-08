import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-give-specialist-characters-spotlight.ts reuses this summary.
 */
const discovery = {
  id: "answer-specialist-character-spotlight",
  parentCluster: "session-prep",
  primaryIntent:
    "how to give specialist characters spotlight without sidelining the party",
  intentAliases: [
    "how to share spotlight with specialist characters in an rpg",
    "how to run specialist characters without splitting the party",
    "how to stop one rpg character dominating a scene with their special ability",
  ],
  uniqueValue:
    "Gives GMs practical scene structures for letting a specialist's expertise matter while other characters keep making consequential choices. It distinguishes a focused spotlight from isolated solo play and includes a cross-genre worked example and preparation checklist.",
  relatedIntents: [
    "answer-session-engagement",
    "answer-party-cohesion",
    "answer-run-hackers-netrunners",
    "answer-large-group-dnd",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-engagement",
      reason:
        "The session-engagement answer covers pacing and shared spotlight across a session; this answer focuses on the scene-design problem created when one character's specialist ability controls access, information, or action.",
    },
    {
      with: "answer-party-cohesion",
      reason:
        "The party-cohesion answer builds shared stakes and cooperation between characters; this answer addresses how to structure scenes around one specialist without leaving the rest of the party waiting.",
    },
    {
      with: "answer-large-group-dnd",
      reason:
        "The large-group answer handles attention and turn pacing for unusually big tables; this answer is for parties of any size where a specialist role creates a scene bottleneck.",
    },
    {
      with: "answer-run-scene-multiple-npcs",
      reason:
        "The multiple-NPCs answer structures scenes around several non-player characters; this answer structures scenes around a player character's specialist ability and the rest of the party's choices.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "This answer gives reusable scene patterns for any specialist; the hacker answer applies that goal to digital intrusions, visible security pressure, and ways the physical crew can affect the hack.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "This answer gives scene patterns for specialists generally; the investigator answer focuses specifically on distributing clues and interpretation while keeping detective expertise meaningful.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles page applies specialist spotlight ideas to a cast of political archetypes and their obligations; this answer provides the general scene-design framework across genres.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "This answer provides general scene structures for specialists; the rogue and scout guide applies them to brief reconnaissance, stealth, traps, and group choices.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-give-specialist-characters-spotlight",
  question:
    "How do I give specialist characters spotlight without sidelining the party?",
  kind: "framework",
  shortAnswer:
    "Spotlight means giving one character a distinctive contribution, not a separate game. Let the specialist use their expertise to change the situation, then give the whole party a meaningful response to that change. Build scenes with shared stakes, intersecting ways to contribute, and decisions that need more than one character's judgement. A brief solo moment can work when it has a clear purpose and returns useful information or a consequential choice to the group.",
  category: "running-the-game",
  publishedAt: "2026-09-23",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Give specialist RPG characters meaningful spotlight without making the party wait. Use shared stakes, parallel objectives, and focused solo scenes.",
  },
};

export default { summary, discovery };
