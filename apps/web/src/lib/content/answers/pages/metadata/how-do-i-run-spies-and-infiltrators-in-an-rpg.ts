import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-spies-and-infiltrators-in-an-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-spies-infiltrators-rpg",
  parentCluster: "specialist-roles",
  clusters: ["specialist-roles", "heist", "faction-creation"],
  primaryIntent:
    "how to run spies and infiltrators in a tabletop rpg without sidelining the party",
  intentAliases: [
    "how to run a spy character in an rpg",
    "how to run an infiltration mission in a tabletop rpg",
    "how to keep spy missions from splitting the party",
    "how to run covert operations in an rpg",
    "how to involve the party in a solo infiltration",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Gives GMs a cross-genre operation framework that assigns useful work to both the infiltrator and the outside team, then connects information, pressure, and exposure to shared player decisions. It focuses on covert access and keeping the group involved, rather than the broader score structure of a heist or general specialist spotlight advice.",
  relatedIntents: [
    "answer-specialist-character-spotlight",
    "answer-run-heist-in-tabletop-rpg",
    "answer-run-hackers-netrunners",
    "answer-run-political-intrigue",
    "answer-run-factions-sandbox",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The specialist spotlight answer gives reusable scene patterns for any expert; this answer focuses on covert access, cover, security response, and outside-team roles during an infiltration operation.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "The heist answer structures a full score through casing, engagement, alarms, and escape; this answer focuses on running an infiltrator inside a location while the rest of the party shapes the operation.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "The hacker answer handles digital intrusion and physical crew response; this answer covers non-digital covert access, identity, surveillance, and extraction across genres.",
    },
    {
      with: "answer-run-political-intrigue",
      reason:
        "The political intrigue answer covers faction pressure and leverage; this answer handles the scene-level operation of entering a protected place or organisation without isolating the party.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "The sandbox faction answer tracks organisations' ongoing moves; this answer is about a particular covert operation and its team roles, security, and consequences.",
    },
    {
      with: "answer-run-investigator-without-sidelining-party",
      reason:
        "This answer structures covert access and operation roles; the investigator answer concerns clue interpretation and detective competence during a broader investigation.",
    },
    {
      with: "answer-run-character-roles-political-intrigue",
      reason:
        "The political roles page positions spies among several archetypes in faction campaigns; this answer is the in-depth guide to covert access, team-supported infiltration, and exposure.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "The rogue and scout guide focuses on short reconnaissance scenes and the choices a scout's findings create; this answer handles sustained infiltration operations, cover, exposure, and outside-team work.",
    },
    {
      with: "answer-run-stealth-mission-in-tabletop-rpg",
      reason:
        "This answer coordinates an infiltrator and an outside team across a covert operation; the stealth mission answer gives the whole party a zone-based procedure for movement, consequential checks, and escalating detection.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-i-run-hackers-or-netrunners-without-splitting-the-party",
  "how-do-i-run-an-investigator-without-sidelining-the-party",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-character-roles-in-a-political-intrigue-rpg",
  "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-spies-and-infiltrators-in-an-rpg",
  question: "How do I run spies and infiltrators in an RPG?",
  kind: "framework",
  shortAnswer:
    "Make infiltration a team operation even when one character goes inside. Give the infiltrator a clear objective, then let the rest of the party create access, cover, distractions, surveillance, or an extraction plan under the same pressure. Reveal useful information while the group can still act on it, and prepare several viable routes with consequences for delay, partial success, and exposure.",
  category: "running-the-game",
  publishedAt: "2026-09-24",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run a spy or infiltration mission as a team operation, with shared objectives, useful outside roles, visible pressure, and meaningful consequences for exposure.",
  },
};

export default { summary, discovery, relatedAnswers };
