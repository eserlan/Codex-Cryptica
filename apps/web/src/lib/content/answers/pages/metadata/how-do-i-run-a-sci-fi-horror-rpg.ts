import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-sci-fi-horror-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-run-sci-fi-horror-rpg",
  parentCluster: "running-the-game",
  clusters: ["running-the-game", "sci-fi-space-opera"],
  primaryIntent: "how to run a sci-fi horror rpg",
  intentAliases: [
    "sci-fi horror gm tips",
    "how to run a space horror rpg",
    "how to gm mothership style horror",
    "science fiction horror rpg warden advice",
    "running horror on a spaceship rpg",
    "sci-fi horror scenario prep for gms",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A system-neutral method for running sci-fi horror through vulnerable crews, credible isolation, staged clues, visible clocks and persistent consequences, with an original one-shift worked example and a one-page Warden worksheet. It covers the horror situation itself rather than crew roles, investigative horror archetypes or system choice.",
  relatedIntents: [
    "answer-sci-fi-character-roles",
    "answer-character-roles-investigative-horror",
    "answer-run-mystery-without-railroading",
    "answer-campaign-threat-without-railroading",
    "answer-starter-ship-sci-fi",
    "answer-pace-rpg-one-shot",
    "answer-make-alien-species-believable",
    "answer-investigative-horror-system-selection",
    "answer-run-stealth-mission-in-tabletop-rpg",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-sci-fi-character-roles",
      reason:
        "That page runs pilot, engineer, scientist, medic and other crew functions inside shared sci-fi play; this page builds the horror situation around any crew: isolation, clues, escalation and consequences.",
    },
    {
      with: "answer-character-roles-investigative-horror",
      reason:
        "That page covers investigator, journalist, occultist and related archetypes inside an investigation; this page covers GM technique for sci-fi horror scenarios regardless of which roles are present.",
    },
    {
      with: "answer-investigative-horror-system-selection",
      reason:
        "That page compares systems for investigative horror; this page assumes a system is already chosen and gives system-neutral running technique without reproducing any game's rules.",
    },
    {
      with: "answer-campaign-threat-without-railroading",
      reason:
        "That page builds urgency from a campaign threat's agenda across sessions; this page applies clocks and consequences inside a single ship, station or site scenario where isolation limits the crew's options.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-run-character-roles-in-an-investigative-horror-rpg",
  "how-do-you-run-a-mystery-without-railroading",
  "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  "what-kind-of-ship-should-a-sci-fi-rpg-party-start-with",
  "how-do-i-pace-an-rpg-one-shot",
  "how-do-you-make-an-alien-species-feel-believable",
  "what-rpg-should-i-play-for-investigative-horror",
  "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-sci-fi-horror-rpg",
  question: "How do I run a sci-fi horror RPG?",
  kind: "how-to",
  shortAnswer:
    "Run sci-fi horror by making the situation dangerous, understandable and open-ended. Give a small, vulnerable crew ordinary work and a clear reason to stay, cut off easy help through distance, failing equipment or limited authority, and seed observable clues early enough that players can act on them. Then escalate through visible clocks, costs and changed environments rather than scripted jump scares, reveal the threat in stages, and agree tone boundaries in advance so fear comes from hard choices the players made with fair information.",
  category: "running-the-game",
  publishedAt: "2026-11-18",
  labels: ["sci-fi"],
  discovery: discovery,
  seo: {
    description:
      "System-neutral sci-fi horror GM advice: vulnerable crews, credible isolation, staged clues, visible clocks and hard choices, with a worked example and Warden worksheet.",
  },
};

export default { summary, discovery, relatedAnswers };
