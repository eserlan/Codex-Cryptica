import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-much-campaign-lore-should-players-be-expected-to-remember.ts reuses this summary.
 */
const discovery = {
  id: "answer-lore-memory-expectations",
  parentCluster: "campaign-notes",
  clusters: ["campaign-memory"],
  primaryIntent:
    "how much campaign lore should players be expected to remember",
  intentAliases: [
    "should players remember campaign lore",
    "players forget dnd lore",
    "how much should rpg players remember",
    "should gm remind players of npcs",
    "player memory vs character memory rpg",
  ],
  uniqueValue:
    "A player-memory-vs-character-memory framework with concrete calibration (what's reasonable to expect vs not), a three-way distinction between normal forgetting, information overload, and genuine disengagement, and a worked memory-test-vs-restatement comparison — a non-adversarial answer to a question that often gets framed as blaming players.",
  relatedIntents: [
    "answer-campaign-memory-hub",
    "answer-session-recap",
    "answer-track-npcs-long-campaign",
    "answer-campaign-notes",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-campaign-memory-hub",
      reason:
        "The hub page covers the GM-facing techniques for aiding memory; this answer covers the separate question of what's a fair expectation of players in the first place, and how to tell normal forgetting from a deeper problem.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-make-npcs-memorable-without-lots-of-prep",
  "how-do-you-run-a-campaign-when-you-only-play-once-a-month",
  "how-do-i-take-useful-rpg-notes-during-play",
  "should-i-share-worldbuilding-notes-with-my-players",
];

const summary: AnswerSummary = {
  slug: "how-much-campaign-lore-should-players-be-expected-to-remember",
  question: "How much campaign lore should players be expected to remember?",
  kind: "framework",
  shortAnswer:
    "Players should reliably remember their current goal and whichever two or three NPCs and factions are active right now, but not a campaign encyclopedia of every name, title, or detail mentioned once. Separate player memory from character memory: if the character would obviously know something, restate it rather than testing whether the player recalls it. Reinforce important information through play — repetition, consistent hooks, recurring symbols — rather than hiding it behind a memory check, and lower your expectations further after a long gap between sessions. Most forgetting is normal and fixable with a quick reminder, not a sign players aren't paying attention.",
  category: "campaign-notes",
  publishedAt: "2026-09-12",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Player memory vs character memory, what's reasonable to expect, and how to tell normal forgetting from overload or disengagement — without blaming players.",
  },
};

export default { summary, discovery, relatedAnswers };
