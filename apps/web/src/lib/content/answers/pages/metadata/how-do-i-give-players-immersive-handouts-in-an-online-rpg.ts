import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-give-players-immersive-handouts-in-an-online-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-immersive-handouts-online-rpg",
  parentCluster: "player-handouts",
  clusters: ["player-handouts", "session-prep"],
  primaryIntent:
    "how do i give players immersive handouts and props in an online rpg",
  intentAliases: [
    "how to share handouts in an online rpg",
    "virtual tabletop handouts and props for players",
    "how to give players item cards online",
    "secret handouts for one player online rpg",
    "how to reveal a clue privately in a remote game",
    "discord handouts for dnd without bots",
    "online rpg props letters keys and maps",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A delivery workflow for online handouts that splits each prop into a public reveal, a private part for its finder and a lasting party record, with format choices by prop type, spoiler checks for filenames and previews, and a worked key reveal where the finder chooses whether to share the inscription.",
  relatedIntents: [
    "answer-first-online-tabletop-rpg-session",
    "answer-in-world-newspaper",
    "answer-share-worldbuilding-notes",
    "answer-session-zero",
    "answer-campaign-memory-hub",
    "answer-player-engagement",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-in-world-newspaper",
      reason:
        "That answer covers how to write one specific handout, a newspaper, with bias and sourced rumours. This answer covers how to deliver any handout or prop in a remote session, including who sees it, when it appears and where the party finds it later.",
    },
    {
      with: "answer-share-worldbuilding-notes",
      reason:
        "That answer decides which lore belongs in a player-facing reference and what stays GM-only. This answer covers the session moment itself: presenting item cards, keys, letters and clues online, including private reveals to a single player.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-run-my-first-online-tabletop-rpg-session",
  "should-i-share-worldbuilding-notes-with-my-players",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-do-you-help-players-remember-what-happened-in-a-ttrpg-campaign",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-can-i-make-free-custom-maps-for-online-tabletop-rpgs",
];

const summary: AnswerSummary = {
  slug: "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
  question:
    "How do I give players immersive handouts and props in an online RPG?",
  kind: "how-to",
  shortAnswer:
    "Recreate a physical prop online by splitting it into a reveal and a record: show one clear image or short text at the moment the characters find it, give any secret part privately to the player whose character found it, and file a readable text version where the whole party can find it later. Use the chat, private messages or handout tools you already have, keep filenames and previews free of spoilers, and let the finder decide what to share.",
  category: "session-prep",
  publishedAt: "2026-10-20",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Give online players item cards, keys, letters and clues with a public reveal, a private part for the finder, and a readable record the party can find later.",
  },
};

export default { summary, discovery, relatedAnswers };
