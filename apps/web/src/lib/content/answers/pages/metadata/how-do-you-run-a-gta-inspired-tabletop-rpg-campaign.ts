import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-a-gta-inspired-tabletop-rpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-gta-inspired-tabletop-campaign",
  parentCluster: "adventure-mapping",
  clusters: ["heist", "adventure-mapping"],
  primaryIntent: "how to run a gta-inspired tabletop rpg campaign",
  intentAliases: [
    "gta style tabletop rpg campaign",
    "grand theft auto inspired rpg campaign",
    "how to run a crime sandbox rpg campaign",
    "open world crime rpg campaign guide",
    "gta campaign session zero and jobs",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A campaign framework for GTA-inspired tabletop play: an original fictional city, a three-faction triangle, a repeatable job loop, and separate heat and reputation tracks, with a worked first session in Port Solano.",
  relatedIntents: [
    "answer-gta-style-campaign-system-selection",
    "answer-run-heist-in-tabletop-rpg",
    "answer-single-city-campaign",
    "answer-sandbox-campaign-prep",
    "answer-run-factions-sandbox",
    "answer-believable-modern-city-urban-rpg",
    "answer-wanted-levels-heat-tabletop-rpg",
    "answer-criminal-underworld",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-gta-style-campaign-system-selection",
      reason:
        "This page builds the GTA-inspired campaign framework; the system-selection answer compares games that can support it.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "That page runs one score from casing to getaway. This page covers the campaign around many jobs: session zero, the city, factions, heat, reputation, and what changes between jobs.",
    },
    {
      with: "answer-single-city-campaign",
      reason:
        "That page sustains any campaign in one city through districts and a recurring cast. This page applies that depth to a modern crime sandbox where jobs, police attention, and underworld standing drive the recurring pressure.",
    },
    {
      with: "answer-sandbox-campaign-prep",
      reason:
        "That page prepares a general sandbox with a hub, factions, sites, and rumours. This page specialises the method for an urban crime campaign with a job loop, downtime spending, and consequences that alter the next job.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page gives the general method for running factions as ongoing pressure. This page uses a fixed three-faction triangle for a crime city and shows how each job shifts the balance among them.",
    },
    {
      with: "answer-wanted-levels-heat-tabletop-rpg",
      reason:
        "That page is the detailed Heat procedure with tiers, triggers, faction reactions, and cooling prices. This page frames the whole crime sandbox and uses heat as one of several campaign tracks.",
    },
    {
      with: "answer-criminal-underworld",
      reason:
        "That page builds a system-neutral underworld network of demand, intermediaries and debts. This page sets up a whole modern crime campaign and uses a three-faction triangle as its starting map.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-run-an-rpg-campaign-in-one-city",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-run-a-chase-in-a-tabletop-rpg",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
  "how-do-you-run-a-solo-crime-sandbox-rpg",
  "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  question: "How do you run a GTA-inspired tabletop RPG campaign?",
  kind: "framework",
  shortAnswer:
    "Run a GTA-inspired tabletop RPG campaign as a crime sandbox in one original fictional city: agree the tone and limits in session zero, build five districts and a three-faction triangle, then repeat a job loop of offer, legwork, job, getaway, and downtime. Track police heat separately from underworld reputation, and record a district, debt, or faction-position change only when a job's events support one; some jobs may leave the city unchanged.",
  category: "adventure-design",
  publishedAt: "2026-12-09",
  labels: ["modern", "heist"],
  discovery: discovery,
  seo: {
    description:
      "Run a GTA-inspired tabletop campaign with session zero, an original city, a faction triangle, a job loop, heat and reputation, and a worked first session.",
  },
};

export default { summary, discovery, relatedAnswers };
