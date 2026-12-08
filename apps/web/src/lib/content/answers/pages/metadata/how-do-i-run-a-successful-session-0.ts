import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-successful-session-0.ts reuses this summary.
 */
const discovery = {
  id: "answer-session-zero",
  parentCluster: "session-prep",
  primaryIntent: "how to run an rpg session 0",
  intentAliases: [
    "how do i run a successful session 0",
    "session zero checklist",
    "what to cover in session 0",
    "rpg session 0 questions",
    "dnd session zero guide",
    "gm session 0 checklist",
  ],
  uniqueValue:
    "An eight-point coverage framework plus a table-agnostic take on boundary-setting (goal, not one mandatory methodology), a worked Session 0 output, and how those decisions become reusable campaign entities instead of a one-off note.",
  relatedIntents: [
    "answer-campaign-notes",
    "answer-npc-relationships",
    "answer-session-prep",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-prep",
      reason:
        "Both share the session-prep cluster and the 'understand' job, but answer different questions: how much to prepare for an ongoing session versus how to structure the one conversation that happens before a campaign starts at all. Neither is a rephrasing of the other's intent.",
    },
    {
      with: "answer-run-scene-multiple-npcs",
      reason:
        "Both sit in the session-prep cluster, but session zero addresses campaign alignment before play begins, while the multiple-NPC answer provides mid-session GM techniques for running crowded social encounters.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-successful-session-0",
  question: "How do I run a successful Session 0?",
  kind: "framework",
  shortAnswer:
    "A good Session 0 aligns the group on what kind of game they're actually playing, sets boundaries and expectations before anyone's invested in a bad assumption, and gives the characters concrete reasons to be in a party together. It isn't paperwork; done well, it produces the campaign's first real material: the premise, the party's connections, and the first hook, rather than a form everyone fills in and forgets.",
  category: "getting-started",
  publishedAt: "2026-08-31",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A practical, system-neutral Session 0 framework: eight things to cover, a table-agnostic approach to boundaries, a worked example and a usable agenda.",
  },
};

export default { summary, discovery };
