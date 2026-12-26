import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-find-a-tabletop-rpg-group-to-play-with.ts reuses this summary.
 */
const discovery = {
  id: "answer-find-rpg-group",
  parentCluster: "group-finding",
  primaryIntent: "find a tabletop rpg group or players to play with",
  intentAliases: [
    "how do i find a dnd group",
    "how to find a ttrpg group",
    "find rpg players near me",
    "find an online rpg group",
    "looking for group tabletop rpg",
    "where to find dnd players",
    "how to join an rpg group",
    "how do i find a tabletop rpg group to play with",
  ],
  uniqueValue:
    "Explains dedicated group finders (including Groupfinder), local offline routes, online communities, a group-fit checklist, and first-contact etiquette without pretending CC finds groups.",
  relatedIntents: [
    "answer-beginner-start",
    "answer-system-selection",
    "answer-session-zero",
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-learn-first",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "what-rpg-system-should-we-try-instead-of-dnd",
  "how-do-i-run-a-successful-session-0",
  "what-do-i-need-to-bring-to-my-first-dnd-game",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
  "how-do-i-enjoy-tabletop-rpgs-again",
];

const summary: AnswerSummary = {
  slug: "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  question: "How do I find a tabletop RPG group to play with?",
  kind: "how-to",
  shortAnswer:
    "Finding a tabletop RPG group comes down to three main routes: using a dedicated group-finding platform with structured filters (for system, schedule, language, and play format), tapping into local offline communities like friendly game stores, conventions, and clubs, or building a table yourself with friends or fellow players. Selecting the right route depends on whether you are looking for an in-person or online game, and taking a few minutes to check group fit and table expectations beforehand makes joining a new group substantially smoother.",
  category: "getting-started",
  publishedAt: "2026-08-31",
  labels: [],
  noindex: true,
  discovery: {
    ...{ clusters: [], userJob: "understand", acknowledgedOverlap: [] },
    ...discovery,
  },
  seo: {
    description:
      "How to find a tabletop RPG or D&D group online or locally: dedicated group finders, local game stores, a fit checklist, and first-contact etiquette.",
  },
};

export default { summary, discovery, relatedAnswers };
