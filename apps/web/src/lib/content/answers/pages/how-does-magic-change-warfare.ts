import metadata from "./metadata/how-does-magic-change-warfare";
import type { AnswerConfigInput } from "../schema";

export const howDoesMagicChangeWarfare: AnswerConfigInput = {
  slug: "how-does-magic-change-warfare",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Start from the bounds, not from the spell list",
      paragraphs: [
        "Adding fireballs to a medieval army and changing nothing else is the common failure. The army keeps marching in one column, scouting with riders alone, waiting days for orders, and stacking supplies in one camp, although someone in the setting can see distant places, move goods without a road, or burn a gate from range. The problem is rarely the spell. It is that nobody asked what the capability costs, who has it, or what stops it.",
        "Pick one capability your players will actually meet, bound it, and then change the army around it. If the bounds would not change a decision a captain makes on campaign, the capability is decoration. If they would, write the decision down: a new march order, a different camp layout, a protected specialist, or a standing instruction for when the magic fails.",
      ],
    },
    {
      kind: "list",
      heading: "Fix five bounds before you move any army",
      intro:
        "Answer these in plain numbers or plain limits for the one capability. Vague answers here produce vague warfare later:",
      items: [
        {
          term: "Scarcity",
          text: "How many trained users can the army field, and how long does replacement take? Three court seers and three hundred trained signallers produce different wars. Name the number per thousand soldiers, and who commands them.",
        },
        {
          term: "Cost per use",
          text: "Price each use in fatigue, reagents, time, or harm, and state how many uses a day the army can sustain on campaign. A rite that exhausts its caster for a day is a headquarters asset. A charm a clerk can repeat hourly becomes routine procedure.",
        },
        {
          term: "Reliability and range",
          text: "State how far it reaches, how long it takes, what it gets wrong, and what weather, distance, or interference degrades it. A scrying image that is a minute old and silent supports warning, not precise artillery direction.",
        },
        {
          term: "Detectability",
          text: "What does the enemy see, hear, or trace when it is used? Visible casting invites counter-battery fire, assassination, and jamming in the fiction: wards, silence, decoys, or simply moving after each use.",
        },
        {
          term: "The caster as supply problem",
          text: "Casters eat, sleep, get sick, and can be captured. Note what they need to work: quiet, line of sight, a known destination, a paired object, a true name, or a sample from the target. Each need is a thing the army must carry, guard, or go without.",
        },
      ],
    },
    {
      kind: "list",
      heading: "Follow the capability through the whole army",
      intro:
        "Work through these seven functions in order. For each one, write what changes, what stays mundane, and what the enemy does about it:",
      items: [
        {
          term: "Reconnaissance",
          text: "Magical seeing shortens the time between an enemy move and your knowledge of it, but it seldom replaces scouts. Scrying, familiars, or far-sight tend to be narrow, brief, or target-bound, so riders and local informants still confirm what a vision suggests and watch the ground no one thought to ask about. The change is in the questions headquarters asks: fewer wide sweeps, more checks on named bridges, camps, and columns, plus decoy fires and screened movement to waste the enemy seer's limited attempts.",
        },
        {
          term: "Communications",
          text: "Fast messages compress command. Where a courier took two days, a bounded sending that takes an hour lets a commander hold columns apart for forage and still call them together, change an objective after contact, or cancel an attack that no longer makes sense. It also creates a new failure mode: orders arrive before the situation they describe has finished changing, and a captured paired stone or mirror lets the enemy listen, misdirect, or learn how your headquarters phrases its orders.",
        },
        {
          term: "Logistics",
          text: "Armies are limited by food, fodder, water, and replacement gear more often than by weapons. Magic that preserves stores, finds water, mends wagons, or moves small loads between fixed points eases those limits at the margin; it rarely feeds ten thousand people unless you have priced it to do so. State the tonnage or the number of meals, not just the effect. Small, high-value loads move first: medicine, orders, reagents, spare bowstrings, and coin for local purchase.",
        },
        {
          term: "Fortification",
          text: "Strongpoints adapt to the vector that bypasses them. Flight and teleportation make walls one layer among several, healing makes a held gatehouse worth reinforcing for a second day, and destructive magic raises the value of dispersal, earth cover, and repair crews. For the detailed design of a city under aerial and teleport attack, use the [city-defence answer](/answers/how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation) rather than rebuilding that layer here; on campaign, the same logic shrinks to camp layout, pickets, and where the baggage sleeps.",
        },
        {
          term: "Counters",
          text: "Every repeated capability trains its counter. Expect wards on headquarters tents, lead or consecrated lining where your rules support it, false camps, movement after dark, screened or roofed muster yards, and orders that assume messages can be read. Counters have upkeep and gaps, so record who maintains them and what happens on the third day of rain. A counter that costs more than the thing it protects will be used for the treasury and the commander, not for every tent.",
        },
        {
          term: "Force concentration",
          text: "Concentration is about arriving together in fighting condition, not just starting together. Better reconnaissance and faster signals let an army march dispersed, live off a wider area, and still mass at a chosen point, which reduces the forage and disease cost of one large camp. The risk moves to timing and trust: if the signal fails or a column commander doubts the order, dispersed marching becomes defeat in detail, one column engaged before the others arrive.",
        },
        {
          term: "Doctrine",
          text: "Doctrine is what ordinary officers do without asking headquarters. Write it as standing instructions: when to move after casting, how many reports must agree before the army turns, who may spend a scarce casting and on what, what units do during the hour the magic is unavailable, and how a captured or dead specialist is replaced. If only the high command behaves differently, you have a court trick, not a military change.",
        },
      ],
    },
    {
      kind: "table",
      heading: "The same army under two different bounds",
      headers: ["Function", "Rare and costly", "Common and reliable"],
      rows: [
        [
          "Reconnaissance",
          "A few named seers at headquarters; captains distrust a single vision and still send riders to confirm it",
          "Forward posts report on a schedule; riders check ground truth and carry what the schedule missed",
        ],
        [
          "Communications",
          "One urgent order a day, phrased carefully; columns keep yesterday's objective when no word comes",
          "Columns march apart and receive changed objectives; officers expect updates and plan a fallback rendezvous",
        ],
        [
          "Logistics",
          "Magic moves medicine, coin, and orders; grain still moves by wagon and river",
          "Preservation and repair are routine at depots; wagon trains shrink for some goods and grow for reagents",
        ],
        [
          "Fortification",
          "Wards cover the commander, treasury, and one gate; other posts rely on screens, earth, and patrols",
          "Ward maintenance is a garrison duty with inspections, rotas, and a budget line",
        ],
        [
          "Counters and concentration",
          "The army hides its few specialists and masses slowly, accepting a larger, hungrier camp",
          "The army disperses for forage, uses decoy signals, and practises massing on a timed call",
        ],
      ],
    },
    {
      kind: "example",
      heading: "Worked example: nine paired mirrors change a river campaign",
      paragraphs: [
        "The River Duchy can field 4,000 foot and 300 horse. Its one bounded capability is nine paired message mirrors. Each pair sends about twenty words once an hour between its two holders, needs a minute of quiet to use, and shows a faint light while sending. Those limits, not the idea of instant messages, redesign the campaign against a raiding force across the river.",
      ],
      items: [
        {
          term: "Before the mirrors",
          text: "Couriers need a day to reach the far column and a day to return. The duke keeps the army in one camp so orders stay simple, which strips the nearby villages of food in four days and leaves the far bank unwatched. Raiders cross where the camp cannot see, burn a mill, and leave before the horse arrive.",
        },
        {
          term: "Reconnaissance and communications after",
          text: "Three mirror pairs go to river posts, two to marching columns, one to the supply depot, one to the duke, and two stay in reserve. Posts report crossings in twenty words: place, direction, approximate strength, and time. The duke can order the nearest column to a ford within the hour, but riders still ride out to confirm numbers, because a post can mistake dust and cattle for horse. Players can see the gain at the table: a reported crossing, a short order, and a column that turns before noon instead of the next day.",
        },
        {
          term: "Logistics and concentration after",
          text: "The depot pair carries requests for bread, arrows, and replacement shoes, so wagons leave loaded for a named column instead of following the whole army. Columns now march a day apart on separate roads, forage more lightly, and mass at a named rendezvous when the duke sends the call. The standing order protects the gain: if two expected reports are missed, columns close up, assume a post has fallen, and send riders before they commit to the rendezvous.",
        },
        {
          term: "Counters and doctrine after",
          text: "Mirror holders move after sending where they can, posts use a screened shelter, and each pair agrees simple code words for place names because a captured mirror may be read. The enemy responds by hunting post shelters, lighting false crossing fires, and raiding at the hour after a report, when the next one cannot be sent. Doctrine settles the routine: post captains may act on a local crossing without waiting, mirror loss is reported by rider at once, and no column changes its line of march on a single unverified message.",
        },
        {
          term: "Why it works",
          text: "Nothing here feeds the army by magic or lets it teleport to the ford. One bounded capability changed who watches, how fast orders travel, where wagons go, how widely columns can march, and what the enemy hunts. Remove the mirrors and the army must close up and slow down; capture one mirror and the players have a concrete problem with a timetable, not a general statement that magic matters.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Audit a magical army before the campaign starts",
      intro: "Use this pass for each capability the army relies on:",
      items: [
        "Write the five bounds for the capability: number of users, cost per use, reliability and range, detectability, and what the user needs to work.",
        "For reconnaissance, communications, logistics, and fortification, write one sentence on what changes and one on what still moves by rider, wagon, or foot.",
        "Name the counter the enemy can afford, who maintains it, and the gap it leaves on a bad day.",
        "State how the army marches and camps because of the capability, including what happens when the signal or casting fails twice in a row.",
        "Turn the result into two or three standing instructions an ordinary captain follows without asking headquarters.",
        "Give the players one visible surface for each major change: a screened mirror post, a depot ledger, a ward rota, a decoy camp, or a rendezvous order they can find, use, or disrupt.",
        "Cross-check any fixed strongpoint against the city-defence answer, and keep only the campaign-scale detail here.",
      ],
    },
  ],
  relatedTopics: [
    {
      title: "Magic Systems Topic Hub",
      href: "/topics/magic-systems",
      description:
        "Follow guides, a worked example and generators across magic creation, table evaluation and world consequences.",
    },
  ],
  relatedTools: [
    {
      title: "Faction generator",
      description:
        "Build the armies, war bands, and rival commands whose doctrine and counters shape the campaign.",
      href: "/generators/faction",
    },
  ],
  relatedAnswers: [
    "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
    "how-do-i-run-a-large-battle-when-the-player-characters-are-part-of-an-army",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-does-magic-affect-politics-and-government",
    "how-do-you-create-a-magic-system",
    "how-common-should-magic-be-in-a-fantasy-world",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How Does Magic Change Warfare? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-does-magic-change-warfare.jpg",
    imageAlt:
      "Fantasy army river camp at dawn with screened signal post, supply wagons, horse scouts, and distant warded headquarters tents",
  },
};
