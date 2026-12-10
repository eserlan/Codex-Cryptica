import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-start-a-dnd-campaign.ts reuses this summary.
 */
const discovery = {
  id: "answer-start-dnd-campaign",
  parentCluster: "getting-started",
  clusters: ["getting-started", "dnd-campaign"],
  primaryIntent: "how do i start a dnd campaign",
  intentAliases: [
    "how to start a dnd campaign",
    "i want to dm dnd where do i start",
    "how much worldbuilding before session one",
    "do i need a whole campaign planned",
    "published adventure or homebrew",
    "what to prepare before session 0 dnd",
    "how to give the party a reason to stay together",
    "dnd campaign starter guide",
    "how to start being a dungeon master for dnd",
  ],
  uniqueValue:
    "D&D-specific start framed as a playable first situation rather than a finished world, with an eight-step flow, a published versus homebrew versus hybrid comparison, an explicit list of what not to build before session one, and a weak versus strong Brindle Heath worked example.",
  relatedIntents: [
    "answer-first-time-gm-hub",
    "answer-session-zero",
    "answer-session-prep",
    "answer-party-cohesion",
    "answer-sandbox-campaign-prep",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-first-time-gm-hub",
      reason:
        "That answer covers starting to GM in any system with a seven-step path and a minimal prep packet; this answer is D&D-specific and focuses on campaign framing, published versus homebrew versus hybrid choice, the giant-world trap, and giving the D&D party a reason to stay together.",
    },
    {
      with: "answer-new-dnd-player-first-game",
      reason:
        "This answer is for the GM choosing a D&D campaign premise, rules baseline, and opening situation; the new-player page is for someone learning how to participate at the table after joining that game.",
    },
    {
      with: "answer-sandbox-campaign-prep",
      reason:
        "The sandbox answer teaches a 1-3-3-6 prep method for open-world regional play; this campaign-start answer covers the earlier decision of premise, rules agreement, Session 0, and a concrete level-1 opening problem before any sandbox structure is needed.",
    },
    {
      with: "answer-structure-dnd-campaign",
      reason:
        "This page helps a GM choose a premise, agree the rules and prepare the first playable situation; the D&D tier page helps plan how scope, stakes and play can change after the campaign has begun.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-gming-for-the-first-time",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-prepare-a-sandbox-rpg-campaign",
  "how-do-i-turn-an-rpg-idea-into-an-adventure",
  "how-do-you-organise-rpg-campaign-notes",
  "how-do-you-organise-npc-relationships",
  "how-do-you-start-worldbuilding-from-scratch",
  "how-do-i-expand-a-simple-rpg-campaign-idea",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-i-prepare-a-dnd-session",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-i-organise-a-dnd-campaign",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "how-do-i-plan-story-arcs-for-an-rpg-campaign",
  "what-are-the-pros-and-cons-of-becoming-a-dungeon-master",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-structure-a-dnd-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-i-start-a-dnd-campaign",
  question: "How do I start a D&D campaign?",
  kind: "framework",
  shortAnswer:
    "Start a D&D campaign with a playable situation the characters have a reason to care about, not a finished world. Choose a clear premise and tone, decide whether to run a published adventure, homebrew, or a mix, and agree the D&D rules and character-creation choices that affect the start. Then run a compact Session 0 to set expectations and connect the party, prepare the first location and problem, and let the campaign grow from what the players actually do.",
  category: "getting-started",
  publishedAt: "2026-10-07",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Start your D&D campaign with an agreed rules baseline, connected characters, and a playable first situation—not a finished world.",
  },
};

export default { summary, discovery, relatedAnswers };
