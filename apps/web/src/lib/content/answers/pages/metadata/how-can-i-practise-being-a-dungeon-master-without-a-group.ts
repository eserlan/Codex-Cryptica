import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-can-i-practise-being-a-dungeon-master-without-a-group.ts reuses this summary.
 */
const discovery = {
  id: "answer-practise-dm-without-a-group",
  parentCluster: "getting-started",
  clusters: ["first-time-gm"],
  primaryIntent: "how can i practise being a dungeon master without a group",
  intentAliases: [
    "how to practice being a dm without a group",
    "how to practise dming solo",
    "how can i practice dm skills without players",
    "solo dm practice routine",
    "how to rehearse running dnd alone",
    "how to build dm skills without a group",
  ],
  uniqueValue:
    "A solo rehearsal routine for an aspiring DM who has no group yet: the repeatable DM loop taught through a worked sluice-gate scene with a real check calculation, a timeboxed 20-minute practice routine, honest limits on simulated players including AI, and a bridge to a tiny first real session.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-first-time-gm-hub",
    "answer-prepare-dnd-session",
    "answer-roleplay-npcs-without-acting",
    "answer-which-dice-to-roll-in-dnd",
    "answer-what-is-a-solo-rpg-oracle",
    "topic-dnd-beginners",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-first-time-gm-hub",
      reason:
        "That answer is the broad beginner-GM path covering choosing material, Session 0 and preparing a first session for a group that exists; this answer is the narrower pre-group intent, rehearsing DM mechanics and session flow alone before any group is assembled, and it routes overlapping readers there.",
    },
    {
      with: "answer-what-is-a-solo-rpg-oracle",
      reason:
        "That answer defines the solo oracle and how to phrase questions for it; this answer uses an oracle as one optional simulated-player tool inside a DM rehearsal routine and teaches rulings, scene framing and combat bookkeeping.",
    },
    {
      with: "answer-how-do-you-play-a-tabletop-rpg-by-yourself",
      reason:
        "That answer teaches playing an RPG solo as the player for its own sake; this answer rehearses the DM role against simulated player choices so the reader can later run a game for other people.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-gming-for-the-first-time",
  "how-do-i-prepare-a-dnd-session",
  "how-do-i-roleplay-npcs-if-im-not-good-at-acting",
  "which-dice-do-i-roll-in-dnd-and-when",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
  "what-is-a-solo-rpg-oracle",
  "how-do-you-play-a-tabletop-rpg-by-yourself",
  "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
];

const summary: AnswerSummary = {
  slug: "how-can-i-practise-being-a-dungeon-master-without-a-group",
  question: "How can I practise being a Dungeon Master without a group?",
  kind: "how-to",
  shortAnswer:
    "Practise the Dungeon Master's side of the table in short solo drills built around one repeatable loop: describe a situation, ask what a player character does, call for a roll only when the outcome is uncertain and failure would change something, then narrate the consequence and hand the next decision back. Write two or three plausible player choices in advance, run one obstacle, one short non-player character conversation and one combat round against the clock, and finish by noting where you hesitated. That rehearses scene framing, rulings, rule lookups and bookkeeping. It cannot reproduce real players surprising you or the social work of a live table, so treat it as preparation for a tiny first session rather than a replacement for one.",
  category: "getting-started",
  publishedAt: "2026-10-21",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Practise DMing alone with a 20-minute solo routine: frame a scene, rule on one check, run an NPC and one combat round, then move to a tiny first session.",
  },
};

export default { summary, discovery, relatedAnswers };
