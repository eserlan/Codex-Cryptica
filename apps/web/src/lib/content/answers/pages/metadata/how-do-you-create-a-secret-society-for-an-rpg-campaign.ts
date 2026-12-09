import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-secret-society-for-an-rpg-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-secret-society",
  parentCluster: "faction-creation",
  primaryIntent: "how do you create a secret society for an rpg campaign",
  intentAliases: [
    "how to design a cult for an rpg",
    "secret society design framework",
  ],
  uniqueValue:
    "Seven layers, public face through discoverable clues, that turn a hidden organisation into something a party can actually uncover rather than a vague mysterious group.",
  relatedIntents: ["generator-secret-society", "answer-conspiracy-campaign"],
  acknowledgedOverlap: [
    {
      with: "answer-fantasy-faction",
      reason:
        "The faction page covers goal-driven organisations in general. This page covers the same design lens plus the two extra layers, cover story and clues, that a hidden organisation specifically needs.",
    },
    {
      with: "generator-secret-society",
      reason:
        "The answer teaches the seven-layer framework; the generator produces a randomised starting point for the same structure.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "This page covers designing a hidden organisation from scratch. The other page assumes a faction already exists and covers running it as ongoing pressure across a sandbox campaign.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-you-organise-npc-relationships",
  "how-do-you-create-a-believable-fictional-religion",
  "what-rpg-should-i-play-for-investigative-horror",
  "what-rpg-works-for-political-intrigue-and-faction-play",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-i-build-a-believable-constitutional-crisis-or-coup",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-does-magic-affect-politics-and-government",
  "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  question: "How do you create a secret society for an RPG campaign?",
  kind: "framework",
  shortAnswer:
    "Write a secret society as a faction with two extra layers: a public face that lies about what the group is for, and a set of clues that let the party discover the truth at a pace you control. Define the hidden goal, the methods it uses to protect that goal, who it recruits and how, its internal hierarchy, and at least one crack in its unity, then decide what a curious party can actually find.",
  category: "worldbuilding",
  publishedAt: "2026-09-08",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Seven layers for a usable secret society: public face, hidden goal, methods, recruitment, hierarchy, internal fracture and discoverable clues, with a worked example.",
  },
};

export default { summary, discovery, relatedAnswers };
