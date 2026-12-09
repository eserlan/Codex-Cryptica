import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army.ts reuses this summary.
 */
const discovery = {
  id: "answer-large-battle-pcs-in-army",
  parentCluster: "encounter-design",
  clusters: ["encounter-design", "running-the-game"],
  primaryIntent:
    "how to run a large battle when player characters are part of an army",
  intentAliases: [
    "how to run a mass battle in dnd",
    "running pcs in a large army battle",
    "mass combat without rolling for every unit",
    "how to handle army battles in tabletop rpg",
    "players as soldiers in a large battle",
    "running a large scale battle in an rpg",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "Reframes mass combat as a changing environment tracked with a few visible states, linked to concrete player-scale objectives and visible army-level consequences rather than per-unit simulation.",
  relatedIntents: [
    "answer-encounter-balance",
    "answer-how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
    "answer-tactical-combat-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-encounter-balance",
      reason:
        "Encounter balance teaches how to size a single fight; this page teaches how to nest those fights inside a tracked army battle with shared consequences.",
    },
    {
      with: "answer-tactical-combat-system-selection",
      reason:
        "That page helps groups choose a system for tactical depth; this page is system-independent procedure for running characters inside a mass battle in any system.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-should-i-use-for-tactical-combat",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "what-makes-a-good-random-encounter",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "which-tabletop-rpgs-have-squad-and-mass-battle-rules",
  "how-does-magic-change-warfare",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  question:
    "How do I run a large battle when the player characters are part of an army?",
  kind: "framework",
  shortAnswer:
    "Treat the wider battle as a changing environment that surrounds player-scale scenes, not as hundreds of combats to resolve one by one. Give the battle a trajectory of its own, then let the party's actions alter it where they have plausible leverage. Track a handful of visible states such as fronts, momentum or morale, and intercut updates with focused scenes so the war feels consequential whilst play stays at a scale the table can run.",
  category: "running-the-game",
  publishedAt: "2026-09-29",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run PCs inside a large army battle without rolling for every soldier. Track a few army states and let plausible player actions change the wider fight.",
  },
};

export default { summary, discovery, relatedAnswers };
