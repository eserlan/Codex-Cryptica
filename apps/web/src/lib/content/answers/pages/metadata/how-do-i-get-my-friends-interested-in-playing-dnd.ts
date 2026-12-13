import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-get-my-friends-interested-in-playing-dnd.ts reuses this summary.
 */
const discovery = {
  id: "answer-invite-friends-to-try-dnd",
  parentCluster: "getting-started",
  clusters: ["getting-started", "dnd-new-player"],
  primaryIntent:
    "how to get friends interested in playing dnd for the first time",
  intentAliases: [
    "how to convince friends to try dnd",
    "get friends into dnd",
    "first time dm friends not interested",
    "introduce beginners to dnd",
    "new dm low player enthusiasm",
    "how to invite friends to dnd",
    "friends curious about dnd not invested",
    "how to run dnd for reluctant friends",
  ],
  uniqueValue:
    "Solves the pre-game social challenge of inviting curious but uninvested friends, covering low-pressure framing, removing homework, props as invitations, and a friendship-fantasy one-session example with a meaningful choice, distinct from mid-campaign engagement or general session technique.",
  userJob: "understand",
  relatedIntents: [
    "answer-first-time-gm-hub",
    "answer-start-dnd-campaign",
    "answer-session-zero",
    "answer-player-engagement",
    "answer-session-engagement",
    "answer-new-dnd-player-first-game",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-first-time-gm-hub",
      reason:
        "That answer teaches any first-time GM how to run a first session; this answer solves the distinct pre-game invitation problem for a DM whose friends are only curious, covering buy-in, homework, and actual-play expectations before the table meets.",
    },
    {
      with: "answer-start-dnd-campaign",
      reason:
        "The D&D campaign start is about choosing premise, rules baseline, and a playable first situation for an intending group; this answer is about getting friends to agree to try that first session at all, including consent, scheduling, and homebrew framing for newcomers.",
    },
    {
      with: "answer-player-engagement",
      reason:
        "The player-engagement answer addresses ongoing disengagement with lore mid-campaign; this page addresses initial enthusiasm before play, where curiosity is a valid starting point and no DM can guarantee equal investment.",
    },
    {
      with: "answer-session-engagement",
      reason:
        "The session-engagement answer covers making play itself compelling once the group is at the table; this page is the earlier step of securing a low-pressure try-out and making the opening playable early in the session for beginners.",
    },
    {
      with: "answer-session-zero",
      reason:
        "Session 0 aligns an existing group on expectations and boundaries; this answer is the invitation that precedes it, about whether and how to propose a short first game to friends who have not yet committed.",
    },
    {
      with: "answer-new-dnd-player-first-game",
      reason:
        "That answer is for the new player learning what to do at their own first game; this answer is for the friend inviting them, covering how to frame the invitation, remove homework, and make a short try-out feel safe to accept.",
    },
    {
      with: "answer-introduce-children-to-dnd",
      reason:
        "This answer helps a DM invite curious friends to try D&D; the children-focused answer assumes children are ready to play and helps an adult teach and run their first session without overwhelming them.",
    },
    {
      with: "answer-pros-cons-becoming-dungeon-master",
      reason:
        "That answer weighs whether to take on the DM role at all; this answer assumes the reader has already chosen to try DMing and focuses on the specific social step of inviting curious friends to a first session.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-start-gming-for-the-first-time",
  "how-do-i-start-a-dnd-campaign",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-get-players-to-engage-with-my-campaign-world",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "what-should-a-new-dnd-player-know-before-their-first-game",
  "what-should-a-new-dnd-player-learn-first",
  "how-do-i-read-a-dnd-character-sheet-as-a-beginner",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "how-do-i-get-my-rpg-party-to-work-together",
  "where-do-i-start-if-i-have-never-played-a-tabletop-rpg",
];

const summary: AnswerSummary = {
  slug: "how-do-i-get-my-friends-interested-in-playing-dnd",
  question:
    "How do I get my friends interested in playing D&D for the first time?",
  kind: "framework",
  shortAnswer:
    "Do not ask your friends to care about your campaign before they have had a chance to enjoy playing it. Invite them to try a short, low-pressure adventure with a clear ending, let them help choose the premise and tone, and make their choices matter at the table. Send no required homework, treat actual-play shows as optional inspiration, and explain the rules as you play. Curiosity is a good starting point: enthusiasm may grow after the first session, and it is normal for it to differ from yours.",
  category: "getting-started",
  publishedAt: "2026-10-13",
  labels: ["fantasy"],
  discovery: discovery,
  seo: {
    description:
      "Invite curious friends to a low-pressure D&D try-out: short adventure, no homework, optional props, and a playable opening early in the session.",
  },
};

export default { summary, discovery, relatedAnswers };
