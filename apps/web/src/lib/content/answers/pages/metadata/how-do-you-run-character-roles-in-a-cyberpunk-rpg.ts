import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-do-you-run-character-roles-in-a-cyberpunk-rpg.ts reuses this summary.
 */
const discovery = {
  id: "answer-cyberpunk-party-roles",
  parentCluster: "cyberpunk-party-roles",
  primaryIntent: "how do you run character roles in a cyberpunk rpg",
  intentAliases: [
    "how do i run the different specialist roles in a cyberpunk rpg",
    "how to run cyberpunk character roles",
    "cyberpunk party roles guide for gms",
    "how to run a fixer at the table",
  ],
  userJob: "adopt-workflow",
  uniqueValue:
    "A cross-system framework that ties each cyberpunk specialist's action to the shared physical scene, gives every role one GM technique and one realistic failure mode, and shows the roles colliding inside a single worked mission with consequences that follow the whole crew.",
  relatedIntents: [
    "for-cyberpunk-red",
    "answer-cyberpunk-city-district",
    "answer-run-heist-in-tabletop-rpg",
    "answer-party-cohesion",
    "answer-run-hackers-netrunners",
    "answer-specialist-character-spotlight",
    "answer-run-scene-multiple-npcs",
    "example-nkiru-okafor",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-specialist-character-spotlight",
      reason:
        "The spotlight answer offers scene structures for any specialist role across genres; this answer gives cyberpunk-specific techniques and failure modes for a broader crew of distinct archetypes.",
    },
    {
      with: "answer-run-hackers-netrunners",
      reason:
        "This cyberpunk roles answer summarises what each crew archetype contributes; the hacker answer is a focused procedure for running digital scenes across genres without leaving the physical crew idle.",
    },
    {
      with: "for-cyberpunk-red",
      reason:
        "The /for page shows how Codex organises a Cyberpunk RED campaign's fixers, gigs, and factions as a workflow; this answer teaches the table technique for running each crew role's turn in a scene, independent of any tool or system.",
    },
    {
      with: "answer-cyberpunk-city-district",
      reason:
        "The district answer builds the location and pressures a cyberpunk scene happens inside; this answer covers how the crew's specialist roles behave once they are standing in it.",
    },
    {
      with: "answer-run-heist-in-tabletop-rpg",
      reason:
        "The heist answer structures a single score into four phases; this answer covers what each specialist role contributes inside any cyberpunk scene, heist or otherwise.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "how-do-i-give-specialist-characters-spotlight",
  "how-do-i-run-a-journalist-or-media-character-in-an-rpg",
  "how-do-i-run-hackers-or-netrunners-without-splitting-the-party",
  "how-do-you-run-a-heist-in-a-tabletop-rpg",
  "how-do-i-get-my-rpg-party-to-work-together",
  "how-to-create-a-cyberpunk-city-district",
  "how-do-you-run-a-scene-with-multiple-npcs",
  "how-to-write-an-in-world-newspaper-for-an-rpg",
  "how-do-i-run-a-diplomat-noble-or-courtier-in-an-rpg",
  "how-do-i-run-common-character-roles-in-a-sci-fi-or-space-opera-rpg",
  "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
  "what-rpg-systems-work-best-for-a-gta-style-campaign",
];

const summary: AnswerSummary = {
  slug: "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
  question: "How do you run character roles in a cyberpunk RPG?",
  kind: "framework",
  shortAnswer:
    "Run each cyberpunk specialist role by tying its objective to something the whole crew can see happening in the room, rather than to a private side scene that leaves the table waiting. A netrunner's slice can open a door the crew is standing at, a fixer's favour can carry a cost that surfaces later, and a solo's combat skill can support the crew's plan rather than replace it. Give each role a concrete way to change a scene and a realistic way it can go wrong, then let those roles collide inside a shared job.",
  category: "running-the-game",
  publishedAt: "2026-09-23",
  labels: ["cyberpunk"],
  discovery: { ...{ clusters: [] }, ...discovery },
  seo: {
    description:
      "A cross-system guide to running the netrunner, fixer, journalist, corporate insider, support specialist, solo, driver, and face at the table, with a worked mission and prep checklist.",
  },
};

export default { summary, discovery, relatedAnswers };
