import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-take-useful-rpg-notes-during-play.ts reuses this summary.
 */
const discovery = {
  id: "answer-player-rpg-notes-during-play",
  parentCluster: "campaign-notes",
  clusters: ["campaign-memory"],
  primaryIntent:
    "how to take useful rpg notes during play without missing the session",
  intentAliases: [
    "how to take dnd notes during a session",
    "how to take rpg notes without missing things",
    "what should players write down in dnd",
    "how to keep campaign notes as a player",
    "how to remember npc names in dnd",
    "best way to take notes during an rpg session",
    "player note taking tips tabletop rpg",
  ],
  uniqueValue:
    "A player-facing capture framework that replaces transcription with decision-filtered fragments, a five-symbol shorthand to choose from, a live-notes versus post-session split with a two to five minute recap, and explicit guidance for combat, placeholders, a lightweight index, shared notes and recording as an optional supplement.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-in-person-gm-notes",
    "answer-campaign-notes",
    "answer-track-npcs-long-campaign",
    "answer-session-recap",
    "answer-campaign-memory-hub",
    "answer-unresolved-plot-hooks",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-in-person-gm-notes",
      reason:
        "That page organises GM references and session-facing material at the table and compares paper, tablet and laptop setups; this page is the player-side complement about capturing decisions and clues while staying present, and it does not duplicate the hardware comparison.",
    },
    {
      with: "answer-campaign-notes",
      reason:
        "The campaign-notes answer covers the durable archive across a whole campaign; this answer covers the live capture habit during a session and the short post-session promotion into that archive.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-much-campaign-lore-should-players-be-expected-to-remember",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-i-organise-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-take-useful-rpg-notes-during-play",
  question:
    "How do I take useful RPG notes during play without missing the session?",
  kind: "framework",
  shortAnswer:
    "Do not try to transcribe the session. During play, capture what your future self may need to make decisions, or what your character would care about remembering: names, places, clues, promises and debts, party decisions, unresolved questions and what changed. Use short fragments and a few symbols to keep your eyes on the table, use placeholders when you miss a name, skip detailed notes during combat, then spend around two to five minutes after the session turning those fragments into a compact recap and a handful of lasting entries.",
  category: "campaign-notes",
  publishedAt: "2026-09-28",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A player framework for RPG notes: what to capture, lightweight shorthand, combat and placeholder habits, and a 2 to 5 minute recap workflow.",
  },
};

export default { summary, discovery, relatedAnswers };
