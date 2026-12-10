import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-introduce-children-to-dnd-without-overwhelming-them.ts reuses this summary.
 */
const discovery = {
  id: "answer-introduce-children-to-dnd",
  parentCluster: "getting-started",
  clusters: ["getting-started", "dnd-new-player", "first-time-gm"],
  primaryIntent: "how to introduce children to dnd without overwhelming them",
  intentAliases: [
    "how to teach kids dnd",
    "dnd for children first session",
    "introducing children to dungeons and dragons",
    "how to run dnd for kids aged 8 to 12",
    "first dnd session for children",
    "dnd with kids without too many rules",
  ],
  uniqueValue:
    "A family-specific first-session guide for children aged 8 to 12: staged introduction of checks, attacks and saving throws, readable pregenerated characters, a short no-combat adventure with an optional gentle fight, and mixed-age table and comfort guidance.",
  relatedIntents: [
    "answer-first-time-gm-hub",
    "answer-new-dnd-player-learn-first",
    "answer-new-dnd-player-first-game",
    "answer-short-session",
    "topic-dnd-beginners",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-first-time-gm-hub",
      reason:
        "The first-time GM hub is a general path for an adult running any first session. This page is specifically for a parent or new DM running a first session for children aged 8 to 12, with staged rules teaching and a ready-to-run short adventure.",
    },
    {
      with: "answer-new-dnd-player-learn-first",
      reason:
        "That page tells a new player what to learn about their own character before a game. This page tells the adult running the game how to teach children gradually and how to run the session itself.",
    },
    {
      with: "answer-short-session",
      reason:
        "The short-session answer designs 30-minute episodes for any table. This page uses a similar length for a different reason, the attention and pacing of a mixed-age children's table, and supplies a complete first adventure.",
    },
    {
      with: "answer-new-dnd-player-first-game",
      reason:
        "That page prepares a new player, often an adult, to join an existing game. This page prepares the adult running a first game specifically for children, with teaching stages and table management for mixed ages.",
    },
    {
      with: "answer-invite-friends-to-try-dnd",
      reason:
        "That page persuades adult friends to try D&D. This page assumes children are already willing and focuses on teaching and running a first session for ages 8 to 12 without overload.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-gming-for-the-first-time",
  "what-should-a-new-dnd-player-learn-first",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "which-dice-do-i-roll-in-dnd-and-when",
  "how-can-i-practise-being-a-dungeon-master-without-a-group",
];

const summary: AnswerSummary = {
  slug: "how-do-i-introduce-children-to-dnd-without-overwhelming-them",
  question: "How do I introduce children to D&D without overwhelming them?",
  kind: "how-to",
  shortAnswer:
    "Start playing before you teach the whole ruleset. Give each child a readable pregenerated character with two or three clear abilities, open on a choice they can act on straight away, and introduce a rule only when a decision needs it: you describe the situation, the child says what their character tries, and you ask for a d20 roll plus the relevant modifier only if the outcome is uncertain. Plan a short adventure with a clear ending, allow talking or helping as an alternative to fighting, and add attacks, saving throws, spells and initiative in later scenes or sessions as the children ask for them.",
  category: "getting-started",
  publishedAt: "2026-10-21",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "A first D&D session for children aged 8 to 12: staged rules, readable pregenerated characters, a ready-to-run lantern adventure and a minimal prep checklist.",
  },
};

export default { summary, discovery, relatedAnswers };
