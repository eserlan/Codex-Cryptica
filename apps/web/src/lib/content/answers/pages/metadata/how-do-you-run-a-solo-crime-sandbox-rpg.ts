import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-solo-crime-sandbox-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-solo-crime-sandbox-rpg",
  parentCluster: "solo-rpg",
  clusters: ["solo-rpg", "heist"],
  primaryIntent: "how to run a solo crime sandbox rpg",
  intentAliases: [
    "solo crime rpg sandbox campaign",
    "how to play a crime sandbox alone",
    "solo criminal sandbox gameplay loop",
    "running a solo underworld campaign",
    "solo heist sandbox with heat and factions",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A job-based solo loop for a fictional crime sandbox: choose a job from a short board, case and run it, advance heat and faction clocks only on stated triggers, adjudicate unknowns with an oracle, system move or AI game master, and record the aftermath so the next job starts from changed ground.",
  relatedIntents: [
    "answer-how-do-you-play-a-tabletop-rpg-by-yourself",
    "answer-what-is-a-solo-rpg-oracle",
    "answer-run-heist-in-tabletop-rpg",
    "answer-wanted-levels-heat-tabletop-rpg",
    "answer-gta-inspired-tabletop-campaign",
    "for-solo-worldbuilding",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-how-do-you-play-a-tabletop-rpg-by-yourself",
      reason:
        "That page teaches the general solo scene loop for any genre. This page assumes that loop and adds the crime sandbox layer: a job board, faction reactions, heat clocks and downtime between jobs.",
    },
    {
      with: "answer-what-is-a-solo-rpg-oracle",
      reason:
        "That page defines oracles and how to phrase questions. This page decides which crime questions go to an oracle, which belong to the chosen rules, and which can go to an AI game master.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page runs factions as active pressure for a group sandbox. This page scales the same idea for one player who must also adjudicate and record every reaction alone.",
    },
    {
      with: "answer-how-do-you-keep-notes-for-a-solo-rpg-campaign",
      reason:
        "That page gives the general two-layer note system for any solo campaign. This page specifies the six crime facts to record after a job so heat, faction clocks and debts stay consistent.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "That page runs one heist score for a crew at a group table. This page places shorter fictional jobs inside a continuing solo campaign where heat, reputation and faction moves carry between sessions.",
    },
    {
      with: "answer-wanted-levels-heat-tabletop-rpg",
      reason:
        "That page gives a tiered, jurisdictional heat track for a group crew. This page uses a single six-segment clock a solo player can maintain alone inside the job loop, and points to the tiered track for districts and priced cool-downs.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-play-a-tabletop-rpg-by-yourself",
  "what-is-a-solo-rpg-oracle",
  "how-do-you-keep-notes-for-a-solo-rpg-campaign",
  "how-do-you-keep-a-solo-rpg-from-feeling-random",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-track-faction-turns-between-rpg-sessions",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-solo-crime-sandbox-rpg",
  question: "How do you run a solo crime sandbox RPG?",
  kind: "how-to",
  shortAnswer:
    "Run a solo crime sandbox as a repeating job loop in a fictional city. Keep three factions, a short board of available jobs and one heat clock on a single page. Each session, choose a job, case the target, play the job scene by scene, ask an oracle or your chosen rules about facts you do not control, advance heat and faction clocks only when the fiction triggers them, then record pay, injuries, debts and changed relationships before choosing the next job. The sandbox comes from those recorded consequences, not from a large map.",
  category: "running-the-game",
  publishedAt: "2026-12-09",
  labels: ["solo-rpg", "heist"],
  discovery: discovery,
  seo: {
    description:
      "A solo crime sandbox loop: pick a fictional job, case it, run it with heat and faction clocks, adjudicate with an oracle or AI GM, and record the fallout.",
  },
};

export default { summary, discovery, relatedAnswers };
