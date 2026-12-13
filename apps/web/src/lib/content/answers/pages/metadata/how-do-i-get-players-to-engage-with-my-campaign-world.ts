import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-get-players-to-engage-with-my-campaign-world.ts reuses this summary.
 */
const discovery = {
  id: "answer-player-engagement",
  parentCluster: "player-engagement",
  primaryIntent: "how to increase player engagement with an rpg campaign",
  intentAliases: [
    "how do i get players to engage with my campaign world",
    "how to get players to roleplay",
    "how to make players care about the world",
    "how to get players invested in the campaign",
    "passive rpg players",
    "players ignore my lore",
  ],
  uniqueValue:
    "Reframes engagement as a mechanism problem, not a content problem: lore becomes interesting once it's a choice, a stake or a callback, and separates roleplaying from in-character performance so quieter players aren't judged as disengaged.",
  acknowledgedOverlap: [
    {
      with: "answer-enjoy-rpgs-again",
      reason:
        "That answer addresses a player's own loss of enjoyment and whether a table fits their tastes; this answer gives the GM ways to make campaign lore matter through player choices, stakes, and callbacks.",
    },
  ],
  relatedIntents: [
    "answer-npc-relationships",
    "answer-campaign-notes",
    "answer-fantasy-faction",
    "answer-session-zero",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-organise-npc-relationships",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-create-a-fantasy-faction",
  "how-do-i-run-a-successful-session-0",
  "what-should-i-look-for-in-an-rpg-campaign-manager",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-you-use-player-backstories-in-an-rpg-campaign-world",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-do-i-improvise-npcs-in-dnd",
  "how-do-i-make-roleplay-more-engaging",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "should-i-share-worldbuilding-notes-with-my-players",
  "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-get-players-to-engage-with-my-campaign-world",
  question: "How do I get players to engage with my campaign world?",
  kind: "framework",
  shortAnswer:
    "Players engage with lore when it does something to their characters, not when it's explained to them. A piece of history becomes interesting the moment it can be wanted, feared, changed, lost or exploited. The fix is rarely 'more worldbuilding' or 'better exposition'; it's turning what already exists into choices, connecting it to what the characters already want, and letting player decisions visibly move it. And roleplaying isn't the same thing as performing dialogue in character: a player making a sharp decision in third person is roleplaying just as much as one doing voices.",
  category: "running-the-game",
  publishedAt: "2026-08-31",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Lore becomes interesting when players can act on it. A framework for turning exposition into choices, plus a before/after example and why roleplaying isn't the same as performing.",
  },
};

export default { summary, discovery, relatedAnswers };
