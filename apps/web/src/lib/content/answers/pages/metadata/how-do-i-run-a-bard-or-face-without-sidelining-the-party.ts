import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-bard-or-face-without-sidelining-the-party.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-bard-face-without-sidelining-party",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "faction-creation"],
  primaryIntent: "how to run a bard or face without sidelining the party",
  intentAliases: [
    "how to run a face character without sidelining the party",
    "how to run a bard in an rpg without one persuasion roll",
    "how to keep social scenes open to the whole party",
    "bard face spotlight without dominating social play",
    "how to stop bard talking for the party",
    "how to share social scenes in a fantasy rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A GM-facing guide to keeping the bard central to access, tone and terms while promises stay with the group, from a quick informal request to a substantial negotiation, with optional scene structure and practical contributions for non-face PCs.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-run-diplomats-nobles-courtiers",
    "answer-run-character-roles-political-intrigue",
    "answer-run-political-intrigue",
    "answer-run-factions-sandbox",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer gives the shared loop for any specialist; this answer applies it specifically to bards and faces, with social scene structure, promise ownership, and non-face contributions.",
    },
    {
      with: "answer-run-diplomats-nobles-courtiers",
      reason:
        "The diplomat answer focuses on status, authority and durable commitments in formal negotiation; this answer covers everyday bard and face play, including a quick informal request that can resolve without the substantial negotiation loop.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "Both answers keep a specialist character central without sidelining the party; this answer structures access, negotiation and shared promises for bards and faces, while the investigator answer focuses on clue discovery, interpretation and shared decisions in mysteries.",
    },
    {
      with: "answer-fantasy-character-roles",
      reason:
        "The fantasy roles answer surveys nine archetypes and their scene pressures; this answer gives a detailed procedure for bard- or face-led social scenes, negotiation terms and promises shared by the party.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles overview summarises several archetypes briefly; this answer is the detailed procedure for keeping social scenes centred on the face while keeping promises with the group.",
    },
    {
      with: "answer-run-political-intrigue",
      reason:
        "The political intrigue answer builds faction conflicts and ongoing pressures; this answer handles the face-led social scene where the party negotiates within those pressures.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "The sandbox factions answer tracks faction goals and moves between sessions; this answer focuses on a live conversation where the party's offer must satisfy a faction's visible wants and limits.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "how-do-i-make-roleplay-more-engaging",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
  question: "How do I run a bard or face without sidelining the party?",
  kind: "framework",
  shortAnswer:
    "Let the bard open doors, shape tone and improve terms, while the party decides what it will actually promise. Give the face credit for access, credibility and presentation, and give the rest of the table ways to change the deal through evidence, reputation, guarantees, relationships, lived experience or pressure. Resolve social checks as changes to attitude, cost, trust, information or concessions rather than mind control, and keep NPC wants and limits clear so the group can make a real choice together.",
  category: "running-the-game",
  publishedAt: "2026-10-08",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Keep the bard good at social play without letting one roll choose the party's promises. Use an optional loop to share stakes, contributions and NPC limits.",
  },
};

export default { summary, discovery, relatedAnswers };
