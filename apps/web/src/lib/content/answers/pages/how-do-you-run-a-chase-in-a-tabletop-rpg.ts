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
          text: "Track relative progress, not positions on a grid: the quarry starts two zones ahead, and the guards catch them if they close the gap to zero. Use a published chase subsystem if your game has one. Otherwise, before an uncertain action, say what success, failure or a mixed result could change; resolve the action with the game's usual rules, then move the tracker to show that result. A navigator's shortcut might widen the gap on success, while a passenger's distraction might give the driver's next roll an edge if your rules allow it. A tracker records the ruling; it does not make it. As an optional light abstraction, a clear success can shift the gap one zone in that side's favour, with the table agreeing in advance what failure or a mixed result costs.",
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
        "Published systems mostly differ in how they formalise the same idea. The 2014 fifth edition Dungeon Master's Guide chase rules limit repeated dashing with exhaustion and supply urban and wilderness complication tables; Pathfinder Second Edition's GM Core builds chases from obstacles and chase points, with shortcut paths that suit different character strengths. Use the rules for your edition as written, or borrow either procedure as a reference when adapting the frame above.",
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
        "The crew leaves a developer's office with a disputed lease, and two security staff follow in a van. The gap starts at two zones. The crew wins by reaching the music venue unseen; the van wins if it closes the gap to zero. The venue's stage manager wants the lease as evidence against the developer's eviction campaign and agrees to help hide the crew if they bring it.",
      ],
      items: [
        {
          term: "The swing bridge",
          text: "It is about to open. The crew takes the ring road, giving up one zone of lead while keeping the car fine: the van is now one zone behind. That is the route's cost, not a failed driving roll.",
        },
        {
          term: "The night market",
          text: "They choose the quick drive through the crowd. Resolve the driver's risky manoeuvre with the usual rules; on a clear success, they keep the one-zone gap and the car stays fine, but witnesses remember it. Going round on foot with the lease would keep the car out of sight, at the cost of splitting the crew and letting the van close in.",
        },
        {
          term: "The last street",
          text: "With the van still one zone behind, the crew chooses the loading yard rather than driving to the public entrance. The navigator guides them through the narrow service lane while the stage manager opens the roller door. Resolve that approach with the usual rules: if it succeeds, the van loses sight of them before the door closes, so they reach the venue unseen and the chase ends on its stated terms. The manager gets the lease copy they want. If the approach fails, the van sees the entrance and the crew must choose whether to flee on foot, bargain with the manager, or face the security staff; if the manager refuses, the crew still has the lease and can choose another route, but the pursuit continues.",
        },
      ],
    },
    {
      kind: "example",
      heading: "A market chase, weak and strong",
      paragraphs: [
        "The party is helping its informant escape through a crowded market; the city watch pursues them both. The party's aim is to reach the informant's boat before the watch catches them. In either version, the gap starts at two zones, and the watch catches them if it closes to zero.",
      ],
      items: [
        {
          term: "The weak version",
          text: "The GM calls for the same Athletics check from each character every round. The fastest pull ahead and the slowest have no useful choice; after several identical rolls, the GM simply declares that the group reaches the boat. The participants and stakes are clear, but neither the repeated check nor the ending shows what changed the gap or why the watch failed to catch them.",
        },
        {
          term: "The strong version",
          text: "The GM keeps the same group, gap and finish lines, and uses the game's chase rules (or agrees consequences before each usual roll). For this illustration, the GM uses an optional one-zone fallback: success on an action that addresses an obstacle gains one zone of lead; failure lets the watch close one. Before the route check, the GM says the direct lane takes two zones to the boat and the watch will close one zone at each obstacle. At the stalls, the scholar spots a bakery delivery passage that skips the canal bridge. The party chooses it over the direct but crowded lane; the scholar succeeds, gaining a zone of lead, so their lead grows from two zones to three. The watch closes two zones on the remaining route, leaving one between them when the party and informant arrive at the boat. The informant escapes. On the direct lane, the watch would close the gap at the quay, so the party would need another choice to avoid capture. The tracker records these rulings; it did not make them.",
        },
        {
          term: "Why it works",
          text: "The route choice has a stated cost, and the successful shortcut changes the gap; the party's next actions can change the risk or delay the watch. That gives the group a consequential choice while the same rules resolve the uncertain action.",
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
