import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-create-a-fantasy-city-that-feels-alive.ts reuses this summary.
 */
const discovery = {
  id: "answer-living-fantasy-city",
  parentCluster: "settlement-creation",
  clusters: ["rumour", "settlement-creation"],
  primaryIntent: "how to create a fantasy city that feels alive",
  intentAliases: [
    "how to make a fantasy city feel lived in",
    "fantasy city worldbuilding ideas",
    "how to make an rpg city feel alive",
  ],
  uniqueValue:
    "A table-facing method for making a city visibly active: daily rhythms, public spaces, competing groups, local pressure, owned rumours, and small changes that persist after player choices.",
  userJob: "create",
  relatedIntents: [
    "answer-settlement-contents",
    "answer-single-city-campaign",
    "answer-create-fantasy-town-rumours",
    "generator-settlement",
    "generator-npc",
    "generator-faction",
    "generator-rumour",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-settlement-contents",
      reason:
        "The settlement answer identifies the locations, people, economy, and problem needed to prepare a place. This answer shows how to make those prepared elements visibly active and changing during play.",
    },
    {
      with: "answer-single-city-campaign",
      reason:
        "The one-city campaign answer structures a whole campaign around recurring districts, cast, consequences, and layered secrets. This answer is a session-facing method for showing a city's ordinary activity and short-term changes.",
    },
    {
      with: "answer-create-fantasy-town-rumours",
      reason:
        "The rumour answer designs individual claims, sources, and consequences. This answer places rumours among the routines, public spaces, and competing groups that make a whole city feel active.",
    },
    {
      with: "answer-geographically-realistic-town-village",
      reason:
        "This answer makes a prepared city feel active through routines, groups, pressures, and visible change; the geography answer explains how water, terrain, routes, and growth shape its physical layout.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const summary: AnswerSummary = {
  slug: "how-do-you-create-a-fantasy-city-that-feels-alive",
  question: "How do you create a fantasy city that feels alive?",
  kind: "framework",
  shortAnswer:
    "Make a fantasy city feel alive by showing what its people do repeatedly, what they are worried about today, and how yesterday's events have changed the streets. Give each district a daily rhythm, put competing groups in public view, let rumours travel through recognisable places, and change familiar details after the party acts. Players believe in a city when it carries on around them and remembers their presence.",
  category: "worldbuilding",
  publishedAt: "2026-09-10",
  labels: ["fantasy", "rumour"],
  discovery: discovery,
  seo: {
    description:
      "Make a fantasy city feel alive with daily routines, competing groups, local pressure, public spaces, rumours, and visible change after player choices.",
  },
};

export default { summary, discovery };
