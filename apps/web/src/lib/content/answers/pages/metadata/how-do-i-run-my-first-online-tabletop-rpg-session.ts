import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-run-my-first-online-tabletop-rpg-session.ts reuses this summary.
 */
const discovery = {
  id: "answer-first-online-tabletop-rpg-session",
  parentCluster: "session-prep",
  clusters: ["session-prep"],
  primaryIntent: "how do i run my first online tabletop rpg session",
  intentAliases: [
    "how to run an rpg session online for the first time",
    "first online dnd session setup",
    "how to gm online with discord and a virtual tabletop",
    "online rpg session checklist for gms",
    "moving an in person rpg group online",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A transition guide for experienced in person game masters: the smallest workable online setup by job, a direct answer on using one voice program plus one map program, a short technical rehearsal, online speaking norms, pacing changes, and a timed preflight with a worked four player session.",
  relatedIntents: [
    "answer-immersive-handouts-online-rpg",
    "answer-session-zero",
    "answer-prepare-session-step-by-step",
    "answer-share-worldbuilding-notes",
    "answer-track-monsters-initiative-hit-points-dnd-combat",
    "answer-find-rpg-group",
    "answer-session-engagement",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-session-zero",
      reason:
        "Session Zero covers aligning a group on premise, boundaries and party connections before a campaign. This answer covers the technical setup, speaking norms and pacing for an experienced game master running online for the first time, and restates a Session Zero agreement online rather than replacing it.",
    },
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "That answer covers preparing adventure content for a session in any setting. This answer covers the online layer only: tools by job, joining and audio checks, handout timing, verbal signals and scene pacing for remote play.",
    },
    {
      with: "answer-session-engagement",
      reason:
        "That answer covers making session content engaging in general. This answer covers the narrower remote causes of drifting attention: invisible cues, description length, check-ins and tool switching during online play.",
    },
    {
      with: "answer-in-person-gm-notes",
      reason:
        "That answer covers organising notes and references for a physical table. This answer covers moving an experienced game master online: voice and map tools, joining checks, verbal signals and remote pacing.",
    },
    {
      with: "answer-track-monsters-initiative-hit-points-dnd-combat",
      reason:
        "That answer covers tracking initiative, hit points, Armour Class and conditions during a D&D fight, including in an online setup. This answer covers the whole first online session: choosing tools, rehearsal, norms, handouts and pacing beyond combat.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
  "how-do-i-run-a-successful-session-0",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "should-i-share-worldbuilding-notes-with-my-players",
  "how-do-i-track-monsters-initiative-and-hit-points-in-dnd-combat",
  "how-do-i-find-a-tabletop-rpg-group-to-play-with",
  "how-do-you-make-a-tabletop-rpg-session-more-engaging",
  "how-can-i-make-free-custom-maps-for-online-tabletop-rpgs",
  "how-do-i-plan-a-one-shot-rpg-session",
];

const summary: AnswerSummary = {
  slug: "how-do-i-run-my-first-online-tabletop-rpg-session",
  question: "How do I run my first online tabletop RPG session?",
  kind: "how-to",
  shortAnswer:
    "Start with voice chat everyone can hear clearly, character sheets in whatever tool your players already use, and a shared map or virtual tabletop (VTT) only for scenes that need one. Two programs with separate jobs, such as one for voice and one for maps, is a normal setup, not too much. Run a short technical rehearsal before the first session, agree how people will signal, take turns and take breaks, and keep every other tool out until play shows you need it.",
  category: "session-prep",
  publishedAt: "2026-10-19",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Run your first online RPG session with voice, sheets and one map tool only when needed. Two programs is fine. Preflight checklist and worked example included.",
  },
};

export default { summary, discovery, relatedAnswers };
