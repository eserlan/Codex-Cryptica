import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery.ts reuses this summary.
 */
const discovery = {
  id: "answer-handle-divination-magic-without-solving-every-mystery",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "adventure-mapping"],
  primaryIntent:
    "how to handle divination magic without letting one character solve every mystery",
  intentAliases: [
    "how to run divination spells without breaking mysteries",
    "how to stop commune speak with dead scrying from solving the plot",
    "divination magic mystery tabletop rpg",
    "how to adjudicate divination in dnd mysteries",
    "handling prophecy and zone of truth in investigations",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A fantasy specialist-role framework for information magic that honours each effect's guarantees, lets a spell settle a mystery when it can, and returns remaining decisions to the group, with a reusable adjudication template and temple murder example.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-run-investigator-without-sidelining-party",
    "answer-run-mystery-without-railroading",
    "answer-investigative-horror-system-selection",
    "answer-conspiracy-campaign",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives general scene structures for any specialist; this answer applies that goal to information magic and mystery structure, with spell-scope and source-perspective guidance.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "The investigator answer distributes clue discovery and interpretation across the party; this answer focuses on information effects, their different guarantees, and the actions that may remain after a result.",
    },
    {
      with: "answer-run-mystery-without-railroading",
      reason:
        "The mystery answer builds resilient clue networks and active culprit timelines; this answer focuses on adjudicating information effects and accepting decisive answers without requiring every mystery to remain open.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  question:
    "How do I handle divination magic without letting one character solve every mystery?",
  kind: "framework",
  shortAnswer:
    "Let information magic answer the question it was asked, then let the players decide what to do with the result. Give them exactly the information quality the effect guarantees: do not weaken a guaranteed result or upgrade a limited effect into guaranteed truth. A spell may settle a small mystery outright; the larger situation can still leave meaningful choices about access, persuasion, timing, trust, rescue, or consequence.",
  category: "running-the-game",
  publishedAt: "2026-10-05",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Adjudicate information magic by its actual guarantees, keep consequences grounded in rules and fiction, and let strong answers lead to meaningful choices.",
  },
};

export default { summary, discovery };
