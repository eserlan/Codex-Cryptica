import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-rpg-feels-like-dnd-but-is-simpler.ts reuses this summary.
 */
const discovery = {
  id: "answer-simpler-dnd-alternative",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection"],
  primaryIntent:
    "find a tabletop rpg system that feels like dnd but is simpler",
  intentAliases: [
    "what rpg feels like dnd but is simpler",
    "simpler rpg than dnd",
    "rules light alternative to dnd",
    "easy fantasy tabletop rpg",
    "dnd but simpler",
    "fantasy rpg with less rules",
    "beginner friendly alternative to dnd",
    "streamlined dnd alternative",
  ],
  uniqueValue:
    "Compares five distinct tabletop engines (Shadowdark, Dragonbane, EZD6, Knave, and Cairn) against what they preserve from D&D and what rules bloat they shed, providing a concrete conversion framework for existing 5e groups.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-system-selection",
    "answer-dungeon-crawl-system-selection",
    "for-dungeons-and-dragons",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-system-selection",
      reason:
        "That page provides a broad multi-genre framework for groups leaving D&D entirely; this page focuses specifically on fantasy RPGs that preserve the heroic feel, archetypes, and d20-style play of D&D with substantially lighter rules.",
    },
    {
      with: "answer-dungeon-crawl-system-selection",
      reason:
        "That page evaluates systems specifically for dungeon crawling lethality and megadungeons; this page evaluates overall fantasy adventure campaigns that substitute for D&D with simpler rules.",
    },
    {
      with: "answer-space-opera-system-selection",
      reason:
        "That page evaluates systems for over-the-top space opera multiplayer campaigns; this page evaluates rules-light fantasy systems that feel like D&D.",
    },
    {
      with: "answer-solo-rpg-system-selection",
      reason:
        "That page evaluates systems specifically for solitary play; this page evaluates fantasy adventure systems for adventuring groups seeking lighter rules than D&D.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-system-should-we-try-instead-of-dnd",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "what-rpg-system-is-good-for-solo-play",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
  "what-rpg-should-i-use-for-tactical-combat",
  "what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression",
];

const summary: AnswerSummary = {
  slug: "what-rpg-feels-like-dnd-but-is-simpler",
  question: "What RPG feels like D&D but is simpler?",
  kind: "comparison",
  shortAnswer:
    "If you want a game that preserves the recognisable classes, d20 rolls, and heroic party structure of D&D with a fraction of the rules overhead, Shadowdark is the closest direct match. If you want faster combat with tactile skill checks and reactive defence rolls, Dragonbane provides that heroic fantasy feel on a roll-under d20 engine. For tables wanting near-zero onboarding and rapid improvisation, EZD6 runs on six-sided dice pools without character sheet bookkeeping. Groups wanting classless, equipment-driven play should consider Knave, whilst Cairn strips away dice rolling in combat entirely to focus on clever problem-solving. The right choice depends on which specific part of D&D your table finds burdensome: character sheet complexity, combat duration, or preparation time.",
  category: "getting-started",
  publishedAt: "2026-09-17",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Find fantasy RPGs that capture the fun of D&D without the rules bloat: compare Shadowdark, Dragonbane, EZD6, Knave, and Cairn with a practical transition guide.",
  },
};

export default { summary, discovery, relatedAnswers };
