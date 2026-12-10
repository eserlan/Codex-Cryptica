import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-make-a-tabletop-rpg-session-more-engaging.ts reuses this summary.
 */
const discovery = {
  id: "answer-session-engagement",
  parentCluster: "session-prep",
  clusters: ["first-time-gm"],
  primaryIntent: "how do you make a tabletop rpg session more engaging",
  intentAliases: [
    "how to make dnd sessions more engaging",
    "how to be a more entertaining dm",
    "how to make rpg sessions immersive",
    "how to keep players engaged during dnd",
    "dm pacing tips",
    "how to make tabletop rpg sessions better",
  ],
  uniqueValue:
    "Reframes session engagement as a structural problem (scene purpose, pacing, spotlight, choice consequences) rather than a performance problem (voices, acting, lore), with a seven-cause diagnostic for a disengaged table and a worked before/after scene comparison.",
  relatedIntents: [
    "answer-first-time-gm-hub",
    "answer-session-zero",
    "answer-player-engagement",
    "answer-players-going-off-script",
    "answer-faster-exciting-combat",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-player-engagement",
      reason:
        "That answer covers getting players invested in the setting, lore, and world; this answer covers making the session itself, moment to moment, engaging to play through, regardless of how invested players already are in the world.",
    },
    {
      with: "answer-enjoy-rpgs-again",
      reason:
        "That answer helps a player decide whether their own loss of enjoyment comes from workload, playstyle fit, or a need for a break; this answer helps a GM improve scene purpose, pacing, spotlight, and consequences for the table.",
    },
    {
      with: "answer-first-time-gm-hub",
      reason:
        "The hub page is the beginner's entry point covering the whole first-session path; this answer is the deeper, narrower technique page on session engagement specifically, that the hub links out to rather than restates.",
    },
    {
      with: "answer-run-scene-multiple-npcs",
      reason:
        "Both address table engagement during play, but this answer covers overall session pacing and player involvement, while the multiple-NPC answer specifically tackles the logistical challenge of running multiple characters in a single scene.",
    },
    {
      with: "answer-faster-exciting-combat",
      reason:
        "Session engagement covers pacing and involvement across all play modes; the combat-pacing answer focuses on reducing wait between turns while preserving tactical stakes within fights.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-gming-for-the-first-time",
  "how-do-i-run-a-successful-session-0",
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-handle-players-going-off-script-as-a-gm",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-you-use-player-backstories-in-an-rpg-campaign-world",
  "how-do-you-organise-npc-relationships",
  "how-do-you-make-a-boss-fight-memorable-in-a-tabletop-rpg",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-do-you-run-dnd-for-a-large-group-of-players",
  "how-do-i-make-combat-faster-without-making-it-less-exciting",
  "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-do-i-give-specialist-characters-spotlight",
  "how-long-should-a-ttrpg-session-be",
  "how-do-i-keep-players-engaged-during-other-players-turns-in-combat",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-get-my-friends-interested-in-playing-dnd",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
  "how-do-i-enjoy-tabletop-rpgs-again",
];

const summary: AnswerSummary = {
  slug: "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  question: "How do you make a tabletop RPG session more engaging?",
  kind: "framework",
  shortAnswer:
    "Engagement comes from meaningful choices, purposeful scenes, and shared spotlight, not from performance. Give players decisions with visible consequences, enter scenes late and leave once the interesting thing has happened, make sure every scene serves a decision, discovery, danger, relationship change, or consequence, and share spotlight deliberately rather than letting the loudest player fill every gap. Cut dead time such as repeated planning loops and unnecessary travel narration, alternate pressure with breathing room, and end sessions on momentum. None of this requires voices, acting skill, elaborate lore, or props; those can help but they are optional extras, not the source of engagement.",
  category: "running-the-game",
  publishedAt: "2026-09-12",
  labels: [],
  discovery: { ...{ userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Session engagement is structural, not a performance skill: scene purpose, pacing, spotlight, and choice consequences, plus a diagnostic for a flat table.",
  },
};

export default { summary, discovery, relatedAnswers };
