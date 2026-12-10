import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-journalist-or-media-character-in-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-journalist-media-character-rpg",
  parentCluster: "specialist-characters",
  primaryIntent: "how to run a journalist character in an rpg campaign",
  intentAliases: [
    "how do i make a journalist character matter in an rpg",
    "how to gm a reporter character",
    "how to make the media role useful in cyberpunk red",
    "journalism in an rpg campaign",
    "how to run a cyberpunk red media character",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A cross-genre GM framework for making journalism distinct from clue-finding through access, source trust, evidence, publication choices, and audience consequences, with player agency, fair uncertainty, whole-party participation, a worked example, and a prep checklist.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-cyberpunk-party-roles",
    "answer-conspiracy-campaign",
    "answer-run-political-intrigue",
    "answer-investigative-horror-system-selection",
    "answer-run-hackers-netrunners",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives reusable scene structures for any specialist; this answer focuses specifically on journalism's sources, public credibility, publication decisions, and consequences across genres.",
    },
    {
      with: "answer-cyberpunk-party-roles",
      reason:
        "The cyberpunk roles answer briefly situates a journalist among a specific crew; this answer is the detailed, cross-genre guide to reporting, source protection, publication agency, and public influence.",
    },
    {
      with: "answer-conspiracy-campaign",
      reason:
        "The conspiracy answer structures a campaign's underlying truth and evidence trail; this answer addresses the player character's reporting process and the consequences of making findings public.",
    },
    {
      with: "answer-run-political-intrigue",
      reason:
        "The political intrigue answer runs competing faction agendas; this one treats journalism as a specialist role that can change what the public and factions know without replacing faction play.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles page gives brief advice for several archetypes in a faction campaign; this answer details the reporting loop, source safety, publication choices, and public response.",
    },
    {
      with: "answer-investigative-horror-system-selection",
      reason:
        "The investigative horror answer compares systems; this answer offers GM techniques for a journalist PC that can be used with any system or genre.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "The hacker answer keeps digital specialist scenes connected to group action; this answer focuses on source relationships, publication, public credibility, and story consequences.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-give-specialist-characters-spotlight",
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-i-run-hackers-or-netrunners-without-splitting-the-party",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  question:
    "How do I make a journalist or Media character matter in an RPG campaign?",
  kind: "framework",
  shortAnswer:
    "An investigator changes what the party knows. A journalist can also change who else knows it, and what they do next. Build play around access, verification, publication, and reaction; the reporter owns what to publish, while the party helps gather evidence, protect sources, and handle the fallout.",
  category: "running-the-game",
  publishedAt: "2026-09-23",
  labels: ["modern", "cyberpunk"],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Make an RPG journalist matter through sources, credibility, publication choices, audience consequences, and shared party action. Includes a worked example and GM checklist.",
  },
};

export default { summary, discovery, relatedAnswers };
