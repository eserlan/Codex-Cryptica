import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-a-player-base-matter-in-an-rpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-make-player-base-matter",
  parentCluster: "base-building",
  clusters: ["base-building", "session-prep"],
  primaryIntent: "how to make a player base matter in an rpg campaign",
  intentAliases: [
    "how to make a player base interesting",
    "how to run a stronghold in an rpg",
    "make rpg headquarters matter",
    "player base campaign ideas",
    "how to use a settlement in a campaign",
    "how to make a spaceship feel like home in an rpg",
  ],
  uniqueValue:
    "A system-neutral way to make a stronghold, headquarters, settlement or ship feel player-owned: choose its purpose and capabilities, connect people and stakes to player decisions, use a homecoming loop, and match base management to the group's desired campaign weight, with three genre examples and a compact checklist.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-base-building-system-selection",
    "answer-settlement-contents",
    "answer-run-factions-sandbox",
    "answer-track-faction-turns-between-sessions",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-base-building-system-selection",
      reason:
        "That page helps a group choose a system with base-building rules; this one teaches the table technique for making any base matter, whichever system is in use.",
    },
    {
      with: "answer-settlement-contents",
      reason:
        "That page lists what a settlement should contain as a place; this one covers how a party's own base earns a lasting role in the campaign.",
    },
    {
      with: "answer-base-upgrade-ideas",
      reason:
        "That page gives a focused framework for choosing upgrade options; this one covers how a base's purpose, people and homecoming scenes can matter across a campaign.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-i-make-a-player-base-matter-in-an-rpg-campaign",
  question: "How do I make a player base matter in an RPG campaign?",
  kind: "how-to",
  shortAnswer:
    "Use four anchors: a purpose the players choose; capabilities that open options; people and relationships that matter to them; and change and consequences, including improvements, vulnerabilities and the world's reactions. A stronghold, crew headquarters or ship matters when returning gives the players meaningful options, familiar people and visible evidence of what they changed. If it only hands out bonuses, it stays a menu.",
  category: "session-prep",
  publishedAt: "2026-09-25",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Make a stronghold, headquarters or ship feel player-owned with a chosen purpose, useful capabilities, people with stakes, a homecoming loop and a practical checklist.",
  },
};

export default { summary, discovery };
