import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-hackers-or-netrunners-without-splitting-the-party.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-hackers-netrunners",
  parentCluster: "specialist-roles",
  primaryIntent: "how to run hackers or netrunners without splitting the party",
  intentAliases: [
    "how to gm a netrunner",
    "how to run an rpg hacker",
    "how to keep hacking scenes from sidelining the party",
    "how do other player characters help during a hack",
    "how to run hacking scenes in shadowrun",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Gives GMs a practical procedure for tying a hacker's digital choices to physical access, visible security pressure, and the rest of the crew's actions. It applies across cyberpunk and other genres without prescribing one game's hacking rules.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-cyberpunk-party-roles",
    "answer-run-rogue-scout-without-splitting-party",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives cross-role scene patterns; this one focuses on the hacker's digital objective, security response, and concrete ways the physical crew can affect an intrusion.",
    },
    {
      with: "answer-cyberpunk-party-roles",
      reason:
        "The cyberpunk roles answer gives brief guidance for several archetypes; this answer develops the hacker's scene procedure in depth and keeps it useful beyond cyberpunk games.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "The investigator answer focuses on sharing clue discovery and interpretation; this answer focuses on connecting a hacker's digital intrusion to physical access and security pressure.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles answer gives short guidance for a cross-system cast within political campaigns; this page is a focused procedure for connecting digital hacking scenes to physical crew action.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "The rogue and scout guide covers physical reconnaissance, stealth, and hazards when a scout moves ahead; this page focuses on digital intrusion and the crew's physical actions around it.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-hackers-or-netrunners-without-splitting-the-party",
  question: "How do I run hackers or netrunners without splitting the party?",
  kind: "framework",
  shortAnswer:
    "Run hacking as one thread of the same scene. Give the intrusion a physical objective, a visible source of pressure, and a consequence the crew can see; let the hacker make specialist choices while the others change access, security, or time. Cut between them when the situation changes, then return a solo hack to the group as a decision rather than a private result.",
  category: "running-the-game",
  publishedAt: "2026-09-23",
  labels: ["cyberpunk"],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Keep RPG hacking scenes tied to the physical action with shared pressure, useful non-hacker roles, and a clear endpoint for solo intrusions.",
  },
};

export default { summary, discovery, relatedAnswers };
