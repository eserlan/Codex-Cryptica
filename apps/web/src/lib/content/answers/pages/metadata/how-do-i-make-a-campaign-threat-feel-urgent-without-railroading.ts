import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-make-a-campaign-threat-feel-urgent-without-railroading.ts reuses this summary.
 */
const discovery = {
  id: "answer-campaign-threat-without-railroading",
  parentCluster: "campaign-management",
  clusters: ["campaign-management", "faction-creation"],
  primaryIntent:
    "how to make a campaign threat feel urgent without railroading",
  intentAliases: [
    "how to make a main quest feel urgent without railroading",
    "how to run a looming threat in an rpg",
    "how to make the world move without the players",
    "how to handle players ignoring the main plot",
    "how to make campaign villains act in the background",
    "how to balance side quests with an urgent main plot",
    "how to run consequences without forcing the party",
    "how to use soft clocks and hard deadlines",
    "campaign threat escalation without railroading",
  ],
  uniqueValue:
    "A threat-agenda framework with next move and escalation, soft clocks versus hard deadlines, visible world signs, independent faction reactions, and a five-stage frontier example that preserves meaningful side quests.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-run-political-intrigue",
    "answer-run-factions-sandbox",
    "answer-quest-hooks-without-railroading",
    "answer-track-faction-turns-between-sessions",
    "answer-sandbox-campaign-prep",
    "answer-manage-campaign-timeline",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-run-political-intrigue",
      reason:
        "That page covers running multi-faction leverage and intrigue scenes; this one covers structuring a single looming threat with an agenda, soft clocks and escalation that respects player agency.",
    },
    {
      with: "answer-run-factions-sandbox",
      reason:
        "That page teaches factions as sandbox clocks with goals and rivals; this one applies the same machinery to one central threat and shows how consequences create choices rather than punishment.",
    },
    {
      with: "answer-quest-hooks-without-railroading",
      reason:
        "That page frames individual hooks as situations with choices; this one frames campaign-length pressure where the world keeps moving whether the party takes any given hook or not.",
    },
    {
      with: "answer-track-faction-turns-between-sessions",
      reason:
        "That page gives the between-session turn procedure; this one defines the threat agenda and visible signs the turns resolve and make legible.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-run-factions-in-a-sandbox-campaign",
  "how-do-you-create-quest-hooks-without-railroading",
  "how-do-you-track-faction-turns-between-rpg-sessions",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-you-manage-a-campaign-timeline-in-an-rpg",
  "how-do-you-create-a-fantasy-faction",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-run-a-conspiracy-campaign",
  "how-do-i-improvise-npcs-in-dnd",
  "how-do-i-handle-players-who-keep-trying-to-recruit-defeated-enemies",
  "how-to-adapt-a-video-game-into-a-tabletop-rpg",
  "how-do-i-structure-a-dnd-campaign",
  "how-do-i-run-a-sci-fi-horror-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-make-a-campaign-threat-feel-urgent-without-railroading",
  question:
    "How do I make a campaign threat feel urgent without railroading the players?",
  kind: "framework",
  shortAnswer:
    "Give the threat a goal, a next move and visible consequences that happen whether the players intervene or not. Show those consequences through the world rather than through a forced deadline, and make sure every stage creates new choices instead of closing them down. The threat should keep acting and pressure should be legible, but the players remain free to oppose it, exploit it, ignore it for now, or deal with it later on changed terms.",
  category: "running-the-game",
  publishedAt: "2026-10-05",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "A practical framework for urgent threats that keep acting without forcing the party: agendas, soft clocks, visible escalation, faction reactions and side quests that still matter.",
  },
};

export default { summary, discovery, relatedAnswers };
