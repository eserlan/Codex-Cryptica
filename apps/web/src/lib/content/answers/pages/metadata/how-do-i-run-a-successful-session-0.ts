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

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-learn-first",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-organise-npc-relationships",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "how-do-you-use-player-backstories-in-an-rpg-campaign-world",
  "how-much-rule-of-cool-should-a-dm-allow",
  "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-get-my-rpg-party-to-work-together",
  "what-do-you-do-with-murder-hobos-in-an-rpg-campaign",
  "how-do-i-start-a-dnd-campaign",
  "which-dice-do-i-roll-in-dnd-and-when",
  "what-do-i-need-to-bring-to-my-first-dnd-game",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "should-i-share-worldbuilding-notes-with-my-players",
  "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
  "does-an-rpg-party-need-balanced-roles",
  "how-to-keep-character-death-meaningful-with-resurrection",
  "how-do-i-plan-a-one-shot-rpg-session",
  "how-do-i-enjoy-tabletop-rpgs-again",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
];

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

export default { summary, discovery, relatedAnswers };
