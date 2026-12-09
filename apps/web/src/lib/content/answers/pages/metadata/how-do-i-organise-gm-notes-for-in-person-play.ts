import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-i-organise-gm-notes-for-in-person-play.ts reuses this summary.
 */
const discovery = {
  id: "answer-in-person-gm-notes",
  parentCluster: "session-prep",
  primaryIntent: "organise gm notes and references for in-person play",
  intentAliases: [
    "how to organize gm notes for an in person rpg session",
    "digital vs paper gm notes",
    "tablet or laptop for dnd session notes",
    "best way to manage gm notes at the table",
    "what to bring to run an rpg in person",
    "gm session sheet template",
    "gm screen or binder for tabletop rpg",
  ],
  uniqueValue:
    "Splits the table setup into four jobs (prep and reference, session dashboard, live notes, campaign record), then compares paper, printed binder, tablet, laptop and hybrid on footprint, speed of access, searchability, screen barrier, offline reliability and rules weight, ending in a one-page session sheet built by copying out of any campaign file.",
  userJob: "adopt-workflow",
  relatedIntents: [
    "answer-session-prep",
    "answer-campaign-notes",
    "answer-campaign-manager-criteria",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-prepare-session-step-by-step",
      reason:
        "That page covers what to prepare before a session; this one covers how to organise notes and reference material at the table.",
    },
    {
      with: "answer-campaign-notes",
      reason:
        "That answer organises the whole campaign archive over years; this one covers the session-facing subset brought to one table and the hardware it is presented on. Different scope, and it explicitly says the table interface need not be the archive.",
    },
    {
      with: "answer-first-online-tabletop-rpg-session",
      reason:
        "That answer covers joining, tools and speaking norms for remote play. This one covers organising notes and references for a physical table, including the paper and device choices that work there.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-much-prep-do-you-need-for-an-rpg-session",
  "how-do-you-prep-a-weekly-rpg-session-quickly",
  "how-do-you-organise-rpg-campaign-notes",
  "what-should-i-look-for-in-an-rpg-campaign-manager",
  "how-do-you-keep-track-of-npcs-in-a-long-campaign",
  "how-do-you-recap-a-ttrpg-session",
  "how-do-i-start-gming-for-the-first-time",
  "how-do-i-prepare-an-rpg-session-step-by-step",
  "how-do-i-take-useful-rpg-notes-during-play",
  "how-do-i-organise-a-dnd-campaign",
  "how-do-i-prepare-a-dnd-session",
];

const summary: AnswerSummary = {
  slug: "how-do-i-organise-gm-notes-for-in-person-play",
  question:
    "How do I organise my GM notes and references when running an RPG in person?",
  kind: "comparison",
  shortAnswer:
    "Bring a session-facing subset to the table, not the whole campaign file: one page of what might matter tonight, a few reference pages you can reach without scrolling, somewhere to catch names and decisions as they happen, and a place the session gets filed afterwards. Paper, tablet and laptop all do that job, so choose by how fast you need an answer and how much screen you want sitting between you and the players.",
  category: "campaign-notes",
  publishedAt: "2026-09-22",
  labels: [],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "Compare paper, printed binders, tablets, laptops and hybrids on table space, speed of access, searchability and distraction, then build a one-page GM session sheet.",
  },
};

export default { summary, discovery, relatedAnswers };
