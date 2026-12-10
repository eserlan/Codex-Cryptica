import type { AnswerConfigInput, AnswerSummary } from "../../schema";

/**
 * Shared listing and discovery metadata. Edit these fields here;
 * the full article in ../how-can-i-make-free-custom-maps-for-online-tabletop-rpgs.ts reuses this summary.
 */
const discovery = {
  id: "answer-free-custom-maps-online-tabletop-rpgs",
  parentCluster: "adventure-mapping",
  clusters: ["adventure-mapping", "session-prep"],
  primaryIntent: "how can i make free custom maps for online tabletop rpgs",
  intentAliases: [
    "how to draw custom battle maps online for free",
    "free virtual whiteboard map for online rpgs",
    "how to make maps that work with a vtt",
    "map editor vs vtt difference",
    "blank grid map for online tabletop games",
  ],
  uniqueValue:
    "A zero-budget workflow that separates making a map, presenting it in a VTT, and drawing live in session, starting from a blank grid and draw tools and covering generators, tiles and imported images with scale, player-view and reuse-rights checks.",
  userJob: "create",
  relatedIntents: [
    "answer-rpg-map-making-tool-chooser",
    "answer-first-online-tabletop-rpg-session",
    "answer-immersive-handouts-online-rpg",
    "answer-huge-ruined-city-exploration",
  ],
  acknowledgedOverlap: [
    {
      with: "answer-rpg-map-making-tool-chooser",
      reason:
        "That chooser helps readers pick a map-making tool category for world, town, dungeon, hexcrawl and VTT jobs. This answer covers the zero-budget route the chooser assumes away: a blank grid with draw tools, free generators, tiles and imported images, plus the workflow for getting any of them onto a shared screen.",
    },
    {
      with: "answer-first-online-tabletop-rpg-session",
      reason:
        "That answer covers the whole first online session: voice, sheets, norms, handouts and pacing. This answer covers only the map: making or finding one for free, setting its scale, checking the player view and drawing during play.",
    },
  ],
} satisfies NonNullable<AnswerConfigInput["discovery"]>;

const relatedAnswers: string[] = [
  "what-rpg-map-making-tool-should-i-use",
  "how-do-i-run-my-first-online-tabletop-rpg-session",
  "how-do-i-give-players-immersive-handouts-in-an-online-rpg",
  "how-do-i-run-exploration-in-a-huge-ruined-city",
];

const summary: AnswerSummary = {
  slug: "how-can-i-make-free-custom-maps-for-online-tabletop-rpgs",
  question: "How can I make free custom maps for online tabletop RPGs?",
  kind: "how-to",
  shortAnswer:
    "You do not need a paid map editor or finished artwork. For most online sessions, a blank grid with simple draw tools in a virtual tabletop (VTT) works like the whiteboard at a physical table: sketch walls and terrain as lines and shapes, drop on tokens, and play. Make the map in whatever free tool suits the job, then run it in the VTT; those are two separate jobs, and the second one is often just showing a grid or an imported image at the right scale.",
  category: "session-prep",
  publishedAt: "2026-10-27",
  labels: [],
  discovery: discovery,
  seo: {
    description:
      "Learn free ways to make maps for online tabletop RPGs, from drawing on a blank grid to generators and imported maps, with an easy VTT workflow.",
  },
};

export default { summary, discovery, relatedAnswers };
