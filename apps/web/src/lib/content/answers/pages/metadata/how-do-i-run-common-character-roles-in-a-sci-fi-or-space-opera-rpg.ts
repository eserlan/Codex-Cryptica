import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-sci-fi-character-roles",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "sci-fi-space-opera"],
  primaryIntent: "how to run character roles in a sci-fi or space opera rpg",
  intentAliases: [
    "sci-fi rpg roles",
    "space opera character roles",
    "how to gm a pilot rpg",
    "how to run a starship crew",
    "sci-fi character archetypes gm tips",
    "how to run specialist roles in a sci-fi rpg",
    "space opera crew roles guide for gms",
    "how to run a captain or engineer in an rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A genre-entry framework for sci-fi and space-opera specialist functions across crews and expedition teams, with a shared-play technique, pressure and failure mode for each, plus a worked arrival and team prep checklist.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-run-hackers-netrunners",
    "answer-run-diplomats-nobles-courtiers",
    "answer-cyberpunk-party-roles",
    "answer-travel-interesting",
    "answer-create-sci-fi-star-system",
    "answer-starter-ship-sci-fi",
    "answer-make-alien-species-believable",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives reusable scene structures for any specialist across genres; this answer applies those structures to nine sci-fi and space-opera functions across crews and expedition teams, with genre-specific pressures and both planetary-survey and crew-arrival examples.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "This team answer summarises what a systems specialist contributes to a shared sci-fi operation; the hacker answer is the focused procedure for running digital intrusions without leaving the rest of the team idle.",
    },
    {
      with: "answer-run-diplomats-nobles-courtiers",
      reason:
        "This team answer summarises what a diplomat or envoy contributes to shared sci-fi operations; the diplomat answer is the focused procedure for building negotiations around interests and trade-offs.",
    },
    {
      with: "answer-cyberpunk-party-roles",
      reason:
        "The cyberpunk roles page situates specialists inside a shared physical job in a street-level crew; this answer situates specialists across ship operations and planetary expedition teams, with travel and station-scale commitments.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles page covers overlapping archetypes such as diplomat and captain inside faction play; this page covers the same roles as they function inside sci-fi travel, engineering, and survey operations.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "The investigator answer focuses on clue access, interpretation, and shared decisions around a detective character; this page applies shared-scene techniques across sci-fi team roles, including a security specialist, with both starship and planetary-survey examples.",
    },
    {
      with: "answer-character-roles-investigative-horror",
      reason:
        "The investigative horror roles page covers overlapping archetypes such as scientist, diplomat, and hacker inside a shared investigation; this page covers the same functions across sci-fi crew and expedition operations with distinct travel and system pressures.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-run-hackers-or-netrunners-without-splitting-the-party",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-to-create-a-sci-fi-star-system-for-an-rpg",
  "how-do-you-make-an-alien-species-feel-believable",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "does-an-rpg-party-need-balanced-roles",
  "how-do-i-run-a-sci-fi-horror-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  question:
    "How do I run common character roles in a sci-fi or space-opera RPG?",
  kind: "framework",
  shortAnswer:
    "Run each sci-fi specialist by giving their expertise a clear way to change the shared situation, a practical technique that keeps the rest of the team involved, and a pressure that follows the result. Let the pilot shape how the group moves, the engineer decide what stays working under stress, the scientist reduce uncertainty without removing the decision, and the commander choose between competing priorities. Tie physical, digital, social and technical actions to what is happening in the scene so the table plays together rather than through isolated mini-games.",
  category: "running-the-game",
  publishedAt: "2026-09-28",
  labels: ["sci-fi"],
  discovery: discovery,
  seo: {
    description:
      "GM guidance for sci-fi and space-opera crews: pilot, engineer, scientist, diplomat, hacker, captain, scout and medic, with shared-scene techniques and a worked arrival.",
  },
};

export default { summary, discovery, relatedAnswers };
