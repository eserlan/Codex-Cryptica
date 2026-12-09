import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression.ts reuses this summary.
 */
const discovery = {
  id: "answer-classless-fantasy-skill-progression",
  parentCluster: "rpg-system-selection",
  clusters: ["rpg-system-selection"],
  primaryIntent:
    "choose a classless fantasy tabletop rpg with skill based progression for a long gritty campaign",
  intentAliases: [
    "classless fantasy rpg with skill progression",
    "fantasy rpg like shadowrun",
    "dark fantasy tabletop rpg without classes",
    "long campaign skill-based rpg",
    "fantasy rpg with fate or luck points",
    "skill based fantasy rpg no levels",
  ],
  uniqueValue:
    "Compares five mechanically distinct fantasy systems against the same classless progression, lethality, and safety-net criteria to produce a shortlist for post-WFRP groups.",
  userJob: "evaluate",
  relatedIntents: [
    "answer-system-selection",
    "answer-simpler-dnd-alternative",
    "answer-dungeon-crawl-system-selection",
    "answer-tactical-combat-system-selection",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-system-selection",
      reason:
        "That page offers a broad play-style chooser for groups leaving D&D; this page narrows to classless skill-driven advancement, and gritty tone controls.",
    },
    {
      with: "answer-simpler-dnd-alternative",
      reason:
        "That page ranks lighter fantasy systems that feel like D&D; this page evaluates systems sought for freedom from classes and sustained skill progression, largely the opposite appetite.",
    },
    {
      with: "answer-dungeon-crawl-system-selection",
      reason:
        "That page selects by dungeon procedure and lethality for crawl-focused play; this page selects by classless advancement and long-campaign headroom even outside dungeons.",
    },
    {
      with: "answer-tactical-combat-system-selection",
      reason:
        "That page selects by the kind of tactical combat a table enjoys; this page selects by classless growth and gritty fantasy controls and only treats combat risk as one filter.",
    },
    {
      with: "answer-space-opera-system-selection",
      reason:
        "That page selects systems for over-the-top space opera campaigns; this page selects gritty classless fantasy systems for long skill-based progression.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-system-should-we-try-instead-of-dnd",
  "what-rpg-feels-like-dnd-but-is-simpler",
  "what-ttrpg-should-i-use-for-a-fantasy-dungeon-crawl",
  "what-rpg-should-i-use-for-tactical-combat",
  "how-do-you-handle-character-death-in-a-tabletop-rpg",
  "what-rpg-system-is-good-for-solo-play",
];

const summary: AnswerSummary = {
  slug: "what-are-the-best-classless-fantasy-rpgs-with-skill-based-progression",
  question:
    "What are the best classless fantasy RPGs with skill-based progression?",
  kind: "comparison",
  shortAnswer:
    "For a group leaving Warhammer Fantasy Roleplay 4e, Mythras and GURPS are conditional candidates; neither is a verified winner. Mythras offers classless skill improvement and session-refreshing Luck that can downgrade a Major Wound, but its injury rules can still maim or kill. GURPS offers classless point-buy and a limited reroll, while injury, resurrection, and campaign pace depend on the chosen rules package. Verify those trade-offs against your group's own requirements before choosing. Dragonbane is a lighter, profession-framed option whose push rerolls cost a condition but do not protect a character from death. Savage Worlds has no fixed classes, but its Rank-based Advances gate Edges. Against the Darkmaster is a vocation-and-level mismatch.",
  category: "getting-started",
  publishedAt: "2026-10-13",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Compare Mythras, GURPS, Savage Worlds, Dragonbane and more for classless skill growth, gritty combat, luck safety nets and long-campaign headroom.",
  },
};

export default { summary, discovery, relatedAnswers };
