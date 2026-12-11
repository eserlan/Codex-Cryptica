import type { TopicJobHubConfig } from "./job-hub-types";

export const CRIME_CAMPAIGNS_TOPIC_CONFIG = {
  slug: "crime-campaigns",
  canonicalPath: "/topics/crime-campaigns",
  label: "modern",
  jobsNavLabel: "Crime campaign pathways",
  title: "Crime & Urban Sandbox Campaigns",
  metaTitle: "Crime & Urban Sandbox RPG Campaigns | Codex Cryptica",
  description:
    "Build a modern tabletop crime sandbox: choose a system, create a city and rival crews, run jobs, track heat, and play solo.",
  leadParagraph:
    "A crime sandbox works when the city keeps moving after the characters finish a job. Begin with a system and a small cast, establish what rival crews want, and let each session leave a trace in the neighbourhoods the players return to. Whether your inspiration is Grand Theft Auto or a crime drama, these guides help you build an original tabletop campaign rather than recreate a video game.",
  ogImage:
    "https://assets.codexcryptica.com/og/how-do-you-run-a-gta-inspired-tabletop-rpg-campaign.jpg",
  ogImageAlt:
    "Original coastal fictional city at golden hour with palm boulevard, canal bridges, harbour cranes, hill houses, and a small crew beside an older saloon car",
  heroImage: {
    src: "https://assets.codexcryptica.com/topics/crime-campaigns-hero.jpg",
    alt: "A crew of four leans over a hand-drawn street map under a work lamp on a night-time rooftop, with harbour cranes, canal bridges and a waiting saloon car in the rain-soaked coastal city below",
    width: 1600,
    height: 900,
  },
  primaryCta: {
    heading: "Start with the city and its crews",
    body: "Choose a campaign premise before writing a long plot. Start with the campaign guide, then draft a faction whose goal gives the players a reason to act. Keep the people and relationships worth revisiting in your campaign vault.",
    action: {
      label: "Create a faction",
      href: "/generators/faction",
    },
    supportingLinks: [
      {
        href: "/answers/how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
        title: "Run a GTA-inspired tabletop campaign",
        badge: "Start here",
        description:
          "Set the tone, choose a fictional city and establish a repeatable job loop.",
      },
      {
        href: "/answers/what-rpg-systems-work-best-for-a-gta-style-campaign",
        title: "Choose a system for a GTA-style campaign",
        badge: "System choice",
        description:
          "Compare modern crime, crew-based, cinematic and near-future games.",
      },
    ],
  },
  jobs: [
    {
      id: "city",
      heading: "Build a playable city",
      question: "Where can the crew go, and why would they return?",
      intro:
        "Draw a handful of connected districts. Give each one a familiar location, a person with a problem and a change the players can see. Start with only the streets you need for the next session.",
      links: [
        {
          href: "/answers/how-do-you-run-an-open-world-urban-sandbox-campaign",
          title: "Run an open-world urban sandbox",
          badge: "City design",
          description:
            "Build five connected districts, recurring contacts and clocks that advance between visits.",
        },
        {
          href: "/generators/settlement",
          title: "Settlement Generator",
          badge: "Generator",
          description:
            "Draft districts and pressures to adapt to a modern city.",
        },
        {
          href: "/generators/npc",
          title: "NPC Generator",
          badge: "Generator",
          description:
            "Build recurring contacts with motives and relationships.",
        },
      ],
    },
    {
      id: "factions",
      heading: "Design the underworld",
      question: "Who wants what, and why can't they all get it?",
      intro:
        "Give each fictional faction a goal and a rival. Make its leverage visible through the choices it offers, the favours it demands and the consequences of losing its support.",
      links: [
        {
          href: "/answers/how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
          title: "Create a criminal underworld",
          badge: "Worldbuilding",
          description:
            "Connect competing fictional organisations, intermediaries, debts and pressure.",
        },
        {
          href: "/answers/how-do-you-create-memorable-criminal-factions-and-rival-gangs",
          title: "Create rival gangs and criminal factions",
          badge: "Faction design",
          description:
            "Give each crew a distinct identity, internal tension and visible rivalry.",
        },
        {
          href: "/generators/faction",
          title: "Faction Generator",
          badge: "Generator",
          description:
            "Create distinct organisations and adapt their goals and tensions to your campaign.",
        },
      ],
    },
    {
      id: "jobs",
      heading: "Run jobs and consequences",
      question: "How does one session change the next?",
      intro:
        "Offer a situation, not a predetermined sequence of actions. Agree the stakes, resolve choices with the game's mechanics and record only the changes that actually follow. Treat heat as a fictional pressure dial, distinct from reputation.",
      links: [
        {
          href: "/topics/heists",
          title: "Heist topic hub",
          badge: "Topic hub",
          description:
            "Plan and run individual scores with complications and choices.",
        },
        {
          href: "/answers/how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
          title: "Handle wanted levels and heat",
          badge: "Game mechanics",
          description:
            "Make escalating fictional consequences visible without removing player agency.",
        },
        {
          href: "/answers/how-do-you-run-a-chase-in-a-tabletop-rpg",
          title: "Run a chase, on foot or by car",
          badge: "Game mechanics",
          description:
            "Track the gap, offer risky routes and decide how the crew can get away.",
        },
        {
          href: "/generators/heist",
          title: "Heist Generator",
          badge: "Generator",
          description:
            "Draft a fictional job premise and complications for the table.",
        },
      ],
    },
    {
      id: "solo",
      heading: "Play the campaign solo",
      question: "How do I keep the city active without a group?",
      intro:
        "Use your system or an oracle to resolve uncertainty. Keep a short record of outstanding debts, current pressures and what rival factions do between scenes.",
      links: [
        {
          href: "/answers/how-do-you-run-a-solo-crime-sandbox-rpg",
          title: "Run a solo crime sandbox RPG",
          badge: "Solo play",
          description:
            "Choose jobs, use an oracle and record how the city responds.",
        },
        {
          href: "/topics/solo-rpg",
          title: "Solo RPG topic hub",
          badge: "Topic hub",
          description:
            "Find general solo play methods, oracles and campaign logging.",
        },
      ],
    },
  ],
  funnel: {
    heading: "Worked example: a campaign in North Quay",
    intro:
      "This original fictional city demonstrates the campaign loop. The North Quay neighbourhood is divided over a threatened community music venue, and the crew's choices matter more than a scripted plot.",
    steps: [
      {
        title: "Set the premise",
        description:
          "Agree at session zero that this is a character-driven crime drama. A venue owner offers the crew a favour in exchange for recovering a disputed contract; the table agrees its boundaries first.",
      },
      {
        title: "Connect the people",
        description:
          "The Dockside Collective wants to keep the venue open; a development company wants the building; a former promoter wants recognition. Give each a named contact and a reason to negotiate.",
      },
      {
        title: "Offer choices",
        description:
          "The crew can speak to the promoter, back the owner, or refuse the offer. Use the chosen RPG rules to resolve the resulting scenes rather than requiring a fixed solution.",
      },
      {
        title: "Record the consequences",
        description:
          "If the crew publicly backs the owner, the Collective may trust them more while the developer withdraws an offer. Change reputation or heat only if the fictional events justify it.",
      },
      {
        title: "Return to the city",
        description:
          "Next session, show a visible change: the venue's benefit gig attracts new allies, or a rival makes a competing offer. Keep the outcome open and let players decide what to pursue.",
      },
    ],
    image: {
      src: "https://assets.codexcryptica.com/topics/crime-campaigns-north-quay.jpg",
      alt: "On a rain-wet cobbled canal quay at dusk, a crew of three faces a developer's representative and two associates beside a dark car, outside a converted brick warehouse music venue where musicians load gear and locals gather, with construction hoarding and a tower crane behind",
      width: 1600,
      height: 900,
    },
  },
  relatedHeading: "Related campaign resources",
  relatedTopics: [
    {
      title: "Codex Cryptica for crime sandbox campaigns",
      href: "/for/crime-sandbox-campaigns",
      description:
        "See how to keep crews, contacts, scores and heat connected in one campaign vault.",
    },
    {
      title: "Sandbox RPG campaigns",
      href: "/for/sandbox-campaigns",
      description:
        "Keep locations, faction relationships and consequences connected across sessions.",
    },
    {
      title: "Modern generators",
      href: "/generators/modern",
      description: "Browse generators suited to contemporary campaigns.",
    },
  ],
  structuredData: {
    aboutName: "Tabletop crime and urban sandbox campaigns",
    aboutDescription:
      "Fictional contemporary crime campaign design, game systems, city and faction building, consequences and solo roleplaying.",
    itemListName: "Crime campaign guides and tools",
    itemListDescription:
      "Curated resources for preparing and playing an urban tabletop RPG campaign.",
    breadcrumbLabel: "Crime & Urban Sandbox Campaigns",
  },
} satisfies TopicJobHubConfig;
