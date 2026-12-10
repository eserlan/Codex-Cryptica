import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-should-players-be-able-to-upgrade-in-an-rpg-base.ts reuses this summary.
 */
const discovery = {
  id: "answer-base-upgrade-ideas",
  parentCluster: "base-building",
  clusters: ["base-building", "session-prep"],
  primaryIntent: "what should players be able to upgrade in an rpg base",
  intentAliases: [
    "rpg base upgrade ideas",
    "stronghold upgrade ideas",
    "settlement upgrades for rpg",
    "what can players build in their base",
    "ttrpg headquarters upgrades",
    "spaceship upgrade ideas for rpg campaign",
    "player stronghold facilities",
  ],
  uniqueValue:
    "A system-neutral upgrade framework for player bases: seven upgrade categories, a five-question design test, a comparison of progression models, cross-genre examples, and fixes for passive-bonus and micromanagement traps.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-make-player-base-matter",
    "answer-base-building-system-selection",
    "answer-settlement-contents",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-make-player-base-matter",
      reason:
        "That page covers how a base earns a lasting role in the campaign as a whole; this one focuses narrowly on designing the upgrade options and how players earn them.",
    },
    {
      with: "answer-base-building-system-selection",
      reason:
        "That page helps a group choose a system with base-building rules; this one helps a GM design upgrade options in any system.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  "what-ttrpgs-let-you-build-and-upgrade-a-base",
  "what-should-an-rpg-settlement-contain",
  "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  "what-kind-of-ship-should-a-pirate-crew-start-with",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-i-run-a-campaign-where-the-players-own-a-business",
];

const summary: AnswerSummary = {
  slug: "what-should-players-be-able-to-upgrade-in-an-rpg-base",
  question: "What should players be able to upgrade in an RPG base?",
  kind: "framework",
  shortAnswer:
    "Let players upgrade the parts of a base that change what they can attempt, who they deal with, or what they can protect: capabilities, defences, reach, people and services, standing, supplies and information. A forge, hidden dock or sensor array earns its place when it opens new actions, changes future choices or creates relationships. Costs and complications can add play, but they need not come with every upgrade. A passive bonus can help, but works best alongside a visible capability or choice. Offer fewer, larger choices with more than one good path.",
  category: "session-prep",
  publishedAt: "2026-09-25",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Upgrade ideas for strongholds, settlements, lairs and ships, sorted into seven categories, with a five-question design test, progression models and traps to avoid.",
  },
};

export default { summary, discovery, relatedAnswers };
