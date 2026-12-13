import type { DiscoveryEntryInput } from "../schema";

/**
 * Topic hubs (`/topics/[slug]`).
 *
 * Dedicated entry points for coherent content clusters (#3118).
 * Bridges related Answers, Examples, and Generators into an interconnected
 * topic graph for human discovery, classic search engines, and AI retrieval.
 */
export const topicEntries: DiscoveryEntryInput[] = [
  {
    id: "topic-heists",
    pageKind: "hub",
    canonicalPath: "/topics/heists",
    primaryIntent: "tabletop rpg heist hub and resources",
    intentAliases: [
      "rpg heist topic hub",
      "tabletop heist resources",
      "designing and running rpg heists",
      "ttrpg heist hub",
      "rpg heist guides and generators",
    ],
    userJob: "navigate",
    uniqueValue:
      "Curates the complete RPG heist cluster in one crawlable hub, connecting the four-phase running framework, target design checklist, genre-specific worked examples, and generation tools.",
    parentCluster: "heist",
    clusters: ["heist", "adventure-mapping"],
    relatedIntents: [
      "generator-heist",
      "answer-run-heist-in-tabletop-rpg",
      "answer-heist-target-design",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-puzzles",
    pageKind: "hub",
    canonicalPath: "/topics/puzzles",
    primaryIntent: "tabletop rpg puzzle hub and resources",
    intentAliases: [
      "rpg puzzle topic hub",
      "tabletop puzzle resources",
      "designing and running rpg puzzles",
      "ttrpg puzzle hub",
      "rpg puzzle guides and generators",
    ],
    userJob: "navigate",
    uniqueValue:
      "Curates the RPG puzzle cluster in one crawlable hub, connecting the stall-proof design guide, the hint ladder, genre-specific worked examples with alternate solutions, and the puzzle generator.",
    parentCluster: "puzzle-design",
    clusters: ["puzzle"],
    relatedIntents: [
      "generator-puzzle",
      "answer-rpg-puzzles",
      "answer-rpg-puzzle-hints",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-solo-rpg",
    pageKind: "hub",
    canonicalPath: "/topics/solo-rpg",
    primaryIntent: "solo rpg play hub and resources",
    intentAliases: [
      "solo rpg topic hub",
      "playing rpgs alone resources",
      "solo ttrpg guides and generators",
      "solo roleplaying tools and oracles",
      "solo rpg tools oracles generators and guides",
    ],
    audience: "Players who want to run tabletop RPGs without a game master",
    userJob: "navigate",
    uniqueValue:
      "Curates the solo play cluster in one crawlable hub with a beginner path from starting out, through oracles and generated uncertainty, to consequences and a campaign log. It is a navigator that sits alongside established solo systems rather than replacing them, distinct from the system comparison in the solo system-selection answer and the notes focus of /for/solo-worldbuilding.",
    parentCluster: "solo-rpg",
    clusters: ["solo-rpg"],
    relatedIntents: [
      "answer-solo-rpg-system-selection",
      "for-solo-worldbuilding",
      "generator-rumour",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-pirates-high-seas",
    pageKind: "hub",
    canonicalPath: "/topics/pirates",
    primaryIntent: "pirate and high seas campaign guide hub",
    intentAliases: [
      "pirate campaign guides and resources",
      "high seas rpg campaign guides",
      "pirate campaign answers",
    ],
    audience: "Game masters planning pirate or high-seas campaigns",
    userJob: "navigate",
    uniqueValue:
      "Connects practical answers for choosing a system, exploration, sea travel, ship combat, islands and ports, and rival factions with the existing starter-ship guide, campaign page, pirate generators, and a worked adventure example. This is a guide navigator, distinct from the campaign-management focus of /for/pirates-high-seas and the content-creation focus of /generators/pirate.",
    parentCluster: "pirates-high-seas",
    clusters: ["pirate", "pirates-high-seas"],
    relatedIntents: [
      "for-pirates-high-seas",
      "hub-pirate",
      "answer-starter-ship-pirate",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-dnd",
    pageKind: "hub",
    canonicalPath: "/topics/dnd",
    primaryIntent: "help running dnd as a dungeon master",
    intentAliases: [
      "dnd dm help",
      "dungeon master help hub",
      "i am running dnd what do i need",
      "dnd gm resources",
    ],
    audience: "Dungeon Masters running D&D",
    userJob: "navigate",
    uniqueValue:
      "A task-first hub organised by what a D&D Dungeon Master is trying to do (start, prep, build, run, world-build, track), routing to existing system-neutral Answers, generators and the Session Prep Builder. It is a navigator, distinct from the product positioning of /for/dungeons-and-dragons.",
    parentCluster: "system-guides",
    relatedIntents: [
      "for-dungeons-and-dragons",
      "tools-session-prep-builder",
      "answer-prepare-session-step-by-step",
      "topic-dnd-beginners",
      "topic-new-gm",
    ],
    acknowledgedOverlap: [
      {
        with: "topic-new-gm",
        reason:
          "The new GM hub guides first-time Game Masters through one first session across RPG systems; this D&D hub remains a job-based reference for ongoing Dungeon Master work.",
      },
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-new-gm",
    pageKind: "hub",
    canonicalPath: "/topics/new-gm",
    primaryIntent: "new game master first session learning path",
    intentAliases: [
      "new gm guide",
      "how to start game mastering a tabletop rpg",
      "first time gm session checklist",
      "beginner game master resources",
    ],
    audience:
      "People preparing to run their first tabletop roleplaying game, regardless of ruleset",
    userJob: "navigate",
    uniqueValue:
      "A five-step, system-neutral first-session journey from choosing a starter adventure through Session 0, preparation, improvisation and recap. It curates existing Answers and a practical prep tool rather than replacing the first-time GM how-to Answer or competing with the D&D-specific DM hub.",
    parentCluster: "beginner-gm",
    clusters: ["beginner-entry", "gm-skills"],
    relatedIntents: [
      "topic-dnd",
      "topic-dnd-beginners",
      "tools-session-prep-builder",
      "answer-first-time-gm-hub",
    ],
    acknowledgedOverlap: [
      {
        with: "answer-first-time-gm-hub",
        reason:
          "The Answer teaches the basics of becoming a GM in one article; this topic hub sequences several established Answers and a prep tool into a complete first-session path.",
      },
      {
        with: "topic-dnd",
        reason:
          "The D&D hub is a system-specific reference for established DM jobs; this hub is a beginner-first learning sequence for any tabletop RPG.",
      },
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-dnd-beginners",
    pageKind: "hub",
    canonicalPath: "/topics/dnd-beginners",
    primaryIntent: "dnd for beginners what new players need to know",
    intentAliases: [
      "dnd for beginners",
      "beginner dnd guide",
      "what do i need to know before playing dnd",
      "dnd basics for new players",
      "dnd beginner hub",
    ],
    audience: "New players playing Dungeons & Dragons for the first time",
    userJob: "navigate",
    uniqueValue:
      "A player-first learning path through the core table conversation, character-sheet orientation, dice literacy, and combat turns, distinguishing what to learn immediately from what can wait, and routing between validated beginner guides without reading like a rules manual.",
    parentCluster: "dnd-new-player",
    clusters: ["dnd-new-player", "beginner-entry"],
    relatedIntents: [
      "topic-dnd",
      "answer-new-dnd-player-first-game",
      "answer-read-dnd-character-sheet-beginner",
      "answer-which-dice-to-roll-in-dnd",
      "answer-what-can-i-do-on-my-turn-in-dnd-combat",
      "answer-bring-to-first-dnd-game",
      "answer-new-dnd-player-learn-first",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-star-systems",
    pageKind: "hub",
    canonicalPath: "/topics/star-systems",
    primaryIntent: "sci-fi star system campaign building hub",
    intentAliases: [
      "sci-fi campaign building guides",
      "space rpg star system learning path",
      "building a sci-fi rpg campaign setting",
      "sci-fi star system campaign resources",
    ],
    userJob: "navigate",
    uniqueValue:
      "A navigator and learning path for building a playable sci-fi star system campaign, from destinations and routes to factions and a flashpoint. It links the guides and generators in order, distinct from /generators/star-system (creates a system), the star-system answer (one framework) and /generators/sci-fi (a list of generators).",
    parentCluster: "cosmography",
    relatedIntents: [
      "generator-star-system",
      "answer-create-sci-fi-star-system",
      "hub-sci-fi",
      "for-space-opera",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-magic-systems",
    pageKind: "hub",
    canonicalPath: "/topics/magic-systems",
    primaryIntent: "magic systems worldbuilding hub and guides",
    intentAliases: [
      "magic systems topic hub",
      "create evaluate and develop magic systems",
      "ttrpg magic system guides and tools",
      "hard soft and hybrid magic systems hub",
    ],
    audience:
      "Worldbuilders, fiction writers, and tabletop RPG game masters designing or running magic",
    userJob: "navigate",
    uniqueValue:
      "Curates Codex Cryptica's magic-system guides into three pathways — Creation, Evaluation & Mechanics, and World & Societal Consequences — framing hard, soft and hybrid magic against author intent alongside an original worked example and live tools.",
    parentCluster: "magic-systems",
    clusters: ["magic-systems", "worldbuilding"],
    relatedIntents: [
      "answer-hard-vs-soft-magic-systems",
      "answer-create-magic-system",
      "answer-interesting-costs-of-using-magic",
      "answer-magic-system-limitations",
      "answer-find-loopholes-in-a-magic-system",
      "resource-magic-system-evaluation-worksheet",
      "answer-how-does-magic-change-society-in-a-fantasy-world",
      "answer-how-common-should-magic-be-in-a-fantasy-world",
      "answer-magic-affects-politics-and-government",
      "answer-magic-creates-social-classes-and-inequality",
      "answer-magic-discovery-origin",
      "answer-create-original-magic-system",
      "answer-how-do-characters-learn-and-improve-their-magic",
      "answer-balance-magic-system",
      "for-fantasy-worldbuilding",
      "generator-magic-item",
      "tools-idea-developer",
    ],
    indexable: true,
    status: "live",
  },
  {
    id: "topic-crime-campaigns",
    pageKind: "hub",
    canonicalPath: "/topics/crime-campaigns",
    primaryIntent: "tabletop rpg crime campaign guides and resources",
    intentAliases: [
      "crime campaign topic hub",
      "urban crime sandbox rpg resources",
    ],
    audience: "Game masters and solo players preparing modern crime campaigns",
    userJob: "navigate",
    uniqueValue:
      "Connects the modern crime campaign and system chooser with city and underworld design, rival factions, fictional heat mechanics and solo play, organised by the reader's next campaign task. The heist hub instead focuses on individual scores; the sandbox landing page focuses on campaign management across genres.",
    parentCluster: "crime-campaigns",
    clusters: ["crime-campaigns"],
    relatedIntents: [
      "answer-gta-inspired-tabletop-campaign",
      "answer-gta-style-campaign-system-selection",
      "answer-criminal-underworld",
      "answer-open-world-urban-sandbox",
      "answer-wanted-levels-heat-tabletop-rpg",
      "answer-memorable-criminal-factions-rival-gangs",
      "answer-run-solo-crime-sandbox-rpg",
      "answer-run-chase-in-tabletop-rpg",
      "topic-heists",
      "topic-solo-rpg",
      "for-sandbox-campaigns",
    ],
    indexable: true,
    status: "live",
    acknowledgedOverlap: [
      {
        with: "topic-heists",
        reason:
          "The heist hub navigates single-score preparation across genres; the crime hub navigates modern city campaigns, recurring jobs and consequences between them.",
      },
      {
        with: "topic-solo-rpg",
        reason:
          "The solo hub covers general solo play; the crime hub covers a genre-specific campaign with solo play as one optional pathway.",
      },
    ],
  },
  {
    id: "topics-index",
    pageKind: "index",
    canonicalPath: "/topics",
    primaryIntent: "tabletop rpg topic hubs directory",
    intentAliases: ["rpg topic hubs", "ttrpg campaign topics list"],
    userJob: "navigate",
    uniqueValue:
      "Lists every live topic hub (heists, puzzles, pirates, solo play, D&D, star systems, magic systems, crime campaigns) in one crawlable directory so a reader can choose a campaign theme and reach its guides, examples and generators. /explore is the site-wide portal to every section; this page covers only topic hubs.",
    relatedIntents: ["explore-index"],
    indexable: true,
    status: "live",
    acknowledgedOverlap: [
      {
        with: "explore-index",
        reason:
          "explore-index is the site-wide navigation portal for every section; topics-index lists only topic hubs and is the parent that hub breadcrumbs point to.",
      },
    ],
  },
];
