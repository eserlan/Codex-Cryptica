import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-handle-players-going-off-script-as-a-gm.ts reuses this summary.
 */
const discovery = {
  id: "answer-players-going-off-script",
  parentCluster: "gm-improvisation",
  primaryIntent: "how to handle players going off script as a gm",
  intentAliases: [
    "players go off script",
    "what to do when players go off the rails",
    "improvising when players ignore your plot",
    "gm improvisation when players deviate from prep",
  ],
  uniqueValue:
    "A live, at-the-table response method for unplanned player direction: reuse existing NPC and faction motivations, reposition prepped sites instead of inventing from scratch, say yes before complicating, and reserve a genuine pause for rules or safety moments rather than every deviation.",
  relatedIntents: [
    "answer-sandbox-campaign-prep",
    "answer-npcs-improvise-on-the-spot",
    "answer-quest-hooks-without-railroading",
    "for-sandbox-campaigns",
    "answer-how-much-rule-of-cool-should-a-dm-allow",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-quest-hooks-without-railroading",
      reason:
        "The quest hooks page covers designing open-ended hooks before the session; this page covers the live, in-the-moment response once the party has already gone somewhere unplanned.",
    },
    {
      with: "answer-how-much-rule-of-cool-should-a-dm-allow",
      reason:
        "This page covers broad narrative direction and repositioning prep when players ignore hooks; the Rule of Cool page focuses specifically on resolving tactical and mechanical stunts without breaking game balance.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-handle-players-going-off-script-as-a-gm",
  question: "How do you handle players going off script as a GM?",
  kind: "how-to",
  shortAnswer:
    "Handle players going off script by treating your prep as a toolbox rather than a route. Identify what the nearest NPC, faction, or site actually wants, reuse that motivation to improvise the new direction, and let the fiction absorb the consequences instead of steering the party back by force. Reserve a hard pause, calling for a short break to think, for the rare moment a rule, a safety concern, or a genuine plot dead end requires it, not for every deviation from your notes.",
  category: "running-the-game",
  publishedAt: "2026-09-09",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Handle players going off script by reusing NPC and faction motivations, repositioning prepped sites, and saying yes before complicating, without railroading them back.",
  },
};

export default { summary, discovery };
