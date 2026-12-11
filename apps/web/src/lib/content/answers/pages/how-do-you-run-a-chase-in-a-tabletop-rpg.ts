import metadata from "./metadata/how-do-you-run-a-chase-in-a-tabletop-rpg";
import type { AnswerConfigInput } from "../schema";

export const howDoYouRunAChaseInATabletopRpg: AnswerConfigInput = {
  slug: "how-do-you-run-a-chase-in-a-tabletop-rpg",
  category: metadata.summary.category,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Chase the conclusion, not the map",
      paragraphs: [
        "Use chase rules when the question at stake is who gets there first, who escapes, or who gets caught. Use normal combat movement when positioning for attacks is the interesting decision round to round. The two modes answer different questions, and mixing them up is where most chases die: tracking exact feet per round turns a pursuit into slow combat, while resolving a pursuit with a single group check skips the part everyone came for.",
        "If the party would rather stand and fight than run, let them. A chase nobody chose is just combat with extra narration. State the stakes openly before the quarry bolts: what escape means, what capture means, and roughly how long the table has before one of them happens.",
      ],
    },
    {
      kind: "list",
      heading: "Five pieces every chase needs",
      intro:
        "Set these up before the first roll and the chase nearly runs itself.",
      items: [
        {
          term: "A visible gap",
          text: "Track relative progress, not grid positions: the quarry starts two zones ahead; the guards catch them at zero. Use a published chase subsystem if available. Otherwise, state what success, failure or a mixed result could change before resolving an uncertain action with the usual rules, then update the tracker. A navigator's shortcut might widen the gap; a passenger's distraction might help the driver's roll. Optionally, agree that a clear success shifts the gap one zone and decide what failure or a mixed result costs.",
        },
        {
          term: "A finish line for each side",
          text: "Decide in advance what escape and what capture look like in this specific chase: the boat leaves, the gates close, the gap hits zero. Without finish lines a chase drifts until the GM gets bored, which players can always feel.",
        },
        {
          term: "Complications that force choices",
          text: "Each zone gets one obstacle with at least two ways through, each costing something different: time, safety, noise, resources. A blocked bridge the party can swim (slow), climb (risky), or bribe across (costly) is a decision; a DC 15 Athletics check repeated six times is a chore.",
        },
        {
          term: "A job for every character",
          text: "Chases stall when only the fastest character participates. Split the work: one picks the route, one watches for shortcuts, one interferes with pursuers, one handles the obstacle each zone presents. Let slower characters contribute through perception, knowledge, or sabotage rather than speed.",
        },
        {
          term: "Escalation each round",
          text: "Change the situation every round or two: the terrain shifts, new arrivals join, the stakes rise. A chase through the same unchanging street is one decision repeated; a chase where the market gives way to a canal and then a rooftop is three decisions in sequence.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Foot, mounted and vehicle chases share the frame",
      paragraphs: [
        "Only the complications and the scale change. On foot, zones are tight and crowds, doors and fences do the work. Mounted, the mount becomes a shared resource that can tire or panic, which adds a second tracker worth watching. With vehicles or ships, widen the zones, give the crew stations or roles, and let speed itself become the complication when turning or terrain intrudes.",
        "The 2014 fifth edition Dungeon Master's Guide limits repeated dashing with exhaustion and supplies complication tables. Pathfinder Second Edition's GM Core uses obstacles, chase points and character-specific shortcuts. Use your edition's rules as written, or borrow either as a reference.",
      ],
    },
    {
      kind: "list",
      heading: "How do you run a car chase?",
      intro:
        "Keep the same five pieces, but make the zones whole stretches of the city and let the car itself be something the crew can lose.",
      items: [
        {
          term: "Split the car into jobs",
          text: "The driver chooses how hard to push, a navigator picks the route and knows what is round the corner, and anyone else deals with the pursuers: watching for them, misleading them or talking to whoever is on the other end of the phone. Nobody should spend the chase just holding on.",
        },
        {
          term: "Give the car three conditions",
          text: "Mark it fine, battered or finished. A failed risk can cost distance or condition, and the players often get to choose which. A battered car still moves but draws attention; a finished one turns the scene into a foot chase.",
        },
        {
          term: "Use the city as the complication",
          text: "A raised bridge, a market day, a one-way system, a patrol car idling at the lights. Offer a fast route with something at stake and a slow route that lets the gap close, so the decision matters more than the driving roll.",
        },
        {
          term: "Let them win without outrunning anyone",
          text: "Ditching the car, swapping it, hiding in plain sight or reaching someone who will vouch for them all end the chase. Decide what the pursuers still know afterwards: a face, a number plate or nothing.",
        },
      ],
    },
    {
      kind: "example",
      heading: "A car chase through North Quay",
      paragraphs: [
        "Two security staff pursue the crew from a developer's office over a disputed lease. The gap starts at two zones. The crew must reach a music venue unseen; the van catches them at zero. The stage manager wants the lease as evidence against the developer and will hide the crew if they bring it.",
      ],
      items: [
        {
          term: "The swing bridge",
          text: "The swing bridge is about to open, so they take the ring road: lose one zone of lead, keep the car fine. The van is now one zone behind.",
        },
        {
          term: "The night market",
          text: "They drive through the crowd. A successful risky manoeuvre keeps the gap and car condition; witnesses remember them. Going on foot keeps the car hidden but splits the crew and lets the van close in.",
        },
        {
          term: "The last street",
          text: "Still one zone ahead, they choose the loading yard. The navigator guides them through its service lane as the stage manager opens the roller door. Resolve the approach with the usual rules: success hides them from the van, so they reach the venue unseen and the chase ends; the manager gets the lease copy. On failure, the van sees them and they can flee on foot, bargain or face security. If the manager refuses, they keep the lease and choose another route while the pursuit continues.",
        },
      ],
    },
    {
      kind: "example",
      heading: "A market chase, weak and strong",
      paragraphs: [
        "The party escorts its informant to a boat through a crowded market; the same city watch pursues them in both versions. The gap starts at two zones, and the watch catches them at zero. Use the game's chase rules if available. For this comparison only, assume usual rules resolve each uncertain action, with the optional fallback that success gains one zone and failure lets the watch close one.",
      ],
      items: [
        {
          term: "The weak version",
          text: "The runner makes the same Athletics check at each stretch. In one illustrative branch, the first check fails, closing the gap from two zones to one; the next two succeed, widening it to three. They reach the boat and escape with the watch behind them. Each roll changes progress, but the party never chooses a route, risk or cost.",
        },
        {
          term: "The strong version",
          text: "The direct lane has three obstacles: the canal bridge, a bottleneck at the stalls and the quay gate. Before the bridge, the scholar spots a bakery passage that skips it but exposes the party to witnesses, leaving two obstacles on that route. They choose it. In this illustrative branch, the usual rules give them success at the passage, so the optional tracker widens their lead from two zones to three. They fail at each of the two remaining obstacles, letting the watch close to two, then one. They reach the boat and escape. Other results could leave the watch at zero and capture them; the obstacles alone decide nothing.",
        },
        {
          term: "Why it works",
          text: "The route trades fewer obstacles for greater exposure. The stated results settle the chase; obstacle count sets the challenges.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Set up before the quarry bolts",
      intro:
        "Chases often start mid-action, so prepare these as defaults you can deploy:",
      items: [
        "Name the stakes for escape and capture in one sentence each.",
        "Draw a simple gap tracker both sides can see.",
        "Prepare three to five complications, each with two ways through at different costs.",
        "Note what the pursuers can do in one line: speed, numbers, and one dirty trick.",
        "Decide the finish lines: where and when each side wins.",
        "Plan the handoff: what scene starts immediately after, whichever side wins.",
      ],
    },
  ],
  systemsThatSupportThis: [
    {
      system: "Dungeons & Dragons 5th Edition",
      rationale:
        "The Dungeon Master's Guide chase procedure limits repeated dashing with exhaustion and supplies urban and wilderness complication tables.",
      href: "https://www.dndbeyond.com/posts/943-how-to-create-gripping-chase-scenes-in-d-d",
    },
    {
      system: "Pathfinder Second Edition",
      rationale:
        "The GM Core chase subsystem builds pursuits from obstacles and chase points, with shortcut paths that suit different character strengths.",
      href: "https://2e.aonprd.com/Rules.aspx?ID=3049",
    },
  ],
  codexConnection: {
    heading: "Borrow terrain and crowds from the generators",
    paragraphs: [
      "Use a settlement generator to choose an urban location, then turn one feature into an obstacle with contrasting costs: a market might offer a fast route that exposes the vehicle and a quiet detour that gives pursuers ground. An encounter generator can help size the pursuing force, and a tavern can supply a crowded indoor location.",
      "That material is system-neutral, so the same chase terrain serves a fifth edition table, a Pathfinder table, or anything lighter without conversion.",
    ],
    linkText: "Generate a settlement to chase through",
    href: "/generators/settlement",
  },
  relatedTools: [
    {
      title: "Settlement Generator",
      description:
        "Choose an urban location, then turn one feature into an obstacle with contrasting costs.",
      href: "/generators/settlement",
    },
    {
      title: "Encounter Generator",
      description:
        "Build the pursuing force so its capabilities fit on one line.",
      href: "/generators/encounter",
    },
    {
      title: "Tavern Generator",
      description:
        "A crowded room to crash through when the chase goes indoors.",
      href: "/generators/tavern",
    },
  ],
  relatedAnswers: [
    "how-do-you-run-a-heist-in-a-tabletop-rpg",
    "can-you-play-a-tabletop-rpg-in-30-minute-sessions",
    "how-do-you-make-travel-interesting-in-a-tabletop-rpg",
    "how-do-i-run-ship-to-ship-combat-without-sidelining-the-party",
    "how-do-i-make-sea-travel-interesting-in-a-ttrpg",
    "how-do-i-run-a-pirate-campaign-focused-on-exploration",
    "how-do-i-run-a-stealth-mission-in-a-tabletop-rpg",
    "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
    "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
    "what-rpg-systems-work-best-for-a-gta-style-campaign",
  ],
  relatedTopics: [
    {
      title: "Crime & Urban Sandbox Campaigns",
      description:
        "Find campaign systems, city design, rival factions, heat mechanics and solo play in one topic hub.",
      href: "/topics/crime-campaigns",
    },
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How do you run a chase in a tabletop RPG? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-run-a-chase-in-a-tabletop-rpg.jpg",
    imageAlt:
      "A rogue vaulting over a market stall while the city watch closes in behind, dice on the table",
  },
};
