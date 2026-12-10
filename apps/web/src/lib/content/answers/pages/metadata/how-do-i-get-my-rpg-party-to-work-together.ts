import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-get-my-rpg-party-to-work-together.ts reuses this summary.
 */
const discovery = {
  id: "answer-party-cohesion",
  parentCluster: "session-prep",
  primaryIntent: "how to get an rpg party to work together",
  intentAliases: [
    "how do i encourage teamwork in an rpg",
    "what to do when players will not cooperate",
    "how to bring an rpg party together",
    "how to make player characters care about each other",
    "why does my rpg party keep arguing",
    "how to stop an rpg party splitting up",
  ],
  uniqueValue:
    "Diagnoses whether party friction comes from character ties, player expectations, decision control, or scenario design, then matches each cause to a practical response. It combines a reusable cooperative-scenario recipe with a worked example while preserving player choice.",
  relatedIntents: [
    "answer-session-zero",
    "answer-player-engagement",
    "answer-players-going-off-script",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-large-group-dnd",
      reason:
        "Both mention group decisions, but the large-group answer addresses pacing and spotlight at a crowded table; this answer addresses cooperation and shared stakes for parties of any size. The audit overlap is the generic phrase 'players up'.",
    },
    {
      with: "answer-session-zero",
      reason:
        "Session 0 covers campaign setup and initial character connections; this answer addresses diagnosing and improving cooperation during an ongoing game.",
    },
    {
      with: "answer-player-engagement",
      reason:
        "Player engagement covers investment in the campaign world; this answer focuses on party cohesion, group decisions, and collaborative play between characters.",
    },
    {
      with: "answer-run-rogue-scout-without-splitting-party",
      reason:
        "This answer addresses cooperation and shared stakes generally; the rogue and scout guide focuses on keeping one character's reconnaissance connected to the party's choices.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-a-successful-session-0",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  "how-do-i-run-a-rogue-or-scout-without-splitting-the-party",
  "what-do-you-do-with-murder-hobos-in-an-rpg-campaign",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-run-a-bard-or-face-without-sidelining-the-party",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-encourage-party-bonding-during-downtime",
  "does-an-rpg-party-need-balanced-roles",
];

const summary: AnswerSummary = {
  slug: "how-do-i-get-my-rpg-party-to-work-together",
  question: "How do I get my RPG party to work together?",
  kind: "framework",
  shortAnswer:
    "Give the characters a reason to stay together, situations where combining their strengths helps, and decisions whose outcomes affect the whole group. First work out whether the trouble comes from the fiction, unclear player expectations, or one person dominating decisions; talk with the players when it is a table issue, and use shared objectives and consequences when the characters simply lack ties.",
  category: "running-the-game",
  publishedAt: "2026-09-22",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Diagnose why an RPG party struggles to cooperate, then build shared stakes, useful teamwork, group decisions, and a scenario that leaves players in control.",
  },
};

export default { summary, discovery, relatedAnswers };
