import metadata from "./metadata/how-do-you-run-a-gta-inspired-tabletop-rpg-campaign";
import type { AnswerConfigInput } from "../schema";

export const howDoYouRunAGtaInspiredTabletopRpgCampaign: AnswerConfigInput = {
  slug: "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  theme: "modern",
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Borrow the structure, not the setting",
      paragraphs: [
        "Interest around Grand Theft Auto VI makes the question timely, but a tabletop campaign should not copy Vice City, named characters, missions, logos, or dialogue from any video game. This page is an original method, not a Rockstar Games product and not affiliated with Rockstar or Take-Two Interactive. What transfers to the table is the shape of play: a crew with a home district, an open city of districts, short criminal jobs offered by contacts, and rising attention when the crew gets loud.",
        "Keep fictional crime at the level of game decisions: which contact to trust, which route to take, what to do when a camera catches the car. Do not turn jobs into instructions for real offences. Names, streets, gangs, and businesses in the worked example below are invented for this answer.",
      ],
    },
    {
      kind: "list",
      heading: "Session zero: agree the campaign the table wants",
      intro:
        "Spend the first half of session zero on limits and the second half on characters. Write the answers where everyone can see them:",
      items: [
        {
          term: "Tone and ceiling",
          text: "Agree how comic, grim, or grounded the crime stays, and what stays off screen. Name lines (content that never appears) and veils (content that fades to black) for violence, police encounters, harm to bystanders, and torture. A crew that knows the ceiling can improvise freely inside it.",
        },
        {
          term: "What freedom means here",
          text: "Define the sandbox promise in one sentence, for example: the crew can refuse any job, pick its own targets between jobs, and deal with consequences in any order. Also name what freedom does not mean, such as actions having no witnesses or the city waiting while the crew prepares.",
        },
        {
          term: "Crew before characters",
          text: "Choose the crew type first: couriers, fixers, burglars, getaway drivers, or a mixed crew for hire. Then give each character one tie to the home district, one debt or favour owed, and one contact who can offer work. Characters built this way arrive with reasons to take jobs and reasons to regret them.",
        },
        {
          term: "Failure the table accepts",
          text: "Agree what a bad job can cost: money, a burned safe house, an arrest that starts the next session, an injury, or a reputation hit. If arrest or character death is off the table, say so now and stock other costs, such as impounded cars, closed businesses, and contacts who stop calling.",
        },
      ],
      outro:
        "End by choosing the home garage, flat, yard, or business the crew shares. That base is where downtime happens and where consequences come home.",
    },
    {
      kind: "list",
      heading: "Build one fictional city on one page",
      intro:
        "Port Solano, the example city used below, fits on one page. Copy the shape, change every name:",
      items: [
        {
          term: "Five districts with one job each",
          text: "Old Port (impound yard, marina, night market), Canal Ward (garages, courier depots, the crew base), Vista Heights (hill houses, private security, one winding descent), Airport Flats (motels, freight roads, long straight getaways), and the Market Steps (shops, buses, crowds, cameras). Each district needs one place to meet, one place to hide, and one thing that makes driving or being seen there risky.",
        },
        {
          term: "Travel that creates choices",
          text: "Note two or three routes between districts and what each costs: the canal bridge is fast but has a toll camera, the harbour road is quiet at night but patrolled, the hill descent is short but hard on brakes and tyres. Players should choose routes for reasons they can state, not just move a token.",
        },
        {
          term: "Ordinary life that continues",
          text: "Give each district one routine: shift change at the yard, market set-up at dawn, last bus at midnight. Routines tell the crew when a street is crowded, when a clerk is alone, and who notices when something changes. For a fuller method, see the modern city answer linked below.",
        },
      ],
    },
    {
      kind: "list",
      heading: "Set up a faction triangle",
      intro:
        "Three factions are enough. Their interests pull in different directions, so a job may help one side and annoy another:",
      items: [
        {
          term: "Solano Harbour Police",
          text: "Want: a quiet harbour before a mayoral election. Resource: patrols, cameras, and the impound contract. Next move if ignored: add a camera car on the canal bridge and publish stills from the last noisy job.",
        },
        {
          term: "The Varga marina syndicate",
          text: "Want: keep the impound and marina contracts that wash its money. Resource: clerks, tow drivers, and a lawyer who arrives quickly. Next move if ignored: buy the lease on a garage the crew uses, then raise the price of every favour.",
        },
        {
          term: "The Canal Ward crews",
          text: "Want: keep police and the syndicate out of the Ward. Resource: lookouts, spare cars, and neighbours who say nothing useful to strangers. Next move if ignored: stop warning the crew about patrols until the crew proves it still shares work locally.",
        },
      ],
      outro:
        "Give each faction a scheduled move and the circumstances it needs. After a job, advance a move only if the players' actions made it easier and the faction has the means and opportunity to act; delay one only if they have blocked it. Otherwise, leave the schedule alone. Show any change in play: a new camera, a shuttered garage, a lookout who is not there.",
    },
    {
      kind: "list",
      heading: "Run every job on the same five-beat loop",
      intro:
        "The loop is the campaign. Repeat it, and vary the district, contact, and complication rather than the structure:",
      items: [
        {
          term: "Offer",
          text: "A contact offers a job with a prize, one known catch, and a deadline when the contact or situation gives a reason for one. Offer two jobs when you can and let the crew refuse either; a commission may lapse, or proceed without them only if the contact has the means and reason to carry it out. Change a faction position only when events support it.",
        },
        {
          term: "Legwork",
          text: "Give the crew two or three useful facts they can earn: a shift pattern, a camera position, a route problem, a clerk who owes a favour. Each fact should open a choice. Do not hide the only workable entry behind one roll.",
        },
        {
          term: "Job",
          text: "Run the job as a changing situation. Use a short clock or track for suspicion, pursuit, or time when your system has one; otherwise state what may worsen after a failed or slow action only when an established person, resource, or schedule can make it happen. If nothing responds, the situation can stay as it is.",
        },
        {
          term: "Getaway and aftermath",
          text: "If pursuit, a closing window, or another established danger creates pressure, end with a route choice under it. Otherwise, a clean escape can end quietly. Before the session closes, play any consequence the events support: who saw the car, who got paid, who feels cheated. A clean score with an angry contact is a better hook than a messy score with no witnesses.",
        },
        {
          term: "Downtime",
          text: "Let the crew spend money and time to repair cars, treat injuries, pay debts, lower police attention, and build standing. Downtime is where heat and reputation move, and where players choose what the next job will be about.",
        },
      ],
    },
    {
      kind: "table",
      heading: "Keep heat and reputation as two different tracks",
      headers: ["Track", "It measures", "It goes up when", "It falls when"],
      rows: [
        [
          "Heat",
          "How actively the police are looking for this crew",
          "Jobs are loud, witnessed, filmed, or leave a pattern in one district",
          "Lying low, changing cars and routes, paying fines through a contact, or taking a quiet job elsewhere",
        ],
        [
          "Reputation",
          "What the underworld believes the crew can do",
          "Jobs finish as promised, debts are paid, and contacts get their cut",
          "The crew cheats a contact or abandons a partner",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "Let consequences shape the next job when they arise",
      paragraphs: [
        "After each job, review what changed in three columns: a place, a person, and a price. A place might change when the yard adds a second clerk; a person when the tow driver who looked away now wants double; a price when spare cars cost more because the Ward crews are nervous. Record changes that actually follow from events. An improvement or no change belongs in the review too. Use a change in the next offer when it matters.",
        "Let heat rise only when the crew's actions leave evidence, witnesses, or a pattern the police can connect to them. If they are noticed, it can bite in small, visible steps: a patrol recognises the car and follows for a block; later, the crew may find its usual route watched and choose a slower one. A raid, arrest attempt, or forced move of base needs the means and circumstances to bring it about. Show earlier signs when they arise, and give the crew chances to cool down.",
      ],
    },
    {
      kind: "example",
      heading: "Worked first session: the impounded saloon in Port Solano",
      paragraphs: [
        "Session zero produced a three-person courier crew based in a Canal Ward garage: a driver, a fixer who knows the clerks, and a lookout who grew up by the Market Steps. Their first contact, garage owner Marta Ilves, offers a simple job. Her old saloon was towed to the Old Port impound yard this morning. A delivery ledger in the boot names customers the Varga syndicate would like to meet. Marta wants the ledger, not the car, before the yard opens on Monday.",
      ],
      items: [
        {
          term: "What the players can learn",
          text: "Legwork earns three facts the players can act on. The yard clerk finishes at 6 p.m. and the night guard walks the fence every half hour. A toll camera covers the canal bridge, but the harbour road camera has been broken for a week. The tow driver who brought the saloon in owes the fixer a favour from a past job. None of these facts solves the job; each one prices a different approach.",
        },
        {
          term: "The choice the crew makes",
          text: "The crew can pay the release fee with borrowed papers in daylight, ask the tow driver to swap the ledger during a legitimate collection, or enter the yard at night between guard rounds. They choose the night entry because they have no money for the fee, and they accept the known cost: the harbour road is quiet, but one neighbour walks a dog past the yard gate at irregular times.",
        },
        {
          term: "How the job turns",
          text: "Start the yard's four-part suspicion clock at 0/4. At 4/4, the guard calls for help and the yard begins an active search. The lookout spots the dog walker early, so the crew waits and loses time without advancing the clock. The driver then fails to open the saloon quietly; the boot latch clicks loudly and the guard turns back. Mark two parts of the clock. The fixer improvises by telephoning the yard office and claiming a lost wallet by the gate, which moves the guard away long enough to take the ledger. The crew leaves by the harbour road, avoiding the bridge camera they learned about.",
        },
        {
          term: "Aftermath the players feel next session",
          text: "Marta pays and reputation with the Canal Ward crews rises by one step: the crew kept a local promise. The guard reports a prowler, so the Harbour Police add the yard road to the evening patrol. That is a local security response, with no clue tying the prowler to this crew, so crew Heat stays unchanged. The Varga syndicate learns the ledger is missing and its lawyer visits the yard clerk, so the next offer changes: the tow driver, now frightened, asks the crew to move him out of Airport Flats before the syndicate questions him.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Launch checklist for the first two sessions",
      intro:
        "You are ready to run when you can point to each of these on paper:",
      items: [
        "Session zero notes name the tone, lines and veils, accepted costs of failure, and the crew base.",
        "One city page lists five districts, two routes between the districts the crew will use first, and one routine per district.",
        "Three factions each have a want, a resource, and a scheduled move with the circumstances needed to carry it out.",
        "The first offer states a prize, any deadline the circumstances justify, and one known catch; the crew can refuse it.",
        "Heat and reputation are written as separate tracks, with one small visible step the players will see when heat first rises.",
        "The first job has three learnable facts, and each fact opens a different approach rather than gating the only workable route.",
        "You have reviewed the first job for changes to a place, a person, and a price, and noted only what the events support, including improvements or no change.",
      ],
    },
    {
      kind: "prose",
      heading: "Where to go next",
      paragraphs: [
        "For a single job inside this campaign, use the heist framework for casing, layered security, and a compromised getaway. For the wider method behind the city, use the sandbox and single-city answers linked below. [The systems comparison](/answers/what-rpg-systems-work-best-for-a-gta-style-campaign) weighs direct modern fits against games that need adapting for this campaign. The system notes below name mechanics you can check at the publisher pages.",
      ],
      cta: {
        text: "Browse the heist topic hub",
        href: "/topics/heists",
      },
    },
  ],
  systemsThatSupportThis: [
    {
      system: "Blades in the Dark",
      rationale:
        "Its heat track and wanted level turn police attention into a campaign record, while the crew sheet, claims, and faction status make each score change who controls turf in the city.",
      href: "https://bladesinthedark.com/",
    },
    {
      system: "Urban Shadows",
      rationale:
        "Its debt economy and city faction circles make owing, calling in, and refusing favours the mechanism that keeps a modern city campaign moving between jobs.",
      href: "https://magpiegames.com/collections/urban-shadows",
    },
    {
      system: "Cortex Prime",
      rationale:
        "Its Plot Point economy, Complications, and Assets (including flashback-style scene preparation) let a caper crew establish gear or contacts mid-job and turn bad rolls into reversals rather than dead ends.",
      href: "https://www.cortexrpg.com/",
    },
  ],
  codexConnection: {
    heading: "Keep the city, crews, and consequences in one record",
    paragraphs: [
      "This campaign stays manageable when each district, faction, contact, car, and debt is recorded once and linked. Note the yard camera, Marta's ledger, the tow driver's fear, and the current heat step as connected campaign entities. When the next job changes one of them, the links show which offers, routes, and prices need to change with it.",
    ],
    linkText: "Explore sandbox campaign tools",
    href: "/for/sandbox-campaigns",
  },
  relatedTopics: [
    {
      title: "Crime & Urban Sandbox Campaigns",
      description:
        "Find campaign systems, city design, rival factions, heat mechanics and solo play in one topic hub.",
      href: "/topics/crime-campaigns",
    },
    {
      title: "Heist topic hub",
      description:
        "Frameworks, target design, worked examples, and generators for running one score inside a longer crime campaign.",
      href: "/topics/heists",
    },
  ],
  relatedTools: [
    {
      title: "Heist generator",
      description:
        "Generate a job with casing intel, layered security, complications, and getaway routes, then place it in a Port Solano district.",
      href: "/generators/heist",
    },
    {
      title: "Faction generator",
      description:
        "Draft a fourth faction or a replacement when the triangle breaks and a new power moves into the city.",
      href: "/generators/faction",
    },
    {
      title: "NPC generator",
      description:
        "Build clerks, tow drivers, lookouts, and contacts with wants and debts the crew can use or owe.",
      href: "/generators/npc",
    },
  ],
  relatedForPages: [
    {
      title: "Sandbox RPG Campaigns",
      description:
        "Manage player-directed campaigns with relationship maps and faction tracking between jobs.",
      href: "/for/sandbox-campaigns",
    },
  ],
  relatedAnswers: [
    "what-rpg-systems-work-best-for-a-gta-style-campaign",
    "how-do-you-run-a-heist-in-a-tabletop-rpg",
    "how-do-you-run-an-rpg-campaign-in-one-city",
    "how-do-you-prepare-a-sandbox-rpg-campaign",
    "how-do-you-run-factions-in-a-sandbox-campaign",
    "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
    "how-do-i-run-a-successful-session-0",
    "how-do-you-run-a-chase-in-a-tabletop-rpg",
    "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
    "how-do-you-run-a-solo-crime-sandbox-rpg",
    "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
  ],
  discovery: metadata.discovery,
  seo: {
    title:
      "How do you run a GTA-inspired tabletop RPG campaign? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-run-a-gta-inspired-tabletop-rpg-campaign.jpg",
    imageAlt:
      "Original coastal fictional city at golden hour with palm boulevard, canal bridges, harbour cranes, hill houses, and a small crew beside an older saloon car",
  },
};
