import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-common-character-roles-in-a-fantasy-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-fantasy-character-roles",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "fantasy-roles"],
  primaryIntent: "how to run common character roles in a fantasy rpg",
  intentAliases: [
    "fantasy rpg character roles",
    "how to gm fantasy characters",
    "fantasy rpg archetypes gm tips",
    "how to run different roles in dnd",
    "how to make each class useful in an rpg",
    "gm tips for rogues wizards clerics fighters",
    "how to give fantasy characters spotlight",
    "how to run fighter wizard rogue cleric dnd",
    "fantasy party roles guide for gms",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A genre-entry framework for nine fantasy archetypes that gives each one a scene-design change, a shared-play technique, a pressure, a failure mode, and deep-dive links, with a worked moor and barrow arrival and a company prep checklist.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-run-spies-infiltrators-rpg",
    "answer-run-diplomats-nobles-courtiers",
    "answer-run-investigator-without-sidelining-party",
    "answer-run-rogue-scout-without-splitting-party",
    "answer-travel-interesting",
    "answer-living-fantasy-city",
    "answer-create-magic-system",
    "answer-fictional-religion",
    "answer-run-factions-sandbox",
    "answer-run-character-roles-political-intrigue",
    "answer-sci-fi-character-roles",
    "answer-cyberpunk-party-roles",
    "for-fantasy-worldbuilding",
    "for-dungeons-and-dragons",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives reusable scene structures for any specialist across genres; this answer applies those structures to nine fantasy archetypes with genre-specific pressures and a company-level barrow and audience.",
    },
    {
      with: "answer-run-spies-infiltrators-rpg",
      reason:
        "This company answer summarises what a rogue or infiltrator contributes inside a shared fantasy scene; the spy answer is the focused procedure for running infiltration without leaving the rest of the party idle.",
    },
    {
      with: "answer-run-diplomats-nobles-courtiers",
      reason:
        "This company answer summarises what a noble, courtier or envoy contributes to fantasy commitments; the diplomat answer is the focused procedure for building negotiations around interests and trade-offs.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "The investigator answer focuses on clue access, interpretation, and shared decisions around a detective character; this page applies shared-scene techniques across a fantasy company's mage, sage, priest, ranger, envoy, rogue and summoner roles.",
    },
    {
      with: "answer-run-bard-face-without-sidelining-party",
      reason:
        "This answer surveys nine fantasy archetypes and their scene pressures; the bard and face answer gives a detailed procedure for social scenes, negotiation terms and promises shared by the party.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "The rogue or scout answer is the detailed method for team-supported infiltration and scouting; this company answer places that method inside a wider set of fantasy roles and pressures.",
    },
    {
      with: "answer-sci-fi-character-roles",
      reason:
        "The sci-fi crew answer situates specialists inside starship operations, travel, and station-scale commitments; this answer situates specialists inside fantasy travel, delve, court, temple and wilderness play.",
    },
    {
      with: "answer-cyberpunk-party-roles",
      reason:
        "The cyberpunk roles page situates specialists inside a shared physical job in a street-level crew; this answer situates specialists inside fantasy courts, roads, barrows and faction obligations.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles page covers overlapping archetypes such as envoy and courtier inside faction play; this page covers the same roles as they function inside fantasy travel, dungeon, and temple scenes as well.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-you-create-a-fantasy-city-that-feels-alive",
  "how-do-you-create-a-magic-system",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
  "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
  "does-an-rpg-party-need-balanced-roles",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  question: "How do I run common character roles in a fantasy RPG?",
  kind: "framework",
  shortAnswer:
    "Give each fantasy role a clear way to change the shared scene rather than a private mini-game, then keep the rest of the party in the result. Let the warrior decide what holds, the rogue make infiltration a team operation, the mage open an option without settling the problem, the priest bring institutional and moral weight, and the ranger, bard, envoy, sage and summoner each create a choice or cost the group must handle together. Tie every specialist action to a pressure the whole table can see and act on, so spotlight stays shared even when expertise is uneven.",
  category: "running-the-game",
  publishedAt: "2026-09-28",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "GM guidance for nine fantasy roles: warrior, rogue, mage, priest, noble, ranger, bard, sage and summoner, with shared-scene techniques and a worked barrow example.",
  },
};

export default { summary, discovery, relatedAnswers };
