import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-keep-track-of-npcs-in-a-long-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-track-npcs-long-campaign",
  parentCluster: "campaign-notes",
  clusters: ["campaign-memory"],
  primaryIntent: "how do you keep track of npcs in a long campaign",
  intentAliases: [
    "how to remember npcs across sessions",
    "npc tracking system for rpg campaigns",
    "recurring npc record rpg",
    "how do you keep track of npcs in a campaign",
  ],
  uniqueValue:
    "A five-field minimum NPC record (name/role, want, last seen, status, one open thread) focused on recall across dozens of sessions, distinct from relationship-linking, the general campaign-notes system, and plot-hook lifecycle tracking.",
  relatedIntents: [
    "generator-npc",
    "solution-campaign-manager",
    "answer-campaign-memory-hub",
    "answer-session-recap",
    "answer-campaign-notes",
    "answer-npc-relationships",
    "answer-unresolved-plot-hooks",
    "answer-npcs-memorable",
    "answer-npcs-improvise-on-the-spot",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-campaign-memory-hub",
      reason:
        "The campaign-memory hub covers recap, reference habits, and memory across the whole campaign; this answer is the narrow, NPC-specific record format the hub links out to rather than restates.",
    },
    {
      with: "answer-campaign-notes",
      reason:
        "The campaign-notes answer covers the general entity/session-log/prep system for every kind of note; this answer is the narrower, NPC-specific application: exactly which fields a single NPC record needs to survive a long campaign.",
    },
    {
      with: "answer-npc-relationships",
      reason:
        "The relationships answer owns how to record directed links between NPCs; this answer owns the standing record for a single NPC (want, last seen, status, one open thread) and defers to the relationships answer rather than restating its framework.",
    },
    {
      with: "answer-unresolved-plot-hooks",
      reason:
        "The plot-hooks answer owns the full lifecycle framework for tracked hooks attached to any entity; this answer keeps only a single 'open thread' field per NPC and defers to the plot-hooks answer once an NPC's thread needs that fuller treatment.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-organise-a-tales-of-the-valiant-campaign",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-organise-npc-relationships",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-improvise-npcs-on-the-spot",
  "how-do-you-run-a-campaign-when-you-only-play-once-a-month",
  "how-much-campaign-lore-should-players-be-expected-to-remember",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-i-take-useful-rpg-notes-during-play",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "how-do-you-keep-notes-for-a-solo-rpg-campaign",
  "how-do-i-structure-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  question: "How do you keep track of NPCs in a long campaign?",
  kind: "how-to",
  shortAnswer:
    "Give every NPC who might return a short, standing record: name and role, what they want, where and when the party last saw them, their current status, and one open thread with them. Update it the moment something changes rather than reconstructing it later, and most minor NPCs never need more than that one line. The record's job is to answer 'who is this again?' in five seconds mid-session, not to be a biography.",
  category: "campaign-notes",
  publishedAt: "2026-09-10",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A five-field minimum NPC record for long campaigns: name/role, want, last seen, status, and one open thread. A worked example and when to stop.",
  },
};

export default { summary, discovery, relatedAnswers };
