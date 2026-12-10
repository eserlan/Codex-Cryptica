import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-system-should-we-try-instead-of-dnd.ts reuses this summary.
 */
const discovery = {
  id: "answer-system-selection",
  parentCluster: "system-selection",
  primaryIntent:
    "choose a tabletop rpg system based on desired play style or genre when looking beyond dnd",
  intentAliases: [
    "alternatives to dnd",
    "what rpg should i play instead of dnd",
    "tabletop rpg recommendations",
    "games like dnd but different",
    "what rpg system should we try instead of dnd",
  ],
  uniqueValue:
    "A play-style decision framework and systems grouped by user need rather than a popularity-ranked list, deliberately naming no single 'best' D&D alternative.",
  relatedIntents: [
    "for-dungeons-and-dragons",
    "for-pathfinder-2e",
    "for-call-of-cthulhu",
    "for-cyberpunk-red",
    "answer-base-building-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-base-building-system-selection",
      reason:
        "This answer provides a broad play-style and genre chooser; the base-building answer compares specific home-base progression procedures and how much of a campaign they occupy.",
    },
    {
      with: "answer-classless-fantasy-skill-progression",
      reason:
        "This answer gives a broad play-style and genre chooser; the classless fantasy answer evaluates skill-driven advancement, and gritty tone controls for long campaigns.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-should-a-new-dnd-player-learn-first",
  "what-should-i-look-for-in-an-rpg-campaign-manager",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "what-rpg-should-i-play-for-an-over-the-top-space-opera",
  "what-rpg-system-is-good-for-solo-play",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "what-rpg-feels-like-dnd-but-is-simpler",
  "what-rpg-should-i-use-for-tactical-combat",
  "what-rpg-should-i-play-for-investigative-horror",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "what-ttrpgs-let-you-build-and-upgrade-a-base",
  "what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression",
  "how-do-i-enjoy-tabletop-rpgs-again",
];

const summary: AnswerSummary = {
  slug: "what-rpg-system-should-we-try-instead-of-dnd",
  question: "What RPG system should we try instead of D&D?",
  kind: "framework",
  shortAnswer:
    "There's no single best alternative: the right system depends on the kind of play your group actually wants, not on which game is most popular. Start from genre and play style (how tactical, how rules-heavy, how much character-build optimisation, what kind of story structure) rather than a ranked list, and you'll land on something that fits rather than something that's merely well-known. Systems named on this page belong to their respective publishers; mentioning one here isn't an endorsement of Codex Cryptica by that publisher, or the reverse.",
  category: "getting-started",
  publishedAt: "2026-08-31",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Choose by genre and play style, not popularity. A decision framework plus representative systems for tactical fantasy, horror, sci-fi, narrative play and more.",
  },
};

export default { summary, discovery, relatedAnswers };
