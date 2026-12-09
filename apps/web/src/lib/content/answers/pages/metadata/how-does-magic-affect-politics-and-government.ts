import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-does-magic-affect-politics-and-government.ts reuses this summary.
 */
const discovery = {
  id: "answer-magic-affects-politics-and-government",
  parentCluster: "worldbuilding",
  clusters: ["worldbuilding"],
  primaryIntent: "how does magic affect politics and government",
  intentAliases: [
    "how magic shapes politics in fantasy",
    "magic and government in worldbuilding",
    "magical politics and court mages guide",
    "how magic changes governance in dnd",
    "fantasy politics with teleportation and mind magic",
  ],
  userJob: "understand",
  uniqueValue:
    "A GM-facing framework that turns each magical capability into control, fear and counters, covering courts, licensing, policing, succession, logistics, warfare and anti-magic institutions.",
  relatedIntents: [
    "answer-create-magic-system",
    "answer-fantasy-city-defence-flight-teleportation",
    "answer-fantasy-faction",
    "answer-constitutional-crisis-or-coup",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-create-magic-system",
      reason:
        "The magic-system answer designs magical rules, costs and limits; this answer assumes those capabilities exist and traces who controls, regulates and counters them through political institutions.",
    },
    {
      with: "answer-magic-creates-social-classes-and-inequality",
      reason:
        "This answer follows magic through courts, law, succession and state offices; the social-classes answer follows the same capabilities through schooling, wealth, work and everyday status across households and regions.",
    },
    {
      with: "answer-fantasy-city-defence-flight-teleportation",
      reason:
        "The city-defence answer designs physical and magical countermeasures to aerial and teleport threats; this answer examines how those capabilities reshape political power and institutions.",
    },
    {
      with: "answer-constitutional-crisis-or-coup",
      reason:
        "The crisis answer structures a single struggle over constitutional legitimacy; this answer explains the wider effects of magic on government, succession and public institutions.",
    },
    {
      with: "resource-castle-floorplans",
      reason:
        "The resource page curates castle layout references; this answer helps GMs reason about magical power and political institutions across a setting.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-you-create-a-magic-system",
  "how-do-i-run-political-intrigue-and-faction-play",
  "how-do-you-create-a-fantasy-faction",
  "how-do-i-build-a-believable-constitutional-crisis-or-coup",
  "how-do-you-create-a-believable-fictional-religion",
  "how-do-you-create-a-secret-society-for-an-rpg-campaign",
  "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
  "how-do-you-create-a-pantheon",
  "how-does-magic-create-social-classes-and-inequality",
  "how-common-should-magic-be-in-a-fantasy-world",
  "how-does-magic-change-society-in-a-fantasy-world",
  "how-does-magic-change-warfare",
  "how-do-characters-learn-and-improve-their-magic",
  "how-do-you-create-an-original-magic-system",
  "how-do-you-find-loopholes-in-a-magic-system",
  "what-are-interesting-costs-of-using-magic",
  "what-are-the-different-types-of-magic-systems",
  "how-do-you-make-a-magic-system-internally-consistent",
];

const summary: AnswerSummary = {
  slug: "how-does-magic-affect-politics-and-government",
  question: "How does magic affect politics and government?",
  kind: "framework",
  shortAnswer:
    "Magic does not automatically create a magocracy. It forces every government to answer who may use each capability, who fears it enough to pay for a counter, and what public institution makes that answer visible and enforceable. A single truth reader reshapes trials, a guild that can teleport reshapes taxation and troop movement, and a handful of charmers reshapes succession and policing, so build politics around control, fear and counters rather than raw power alone.",
  category: "worldbuilding",
  publishedAt: "2026-10-02",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Turn magical capabilities into political consequences: courts, licences, policing, succession, logistics, warfare and counters, for rare and common magic.",
  },
};

export default { summary, discovery, relatedAnswers };
