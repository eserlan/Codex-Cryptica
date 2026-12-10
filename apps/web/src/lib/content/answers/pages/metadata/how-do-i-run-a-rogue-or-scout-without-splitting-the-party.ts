import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-rogue-or-scout-without-splitting-the-party.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-rogue-scout-without-splitting-party",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "adventure-mapping"],
  primaryIntent:
    "how to run a rogue or scout without splitting the party in a tabletop rpg",
  intentAliases: [
    "how to run a scout character without leaving the party waiting",
    "how to keep rogue scouting scenes focused in an rpg",
    "how to involve the party when one character scouts ahead",
    "how to run stealth reconnaissance without splitting the party",
    "should the rogue scout ahead alone",
    "how to handle a rogue sneaking ahead in dnd",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Gives GMs a repeatable procedure for short reconnaissance scenes that lets rogues and scouts use their expertise while the rest of the party can still affect the situation. It focuses on timely information, group choices, and setbacks such as rising suspicion or a lost route, distinct from the specialist spotlight framework and the broader spy-operation procedures.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-run-spies-infiltrators-rpg",
    "answer-run-investigator-without-sidelining-party",
    "answer-party-cohesion",
    "answer-run-heist-in-tabletop-rpg",
    "answer-run-hackers-netrunners",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The specialist spotlight answer provides general scene structures for any expert; this page applies them specifically to scouting, stealth, traps, and locks while keeping the party involved.",
    },
    {
      with: "answer-run-spies-infiltrators-rpg",
      reason:
        "The spy answer handles sustained covert operations and the roles of an outside team; this page focuses on brief reconnaissance by a rogue or scout and the immediate choices their discoveries create.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "Both preserve a specialist's competence while returning useful information to the group; this page concerns physical scouting, stealth, and hazards, while the investigator page focuses on clues and interpretation.",
    },
    {
      with: "answer-party-cohesion",
      reason:
        "The party-cohesion answer builds shared stakes and cooperation generally; this page addresses a specific scene-design problem when one character scouts ahead.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "The heist answer structures a full score and its planning; this page covers the narrower moment of scouting a location and involving the party in what the scout discovers.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "The hacker answer connects a digital intrusion to the crew's physical action; this page covers physical reconnaissance, stealth, traps, and hazards when a scout moves ahead of the group.",
    },
    {
      with: "answer-run-stealth-mission-in-tabletop-rpg",
      reason:
        "This page handles brief reconnaissance and the immediate group choices it creates; the stealth mission answer covers sustained zone-based movement with a role for every character and gradually increasing detection.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-i-run-hackers-or-netrunners-without-splitting-the-party",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  question: "How do I run a rogue or scout without splitting the party?",
  kind: "framework",
  shortAnswer:
    "Characters can be apart without excluding their players. Let the scout move ahead, but keep each solo beat short: resolve its uncertainty, then return information, pressure, or a choice to the group while they can still act. The rogue earns useful information, position, or access; companions can watch exits, prepare a diversion, or change the conditions outside.",
  category: "running-the-game",
  publishedAt: "2026-09-23",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Keep rogue and scout reconnaissance focused, share useful information in time, and let the party shape what happens next without removing the scout's edge.",
  },
};

export default { summary, discovery, relatedAnswers };
