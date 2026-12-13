import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-campaign-when-you-only-play-once-a-month.ts reuses this summary.
 */
const discovery = {
  id: "answer-monthly-campaign",
  parentCluster: "campaign-notes",
  clusters: ["campaign-memory"],
  primaryIntent: "how do you run a campaign when you only play once a month",
  intentAliases: [
    "monthly dnd campaign tips",
    "play rpg once a month",
    "how to keep campaign momentum between sessions",
    "players forget between sessions",
    "irregular rpg schedule advice",
  ],
  uniqueValue:
    "Structural techniques specific to monthly/infrequent cadence — shorter arcs with real endpoints, one carried objective instead of several open threads — rather than generic scheduling advice, plus a worked weekly-vs-monthly restructuring of the same plot.",
  relatedIntents: [
    "answer-campaign-memory-hub",
    "answer-session-recap",
    "answer-track-npcs-long-campaign",
    "answer-lore-memory-expectations",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-recap",
      reason:
        "The recap answer covers the 60-90 second ritual at the start of any session; this answer covers the broader structural choices (arc length, objective handoff) that a monthly cadence specifically needs, and points to the recap answer for the session-opening piece rather than repeating it.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-much-campaign-lore-should-players-be-expected-to-remember",
  "how-do-you-organise-rpg-campaign-notes",
  "how-long-should-a-ttrpg-session-be",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-campaign-when-you-only-play-once-a-month",
  question: "How do you run a campaign when you only play once a month?",
  kind: "framework",
  shortAnswer:
    "A monthly campaign isn't a weekly campaign played badly — it needs a different information rhythm. Run shorter arcs with a clear session endpoint instead of open-ended threads, end each session with one stated next objective, and open the next one with a short recap focused only on what's active now. Keep a short list of the NPCs, factions, and threads currently in play rather than a long write-up nobody rereads, lean on memorable, recurring hooks instead of dense lore, and freely restate anything the characters would obviously still know. The goal is to make each session self-sufficient rather than dependent on players remembering the last one in detail.",
  category: "campaign-notes",
  publishedAt: "2026-09-12",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A monthly campaign needs a different structure, not more compensating: shorter arcs with real endpoints, one carried objective, and a worked weekly-vs-monthly example.",
  },
};

export default { summary, discovery, relatedAnswers };
