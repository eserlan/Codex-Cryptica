import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-many-random-encounters-during-rpg-travel.ts reuses this summary.
 */
const discovery = {
  id: "answer-encounter-frequency-travel",
  parentCluster: "encounter-design",
  primaryIntent: "how many random encounters during rpg travel",
  intentAliases: [
    "how often should random encounters happen during travel",
    "random encounter frequency rpg travel",
    "how many encounters per week of travel rpg",
  ],
  uniqueValue:
    "Pacing heuristics for how often random encounters should occur during RPG travel, separating frequency from scene duration, budgeting substantial scenes by table time, and showing a worked three-week journey with quiet travel and two consequential scenes.",
  relatedIntents: [
    "answer-travel-interesting",
    "answer-random-encounter",
    "answer-point-crawl",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-random-encounter",
      reason:
        "Encounter design concerns what makes a single random encounter worth playing; this answer concerns how often encounters of any quality should occur during travel and how much table time each should receive.",
    },
    {
      with: "answer-travel-interesting",
      reason:
        "The travel framework concerns how to structure an engaging journey with routes, roles, and costs; this answer concerns the narrower pacing decision of encounter frequency and scene budgeting along the way.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
  "what-makes-a-good-random-encounter",
  "point-crawl-vs-hex-crawl",
  "what-is-a-point-crawl",
];

const summary: AnswerSummary = {
  slug: "how-many-random-encounters-during-rpg-travel",
  question: "How many random encounters should you use during RPG travel?",
  kind: "framework",
  shortAnswer:
    "As a pacing heuristic, start with roughly one substantial encounter per week of travel, not a rule. Some weeks should pass without incident, and a dangerous or unfamiliar route can support two or three in a week when each one offers a real choice. Decide first how much table time the journey deserves, then spend that time on a small number of scenes. A sighting, rumour, or brief choice can stay brief, and many rolled prompts work best as colour or foreshadowing instead of a full encounter.",
  category: "adventure-design",
  publishedAt: "2026-10-25",
  labels: [],
  discovery: { ...{ clusters: [], userJob: "understand" }, ...discovery },
  seo: {
    description:
      "Roughly one substantial encounter per travel week, with quiet weeks included. Rates by journey type, a scene budget method, and a worked three-week example.",
  },
};

export default { summary, discovery, relatedAnswers };
