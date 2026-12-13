import type { LandingPageConfig } from "../schema";

export const crimeSandboxCampaigns: LandingPageConfig = {
  slug: "crime-sandbox-campaigns",
  kind: "use-case",
  theme: "modern",
  hub: "modern",
  seo: {
    title: "Codex Cryptica for Crime Sandbox Campaigns",
    description:
      "Prep a modern crime sandbox RPG: connect districts, crews and contacts, plan the next score, and keep track of heat, debts and grudges between sessions.",
    image: "https://assets.codexcryptica.com/og/crime-sandbox-campaigns.jpg",
    imageAlt:
      "A crew of three faces a developer's representative and two associates on a rain-wet canal quay outside a brick music venue",
  },
  hero: {
    eyebrow: "Crime & Urban Sandbox Campaigns",
    title: "Codex Cryptica for Crime Sandbox Campaigns",
    tagline:
      "Build the city, plan the score, and remember who the crew crossed to pull it off.",
    problemStatement:
      "The score takes one session. The fallout takes the rest of the campaign. Three weeks later the crew walks back into the neighbourhood and you need to know who they still owe, which detective has their description, what the rival crew took while they were lying low, and why the bar owner no longer returns their calls. Spread across session notes, that is the part that gets forgotten, and it is the part that makes a crime sandbox feel alive.",
  },
  useCases: [
    {
      title: "Prep the City by District",
      description:
        "Start with a few blocks, each with a place the crew will go back to, someone who runs it and a problem that is getting worse. Link them as you go, and the graph shows how the neighbourhood fits together.",
      icon: "icon-[lucide--map-pin]",
    },
    {
      title: "Keep Crews and Contacts Straight",
      description:
        "Give every gang, firm and fixer a goal, a rival and a face the players know. The relationship graph shows who answers to whom before you decide who picks up the phone.",
      icon: "icon-[lucide--users]",
    },
    {
      title: "Plan the Next Score From What Exists",
      description:
        "Draft a job around a target, a client and a complication, then connect it to the people already in your city, so a successful score always costs somebody you can name.",
      icon: "icon-[lucide--target]",
    },
    {
      title: "Record the Heat and the Grudges",
      description:
        "Note what changed on the person, place or crew it happened to. Codex Cryptica does not run a wanted-level system for you; it keeps your table's rulings where you will find them next session.",
      icon: "icon-[lucide--siren]",
    },
  ],
  exampleGraph: {
    title: "One Job in North Quay, and Everyone It Touches",
    description:
      "An original example: a threatened music venue offers the crew work, and each person with a stake in the building is one link away.",
    badgeLabel: "Neighbourhood Web",
    steps: [
      {
        label: "The Tidehouse",
        sublabel: "Music Venue • North Quay",
        category: "location",
      },
      {
        label: "Nadia Roe",
        sublabel: "Owner • Hired the crew",
        relation: "Run by",
        category: "character",
      },
      {
        label: "Dock Collective",
        sublabel: "Residents and traders",
        relation: "Backed by",
        category: "faction",
      },
      {
        label: "Corran Developments",
        sublabel: "Wants the building",
        relation: "Wanted by",
        category: "faction",
      },
      {
        label: "The Disputed Lease",
        sublabel: "The score",
        relation: "Needs",
        category: "item",
      },
      {
        label: "The Office Break-In",
        sublabel: "Heat • Last session",
        relation: "Blamed for",
        category: "event",
      },
    ],
  },
  recommendedTools: [
    {
      title: "Faction Generator",
      description:
        "Draft a crew or front business with a goal, a rival and something it is about to try.",
      href: "/generators/faction",
      badge: "Generator",
    },
    {
      title: "NPC Generator",
      description:
        "Create the fixer, the informant and the officer who will not let it go, each with a motive.",
      href: "/generators/npc",
      badge: "Generator",
    },
    {
      title: "Heist Generator",
      description:
        "Get a target with its security, the complications that turn the plan into a session and a getaway.",
      href: "/generators/heist",
      badge: "Generator",
    },
    {
      title: "Rumour Generator",
      description:
        "Put word on the street about the next job, not all of it accurate, with what is really happening kept for the GM.",
      href: "/generators/rumour",
      badge: "Generator",
    },
    {
      title: "Crime Campaign Guides",
      description:
        "Follow the topic hub from choosing a system through city design, rival crews, heat and solo play.",
      href: "/topics/crime-campaigns",
      badge: "Topic hub",
    },
    {
      title: "Run a GTA-Inspired Tabletop Campaign",
      description:
        "Set the tone, invent your own city and establish a job loop that can run for months.",
      href: "/answers/how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
      badge: "Guide",
    },
    {
      title: "Handle Heat and Wanted Levels",
      description:
        "Make police and underworld attention a pressure the players can see and act on.",
      href: "/answers/how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
      badge: "Guide",
    },
    {
      title: "Run a Crime Sandbox Solo",
      description:
        "Playing without a group? Use an oracle for the city's answers and a journal for what it remembers.",
      href: "/answers/how-do-you-run-a-solo-crime-sandbox-rpg",
      badge: "Solo play",
    },
    {
      title: "Codex Cryptica for Sandbox Campaigns",
      description:
        "Running a player-driven game without the crime? The general sandbox workflow works in any genre.",
      href: "/for/sandbox-campaigns",
      badge: "Guide",
    },
  ],
  cta: {
    title: "Build the First Block",
    description:
      "One venue, one owner, one person who wants it gone. Add the rest as the crew goes looking.",
    buttonText: "Start Building Free",
    buttonHref: "/",
  },
  disclaimer:
    "Codex Cryptica is not affiliated with or endorsed by Rockstar Games or Take-Two Interactive. Grand Theft Auto is their trademark and is mentioned only as a source of inspiration.",
};
