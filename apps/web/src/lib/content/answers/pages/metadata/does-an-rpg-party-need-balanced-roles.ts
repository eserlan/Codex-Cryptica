import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../does-an-rpg-party-need-balanced-roles.ts reuses this summary.
 */
const discovery = {
  id: "answer-balanced-party-roles",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "session-prep"],
  primaryIntent: "does an rpg party need balanced roles",
  intentAliases: [
    "does an rpg party need balanced roles",
    "unbalanced rpg party what to do",
    "rpg party with no healer",
    "rpg party with no tank",
    "all spellcasters party",
    "rpg party composition advice",
    "what if my rpg party has no fighter",
    "how to gm a party with missing roles",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A system-neutral capability audit for judging party composition without requiring tank, healer and damage roles, with situation design that keeps strengths and gaps meaningful and three worked examples in fantasy, science fiction and investigative horror.",
  relatedIntents: [
    "answer-party-cohesion",
    "answer-specialist-character-spotlight",
    "answer-fantasy-character-roles",
    "answer-sci-fi-character-roles",
    "answer-character-roles-investigative-horror",
    "answer-encounter-balance",
    "answer-session-zero",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-party-cohesion",
      reason:
        "The party cohesion answer covers shared stakes, cooperation and group decisions during play. This answer covers whether the party capabilities match the system and campaign, and how to design situations around missing or overlapping capabilities.",
    },
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The specialist spotlight answer covers sharing attention when one character dominates a scene. This answer covers the wider composition question, including parties where several characters share a strength or a common capability is absent.",
    },
    {
      with: "answer-fantasy-character-roles",
      reason:
        "The fantasy roles answer explains how to run nine fantasy archetypes in shared scenes. This answer asks whether any set of archetypes is required at all, and how to judge the mix across fantasy, science fiction and horror systems.",
    },
    {
      with: "answer-sci-fi-character-roles",
      reason:
        "The science fiction roles answer explains how to run crew functions in shared operations. This answer uses a science fiction example to show how a missing function becomes a hiring and cost decision rather than a requirement to change character.",
    },
    {
      with: "answer-character-roles-investigative-horror",
      reason:
        "The investigative horror roles answer explains how to run seven horror archetypes around clue flow and danger. This answer uses an academic horror party to show when a lack of combat strength suits the intended game instead of breaking it.",
    },
    {
      with: "answer-handle-divination-magic-without-solving-every-mystery",
      reason:
        "The divination answer covers one spellcaster ability that can bypass mystery play. This answer covers the wider party composition question across systems and genres. The audit overlap is the generic word with.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-balance-a-magic-system",
];

const summary: AnswerSummary = {
  slug: "does-an-rpg-party-need-balanced-roles",
  question: "Does an RPG party need balanced roles?",
  kind: "framework",
  shortAnswer:
    "No. A tabletop RPG party does not need a set list of roles such as a frontline fighter, a healer and a damage dealer. What matters is what the characters can actually do together, what your chosen system expects them to handle, and whether the campaign gives their strengths room to matter while their gaps create interesting problems rather than repeated frustration. An unbalanced RPG party, including one with no healer, no tank or all spellcasters, can work well when the Game Master (GM) prepares situations around the party that exists instead of punishing it for not matching a template.",
  category: "running-the-game",
  publishedAt: "2026-10-26",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "An unbalanced RPG party with no healer, no tank or all spellcasters can work. Assess capabilities, adjust situations fairly, and use three genre examples.",
  },
};

export default { summary, discovery, relatedAnswers };
