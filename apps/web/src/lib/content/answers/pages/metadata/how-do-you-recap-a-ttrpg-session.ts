import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-recap-a-ttrpg-session.ts reuses this summary.
 */
const discovery = {
  id: "answer-session-recap",
  parentCluster: "session-prep",
  clusters: ["campaign-memory"],
  primaryIntent: "how do you recap a ttrpg session",
  intentAliases: [
    "how to recap a d&d session",
    "rpg session recap tips",
    "how long should a campaign recap be",
    "what should be in a ttrpg recap",
    "how to start a session recap",
  ],
  uniqueValue:
    "A five-point 60–90 second recap framework (location, active threat, party goal, relevant NPCs, one consequence), concrete delivery techniques including telling characters what players themselves have forgotten, and a worked concise-vs-overlong comparison, in place of the instinct toward an exhaustive chronological retelling.",
  relatedIntents: [
    "answer-campaign-memory-hub",
    "answer-campaign-notes",
    "answer-session-prep",
    "answer-npc-relationships",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-campaign-memory-hub",
      reason:
        "The campaign-memory hub page is the broad framework across a whole campaign's lifespan; this answer is the narrow, tactical piece of it — the specific ritual delivered at the start of a session.",
    },
    {
      with: "answer-session-prep",
      reason:
        "Session prep covers what the GM readies before the table sits down; this answer covers the recap ritual delivered at the start of the session itself, once play has already begun.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-run-a-campaign-when-you-only-play-once-a-month",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-track-unresolved-plot-hooks-in-an-rpg-campaign",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-much-campaign-lore-should-players-be-expected-to-remember",
  "how-do-i-organise-gm-notes-for-in-person-play",
  "how-do-i-take-useful-rpg-notes-during-play",
  "how-long-should-a-ttrpg-session-be",
  "how-do-i-organise-a-dnd-campaign",
  "should-i-share-worldbuilding-notes-with-my-players",
];

const summary: AnswerSummary = {
  slug: "how-do-you-recap-a-ttrpg-session",
  question: "How do you recap a TTRPG session?",
  kind: "framework",
  shortAnswer:
    "Keep it to roughly 60–90 seconds and include only what the party needs to act in the next few minutes: where they are, one active threat or clock if there is one, the goal they set for themselves last time, one or two NPCs relevant to what's next, and a single concrete consequence carried over from their last choices. Skip anything that isn't coming up tonight, let players add colour without treating their memory as the source of record, and tell characters things they would reasonably know even when the players have forgotten — a recap orients the table for the next scene, it is not a campaign digest or a memory test.",
  category: "running-the-game",
  publishedAt: "2026-09-12",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Keep session recaps to 60-90 seconds: the five things that belong in one, how to deliver it without a memory quiz, and a concise-vs-overlong worked example.",
  },
};

export default { summary, discovery, relatedAnswers };
