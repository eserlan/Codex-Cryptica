import metadata from "./metadata/how-do-you-run-an-open-world-urban-sandbox-campaign";
import type { AnswerConfigInput } from "../schema";

export const howDoYouRunAnOpenWorldUrbanSandboxCampaign: AnswerConfigInput = {
  slug: "how-do-you-run-an-open-world-urban-sandbox-campaign",
  category: metadata.summary.category,
  theme: "modern",
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Open-world in a city means free order, not endless streets",
      paragraphs: [
        "At the table, open-world does not mean the players can enter every building. It means they can choose the order of play: which district to visit, which rumour to follow, which contact to press, and which problem to address or leave unresolved. A city supports that choice better than a region does, because travel takes minutes, witnesses are nearby, and a consequence in one district can be seen from the next street.",
        "That is also where this page parts from general sandbox preparation. A regional sandbox expands outward from a hub as the party travels, so prep follows their route into new ground. A single-city campaign goes deep with a small recurring cast. An urban sandbox does a third job: it keeps a bounded city traversable in any order, with districts that change between visits. If you need the regional method, use the sandbox preparation answer linked below and stop there. If your city already has its cast, this page adds the movement, clocks, and session rhythm that let players roam it.",
      ],
    },
    {
      kind: "list",
      heading: "Build a city players can actually roam",
      intro:
        "Five districts is enough to start. Prepare each one to the same shallow depth, and write the connections before you write any street detail:",
      items: [
        {
          term: "One job and one route per district",
          text: "Give each district a job the city needs (docks, market, workshops, housing, law) and name how the party normally gets there: a bridge, a stair, a ferry, a gate. Routes matter because a blocked bridge or a watched gate is a choice the players can feel, while an unmapped street is not.",
        },
        {
          term: "One recurring location per district",
          text: "Choose a place the party will enter more than once, such as a bathhouse, a counting house, a night market stall, or a union hall. Write three lines for it: who is usually there, what can be bought, learned, or hidden there, and what it looks like when trade is bad. Recurrence is what turns a location into somewhere the players can plan around.",
        },
        {
          term: "One named contact with a relationship elsewhere",
          text: "Each district needs a person the players can return to, and that person should owe, fear, or supply someone in another district. When the party leans on the dock contact, the market contact hears about it. Relationships are the wires that carry consequences across the map without a cutscene.",
        },
        {
          term: "Rumours that point across districts",
          text: "Write six rumours before session one. Each one names a place in one district and a person or pressure in another, so following any rumour moves the party across the map. Mark one rumour as out of date and one as exaggerated; the players should learn that the city talks, but not always accurately.",
        },
        {
          term: "One changeable thing per district",
          text: "Name something the players can alter early: a toll, a patrol, a price, a closure, a reputation. If nothing in a district can change, a visit there is sightseeing. A changeable thing gives the party a reason to return and gives you a simple record of what their presence did.",
        },
      ],
    },
    {
      kind: "table",
      heading: "Original neighbourhood map and key: Port Sable",
      headers: [
        "District",
        "Recurring location and contact",
        "What players can do there",
      ],
      rows: [
        [
          "Kettle Dock (west, river edge)",
          "The Salt Office where clerk Ana Voss stamps cargo tallies; dock crews load by lantern before dawn.",
          "Hire boats and crews, trace a cargo, hide or recover goods, learn which ships are late and why.",
        ],
        [
          "Millmarket (centre, bridge foot)",
          "Rook's stall under the mill arch; Rook buys news and sells it on within the day.",
          "Buy and sell openly, spread or chase a rumour, watch prices move when a district is squeezed.",
        ],
        [
          "The Rows (north, terraced housing)",
          "A shared bathhouse run by Tomas and Pell Ibarra, who hear what tenants cannot say at home.",
          "Find lodging, recruit local help, hear housing and rent pressure, shelter someone for a night.",
        ],
        [
          "Old Court (east, civic square)",
          "The magistrate's outer office, where petitioner Sera Quill files every complaint twice.",
          "Petition, accuse, blackmail with evidence, learn which cases the court is delaying and for whom.",
        ],
        [
          "Lantern Steps (south, stepped lane)",
          "A tea room at the third landing kept by Odo Marr, who extends credit and remembers debts.",
          "Meet discreetly, borrow money or favours, arrange a meeting between people who will not be seen together.",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "How to read the Port Sable key",
      paragraphs: [
        "Copy the shape, not the names. Draw five boxes on one page: Kettle Dock at the river edge, Millmarket at the bridge foot, The Rows uphill to the north, Old Court on its eastern square, and Lantern Steps on the riverside slope south of the market. Then draw five lines: the bridge (Kettle Dock to Millmarket), the upper stair (Millmarket to Lantern Steps), the river path (Lantern Steps to Kettle Dock), the uphill lane (Millmarket to The Rows), and the court road (Millmarket to Old Court). That loop on the river side matters. Two routes between Millmarket and Kettle Dock let players choose speed against attention, which is the kind of choice a city sandbox runs on.",
        "Keep the key on the table where players can see it. A city they can point at is a city they will navigate themselves. Add a new box only when play has visited a place twice or when a clock fills and changes a district; a sixth district drawn in advance is prep you may never use.",
      ],
    },
    {
      kind: "list",
      heading: "Clocks that make the city move without the party",
      intro:
        "A clock here is a small tracker with a name and a fixed number of segments, often four or six, that you fill as events feed it. Use three to five clocks at a time and write the visible sign for the next segment before play:",
      items: [
        {
          term: "Name the change, not the villain",
          text: "Call a clock 'Dock crews strike' or 'Court delays the inquiry', not a faction leader's name. The party can act on a change in the city even when they never meet whoever caused it.",
        },
        {
          term: "Write the sign for each stage",
          text: "Give 'Dock crews strike' four segments, one sign each: first, longer queues at the Salt Office; second, a price rise at Millmarket; third, crews refusing night work; fourth, no loading at dawn. Players should meet the sign before they hear the explanation.",
        },
        {
          term: "Tick for established causes",
          text: "At a session's end, review which clocks moved. Tick one when an established action, event, or relevant period of fictional time advances it; a scheduled move can happen off screen while the party follows another lead. Choosing another lead or leaving a problem alone is not a cause by itself. Name the reason for each tick, especially when it is public.",
        },
        {
          term: "Let the party hold or wind a clock back",
          text: "When the party deals with a cause, hold the clock, clear a segment, or retire it, and show that change as a sign too. The latest sign fades first, so players can see their work push the city back.",
        },
        {
          term: "Let a full clock change the map",
          text: "When a clock fills, update the key: close the location, change its contact, raise its price, or put a patrol on its route. Cross out the old line on the shared map. A change the players can see on the page they navigate by carries further than a paragraph in your notes.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked example: one evening in Port Sable",
      paragraphs: [
        "The party of three has played twice in Port Sable. After negotiations with the dock crews failed, they slowed loading and the 'Dock crews strike' clock reached two of four segments. At the start of the third session the city has produced three leads. The GM shows, rather than reads, what changed since last time: the queue at the Salt Office now takes an hour, and Rook at Millmarket has raised the price of lamp oil. Both signs point at that clock.",
      ],
      items: [
        {
          term: "The choice the players actually face",
          text: "A rumour says Ana Voss at Kettle Dock is stamping false tallies for one crew. The party can queue and confront her, pay Rook for the name of the crew, or ignore the dock and take a paid job guarding a petitioner to Old Court. Each option is stated with its cost: time, money, or leaving the dock alone for another session.",
        },
        {
          term: "What they choose and what it costs",
          text: "They pay Rook two silver for the crew name, then take the Lantern Steps to reach Kettle Dock without crossing the watched bridge. The quiet route costs them the afternoon. At the dock they persuade Ana to show the tally book by offering to carry her complaint to Old Court, where Sera Quill already owes them a favour from session two.",
        },
        {
          term: "How the city answers",
          text: "The GM ticks 'Court delays the inquiry' because the party has now put a second complaint into the outer office, and clears one segment of 'Dock crews strike' because the tally evidence gives the crews a reason to wait for the hearing. Next session opens with a new sign the players can check themselves: the Salt Office queue still takes an hour, but Rook has put lamp oil back to its old price. The party caused that, and they can see it.",
        },
        {
          term: "The prep this leaves for next time",
          text: "The GM only needs to prepare the Old Court hearing the party chose to create, update two clock stages, and write one new rumour from the crews. No new district was drawn, and the session still offered three directions the players were free to refuse.",
        },
      ],
    },
    {
      kind: "list",
      heading: "The session loop",
      intro:
        "Run the same five steps each session. The loop is what converts free movement into focused prep:",
      items: [
        {
          term: "Show any changes",
          text: "Open in a recurring location. If an established cause moved a clock, show one visible sign: a queue, a closure, a price, or a new patrol. Otherwise, begin with a lead or detail already in play. Keep it to a scene the players can act in, not a summary of off-screen events.",
        },
        {
          term: "Offer the leads the city produced",
          text: "Put two or three leads on the table, each attached to a district, a contact, and a cost. Include at least one lead that follows from what the party did last session, so their earlier choices visibly generate later play.",
        },
        {
          term: "Let them move in any order",
          text: "Ask where they go first and let the route matter. Travel inside the city should be brief, but a watched bridge, a closed gate, or a slow quiet lane can still shape the plan and the hour they arrive.",
        },
        {
          term: "Review clocks and record what changed",
          text: "During or after play, review clocks for established actions, events, or periods of fictional time that moved them. Record changes that actually occurred, whether lasting, temporary, or favourable; if nothing changed, leave the key as it is.",
        },
        {
          term: "Ask where they are heading next",
          text: "End by asking which district or lead they intend to pursue next session. Prepare that ground in depth and leave the rest at key level. If they change their minds at the table, the key and clocks still let you run the other districts at shallow depth.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Before session one, and between sessions",
      intro:
        "Confirm the city is ready to be roamed, then keep the between-session work small:",
      items: [
        "About five districts are drawn as boxes on one page, each with a job, a route in, one recurring location, and one named contact.",
        "Every contact owes, fears, supplies, or reports to someone in another district, and the lines are drawn on the shared key.",
        "Around six rumours are written, each naming a place in one district and a person or pressure in another; one is out of date and one is exaggerated.",
        "Three to five clocks are named as changes in the city, each with a visible sign written for its next stage.",
        "After each session: review clocks for established causes, record any changes that actually occurred, and prep in depth only the district the players chose next.",
      ],
    },
  ],
  systemsThatSupportThis: [
    {
      system: "Blades in the Dark",
      rationale:
        "Progress clocks track projects and threats in segments, district hunting grounds and claims anchor a crew to named ground, and heat and faction status record how the city pushes back after each score.",
      href: "https://bladesinthedark.com/progress-clocks",
    },
    {
      system: "Urban Shadows",
      rationale:
        "Debts between characters and the city circles turn contacts in different districts into obligations that can be called in, refused, or traded, so movement across the city runs through relationships rather than streets.",
      href: "https://magpiegames.com/collections/urban-shadows",
    },
    {
      system: "Worlds Without Number",
      rationale:
        "The faction turn gives rival powers goals and actions that resolve between sessions, which supplies the off-screen movement a city clock needs when the party spends its time elsewhere.",
      href: "https://www.drivethrurpg.com/product/348809/Worlds-Without-Number-Free-Edition",
    },
  ],
  codexConnection: {
    heading: "Keeping districts, contacts, and debts linked",
    paragraphs: [
      "An urban sandbox asks you to hold five districts, their contacts, the debts between those contacts, and several clocks at once. Codex Cryptica holds districts, locations, and people as linked entities in a local-first campaign graph, so recording that Ana Voss now owes the party a favour, or that the dock crews have agreed to wait for the hearing, updates the same record every later session reads from.",
    ],
    linkText: "Explore the Sandbox RPG Campaign Manager",
    href: "/for/sandbox-campaigns",
  },
  relatedTools: [
    {
      title: "Settlement generator",
      description:
        "Seed a district with a job, a recurring location, and local pressure you can place on the key.",
      href: "/generators/settlement",
    },
    {
      title: "NPC generator",
      description:
        "Draft a district contact, then write the debt or fear that connects them to another district.",
      href: "/generators/npc",
    },
    {
      title: "Faction generator",
      description:
        "Give the power behind a clock a goal and a rival before you name the clock after the change it wants.",
      href: "/generators/faction",
    },
  ],
  relatedTopics: [
    {
      title: "Crime & Urban Sandbox Campaigns",
      description:
        "Find campaign systems, city design, rival factions, heat mechanics and solo play in one topic hub.",
      href: "/topics/crime-campaigns",
    },
    {
      title: "Running and Designing RPG Heists",
      description:
        "Scores, targets, and getaway pressure that fit naturally into a city sandbox between roam sessions.",
      href: "/topics/heists",
    },
  ],
  relatedForPages: [
    {
      title: "Sandbox RPG Campaigns",
      description:
        "Manage player-directed campaigns with relationship maps and faction tracking.",
      href: "/for/sandbox-campaigns",
    },
  ],
  relatedAnswers: [
    "how-do-you-prepare-a-sandbox-rpg-campaign",
    "how-do-you-run-an-rpg-campaign-in-one-city",
    "how-do-you-run-factions-in-a-sandbox-campaign",
    "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
    "how-do-you-track-faction-turns-between-rpg-sessions",
    "how-do-you-create-a-fantasy-city-that-feels-alive",
    "how-to-create-a-cyberpunk-city-district",
    "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
    "how-do-you-run-a-heist-in-a-tabletop-rpg",
    "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
    "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
    "how-do-you-generate-useful-rpg-rumours",
  ],
  discovery: metadata.discovery,
  seo: {
    title:
      "How do you run an open-world urban sandbox campaign? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-run-an-open-world-urban-sandbox-campaign.jpg",
    imageAlt:
      "Twilight harbour city with working docks, a crowded market, terraced housing, and a lantern-lit stepped lane across five districts",
  },
};
