import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-character-roles-in-a-political-intrigue-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-character-roles-political-intrigue",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "faction-creation"],
  primaryIntent:
    "how to run common character roles in a political intrigue rpg",
  intentAliases: [
    "political intrigue rpg roles",
    "how to gm political character archetypes",
    "court intrigue character roles",
    "faction campaign character roles",
    "how to run diplomats and spies in an rpg",
    "how to run character roles in a political campaign",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A genre-facing guide to the roles PCs can play in political campaigns, with practical ways to make envoys, courtiers, spies, reporters, faction officers, fixers, and dissidents affect shared scenes. It differs from campaign-level intrigue advice by focusing on player-character contributions, obligations, and role-specific failure modes.",
  relatedIntents: [
    "answer-run-political-intrigue",
    "answer-run-diplomats-nobles-courtiers",
    "answer-run-spies-infiltrators-rpg",
    "answer-journalist-media-character-rpg",
    "answer-specialist-character-spotlight",
    "answer-run-factions-sandbox",
    "answer-political-intrigue-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-political-intrigue",
      reason:
        "The existing answer builds and runs the campaign's faction conflicts; this page explains how PC role archetypes participate in those conflicts through distinct contributions and obligations.",
    },
    {
      with: "answer-run-diplomats-nobles-courtiers",
      reason:
        "The diplomat answer is a deep dive into negotiation, status, and commitments; this page gives concise genre-level guidance for several roles and links to that detailed procedure.",
    },
    {
      with: "answer-run-spies-infiltrators-rpg",
      reason:
        "The spy answer covers covert access and team-supported infiltration in detail; this page situates that role among other political archetypes and focuses on its campaign contribution.",
    },
    {
      with: "answer-journalist-media-character-rpg",
      reason:
        "The journalist answer provides a detailed reporting loop; this page summarises the role's effect on political knowledge and public response within a wider cast of archetypes.",
    },
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The specialist answer gives a system-neutral approach to sharing attention around an expert; this page covers the specific roles and pressures that arise in political campaigns.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "The sandbox answer runs factions as ongoing campaign actors; this page focuses on how player characters with different roles influence political scenes and decisions.",
    },
    {
      with: "answer-political-intrigue-system-selection",
      reason:
        "The system comparison helps groups choose rules for political play; this page gives GM guidance for the character roles in that style of campaign.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "The hacker answer gives a detailed procedure for running digital intrusions; this page covers a cross-system cast of roles in political campaigns, with no deep dive into hacking scenes.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  question: "How do I run common character roles in a political intrigue RPG?",
  kind: "framework",
  shortAnswer:
    "Run political roles through the interests and people they can affect. Give each character a constituency, a source of leverage, a commitment that could cost them, and a way their actions change the choices facing the group. A diplomat can negotiate terms, a spy can expose a vulnerability, and a dissident can build support, but none should settle the conflict alone. Let every role create an opening or pressure the rest of the party can act on.",
  category: "running-the-game",
  publishedAt: "2026-09-24",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run political RPG roles through shared decisions. Give diplomats, spies, journalists, faction leaders, and dissidents meaningful leverage and obligations.",
  },
};

export default { summary, discovery, relatedAnswers };
