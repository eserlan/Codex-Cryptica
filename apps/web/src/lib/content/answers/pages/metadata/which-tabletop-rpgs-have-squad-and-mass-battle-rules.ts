import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../which-tabletop-rpgs-have-squad-and-mass-battle-rules.ts reuses this summary.
 */
const discovery = {
  parentCluster: "encounter-design",
  clusters: ["encounter-design", "running-the-game"],
  primaryIntent: "which tabletop rpgs have squad unit and mass battle rules",
  intentAliases: [
    "rpg systems with mass battle rules",
    "tabletop rpg squad rules",
    "rpg troop rules",
    "rpg army combat player characters",
    "mass combat games for fantasy rpgs",
    "which rpgs have mass combat mechanics",
    "squad platoon unit rules ttrpg",
  ],
  uniqueValue:
    "Mechanics-first chooser that distinguishes mook pooling, single-token troops, mass battles and organisation conflict, then maps each to verified system rules with PC roles and trade-offs.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-large-battle-pcs-in-army",
    "answer-tactical-combat-system-selection",
    "answer-encounter-balance",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-large-battle-pcs-in-army",
      reason:
        "That page teaches how to stage meaningful PC objectives inside any large battle; this page compares which published mechanics to use for squads, troops, mass battles and organisation conflict.",
    },
    {
      with: "answer-tactical-combat-system-selection",
      reason:
        "That page helps groups choose a system for individual-scale tactical depth; this page is about group and army scales and explicitly distinguishes mooks, troops, units and companies from single-character tactics.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-combine-multiple-enemies-into-one-squad-in-an-rpg",
  "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
  "what-rpg-should-i-use-for-tactical-combat",
  "how-do-i-balance-rpg-combat-encounters-without-a-tpk",
  "what-makes-a-good-random-encounter",
];

const summary: AnswerSummary = {
  slug: "which-tabletop-rpgs-have-squad-and-mass-battle-rules",
  question:
    "Which tabletop RPGs have useful squad, unit and mass-battle rules?",
  kind: "comparison",
  shortAnswer:
    "Different TTRPGs solve different scales of group combat, so pick by the job you need. Pathfinder Second Edition Troops represent a formation as one creature on the map; 13th Age Mooks share hit point bookkeeping but still move and attack individually; Savage Worlds Adventure Edition resolves army clashes with an abstract Mass Battle procedure that PC actions can support; and Reign resolves organisation-level Company conflict alongside character play. These mechanics abstract different things: a shared hit point pool does not remove individual activations, and no one system here covers every scale equally well.",
  category: "running-the-game",
  publishedAt: "2026-10-12",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Compare squad, troop and mass-battle mechanics across Pathfinder 2e, 13th Age, Savage Worlds and Reign, with a chooser for your next session.",
  },
};

export default { summary, discovery, relatedAnswers };
