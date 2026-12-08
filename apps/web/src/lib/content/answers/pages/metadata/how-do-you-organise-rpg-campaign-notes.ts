import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-organise-rpg-campaign-notes.ts reuses this summary.
 */
const discovery = {
  id: "answer-campaign-notes",
  parentCluster: "campaign-notes",
  primaryIntent: "how do you organise rpg campaign notes",
  intentAliases: [
    "how to organize dnd campaign notes",
    "best way to structure gm notes",
  ],
  uniqueValue:
    "A three-layer structure (entities, session logs, disposable prep) plus the post-session pass that keeps it true. Technique, not product.",
  relatedIntents: ["solution-campaign-manager"],
  acknowledgedOverlap: [
    {
      with: "solution-campaign-manager",
      reason:
        "The answer teaches a note structure that works in any tool; the solution page documents what Codex does. Different jobs (understand versus evaluate) on one subject.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-organise-rpg-campaign-notes",
  question: "How do you organise RPG campaign notes?",
  kind: "how-to",
  shortAnswer:
    'Separate your notes by how long they stay true, not by session. Keep one durable page per thing that exists in the world (a person, a place, a faction, an item) and let session logs be a dated stream that points at those pages. Everything a campaign needs to recall later is an answer to "what do I know about X?", and a per-session diary is the one structure that cannot answer it.',
  category: "campaign-notes",
  publishedAt: "2026-08-30",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Split notes into durable entity pages, dated session logs and disposable prep, then link rather than file. A practical structure and a ten-minute post-session pass.",
  },
};

export default { summary, discovery };
