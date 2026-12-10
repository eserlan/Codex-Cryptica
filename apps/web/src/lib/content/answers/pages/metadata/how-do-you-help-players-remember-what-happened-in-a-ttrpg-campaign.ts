import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-campaign-memory-hub",
  parentCluster: "campaign-notes",
  clusters: ["campaign-memory"],
  primaryIntent:
    "how do you help players remember what happened in a ttrpg campaign",
  intentAliases: [
    "players don't remember campaign",
    "players forget npcs rpg",
    "how to help players remember d&d campaign",
    "rpg campaign recap ideas",
    "players forget what happened last session",
  ],
  uniqueValue:
    "The anchor page for campaign memory: a six-habit framework (session-start recap, now-relevant framing, one hook per NPC, a lightweight reference over a long log, searchable history for long-gap groups, and characters knowing what players forget) with a worked before/after NPC-reintroduction example, in place of the instinct to write a bigger campaign wiki.",
  relatedIntents: [
    "answer-session-recap",
    "answer-npc-relationships",
    "answer-campaign-notes",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-recap",
      reason:
        "This page is the broad campaign-memory framework across an entire campaign's lifespan; the recap page is the narrow, tactical piece of it — the specific 60-90 second ritual delivered at the start of a session.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-much-campaign-lore-should-players-be-expected-to-remember",
  "how-do-you-run-a-campaign-when-you-only-play-once-a-month",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-i-take-useful-rpg-notes-during-play",
  "how-long-should-a-ttrpg-session-be",
  "how-do-i-organise-a-dnd-campaign",
  "should-i-share-worldbuilding-notes-with-my-players",
  "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  question:
    "How do you help players remember what happened in a TTRPG campaign?",
  kind: "framework",
  shortAnswer:
    "Stop treating campaign memory as a reading assignment. Players rarely want to reread five pages of session notes; they ask specific questions — who was this person, which faction were they with, why do we care right now — and campaign memory works when those questions have a fast answer. Recap briefly at the start of every session, keep information tied to what matters this session rather than the whole campaign's history, give recurring NPCs one memorable hook each, keep a lightweight reference instead of a long chronological log, make old material searchable for campaigns with long gaps between sessions, and let characters know things their players have forgotten instead of treating imperfect memory as a test.",
  category: "campaign-notes",
  publishedAt: "2026-09-12",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A six-habit framework for campaign memory that doesn't rely on a wiki nobody rereads: recaps, now-relevant framing, memorable NPC hooks, and a lightweight reference.",
  },
};

export default { summary, discovery, relatedAnswers };
