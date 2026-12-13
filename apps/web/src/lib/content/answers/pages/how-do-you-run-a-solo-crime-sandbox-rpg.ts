import metadata from "./metadata/how-do-you-run-a-solo-crime-sandbox-rpg";
import type { AnswerConfigInput } from "../schema";

export const howDoYouRunASoloCrimeSandboxRpg: AnswerConfigInput = {
  slug: "how-do-you-run-a-solo-crime-sandbox-rpg",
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
      heading: "What a crime sandbox adds to ordinary solo play",
      paragraphs: [
        "General solo play answers one problem: who decides what happens when there is no game master (GM) at the table? A crime sandbox adds a second problem. Your character chooses jobs that change circumstances or relationships, then sees how those changes carry forward. A string of unrelated burglaries and chases does not yet give you that.",
        "Keep all crime fictional and at the level of game fiction: patrons, targets, guards, clocks and consequences. You need three persistent pressures. Factions pursue their own moves between jobs. Heat records how much official attention your recent work has attracted. Debts, injuries and reputation change which jobs are offered next. When those three move on paper, the city answers back without a GM inventing a plot for you.",
      ],
    },
    {
      kind: "list",
      heading: "Set up a city you can hold on one page",
      intro:
        "Prepare the smallest underworld that can still refuse you something:",
      items: [
        {
          term: "One character with a pressure, not only a job title",
          text: "Write a role (courier, lookout, driver, fixer in training), one skill that solves problems and one pressure that costs money or safety, such as a debt, a dependent or a warrant under a false name. The pressure decides which risky jobs look worth taking.",
        },
        {
          term: "Three factions with incompatible wants",
          text: "For each faction record a name, what it controls, what it wants next and one named person who speaks for it. Three is enough at first: for example a dock syndicate that controls loading crews, a harbour watch that wants arrests before an inspection, and a neighbourhood association that wants the syndicate gone. Give each a four segment project clock for its next move.",
        },
        {
          term: "Five reusable places",
          text: "Name a home base, a place to hear offers, a place to sell or store goods, one official building and one neutral meeting place. Add one detail and one regular face to each. New streets and warehouses can appear in play; these five give rumours and pursuits somewhere familiar to land.",
        },
        {
          term: "One heat clock",
          text: "Draw a six segment clock labelled Heat, starting empty. Heat is a progress clock: a circle divided into segments that you fill when a stated trigger occurs. It measures attention, not guilt. At three segments patrols check papers in your usual streets. At six, start the next job with an official response already moving. At any level, clear two segments after a quiet downtime or a costly favour. Adjust the effects to your city, but write them down before play. For separate tracks by district and cool-downs priced case by case, use the fuller [tiered wanted-level track](/answers/how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg).",
        },
        {
          term: "A job board with three offers",
          text: "Keep three fictional jobs available at a time. Each needs a patron, a target or task, a place, a payment or favour, a likely complication and a faction with a stake in the outcome. Replace a completed or refused job after downtime, not during a job.",
        },
      ],
    },
    {
      kind: "list",
      heading: "The session loop",
      intro: "One session normally covers one job and its immediate fallout:",
      ordered: true,
      items: [
        {
          term: "Choose, do not browse forever",
          text: "Read the three offers and pick the one your character would take given money, heat and loyalty. If every offer feels equal, ask the oracle which patron is pressing hardest today, then commit. Refusing a patron who needed you urgently changes your standing with that faction; note the refusal, and tick its clock only if the refusal pushes the patron into a move with its own consequence.",
        },
        {
          term: "Case the job in two or three scenes",
          text: "Gather only facts that change a decision: entry, guard routine, who benefits, where the exit leads. Ask one oracle question per unknown and stop casing when you can state a plan and its worst likely failure.",
        },
        {
          term: "Run the job scene by scene",
          text: "State what your character attempts, resolve it with your chosen rules, and ask the oracle only about facts outside your control. A failed attempt changes position, time, noise or cost; it does not rewind the scene for another try at the same roll.",
        },
        {
          term: "Tick clocks on their triggers",
          text: "Fill one heat segment when a witness reports you, a camera or guard post records you, or you use open force in a watched place. Fill a faction project segment at the end of a job if that faction had time and reason to advance. Do not tick either clock simply because a die roll failed.",
        },
        {
          term: "Check for a reaction",
          text: "Check what established events change. Show a reaction only when they call for one: a patron pays less, a beneficiary offers access, a watch officer visits a contact, a rival leaves a warning, prices rise. A favourable result may bring a benefit, while a quiet or unresolved outcome may need no immediate response.",
        },
        {
          term: "Take downtime and write the city back down",
          text: "Spend or save the payment, treat injuries, clear heat only by the method you set up, update faction standing in plain words (owed, trusted, watched, barred), and write the next job board. End by noting where your character wakes up and who now wants them.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Choosing a job that creates a campaign",
      paragraphs: [
        "A useful job offer fits on four lines: who pays, what changes, where your character must go, and who has reason to care. Add the payment last. A loser is one useful conflict prompt; a beneficiary, new access or a dependency can move the sandbox too. Ask what changes and who has a stake in it; sometimes nobody reacts yet.",
        "Vary the verbs on the board. A theft, an escort across the city, a negotiation under a false pretext, a rescue from official custody and a delivery that must not be opened create different scenes and different kinds of heat. Avoid a board of three break-ins with different buildings pasted on. A useful default is to seed the board with an offer suggested by fallout, when one arises: the loser hires, the beneficiary expands, or a bystander asks for help. Other jobs can come from existing pressures or unrelated leads; no immediate sequel is required.",
      ],
    },
    {
      kind: "table",
      heading: "Who decides what you do not know",
      headers: ["Method", "Give it this job", "Watch out for"],
      rows: [
        [
          "Your chosen rules",
          "Whether your character succeeds at an attempt, and at what cost",
          "It cannot surprise you about the wider city on its own",
        ],
        [
          "A yes-or-no oracle",
          "Facts you do not control: is the clerk alone, has the patrol changed route",
          "Vague questions produce vague scenes; set the odds before rolling",
        ],
        [
          "Random tables or generators",
          "Names, rumours, job complications and the face behind a yes answer",
          "Rolling for every detail slows a job to a crawl",
        ],
        [
          "An AI game master",
          "Portraying patrons and guards, presenting a scene and answering in-character pressure",
          "Check its claims against your notes; recorded facts outrank a fluent contradiction",
        ],
        [
          "Your judgement",
          "What a result means, when a scene ends and which consequence matters most",
          "Do not use judgement to veto an answer you agreed to accept",
        ],
      ],
    },
    {
      kind: "prose",
      heading:
        "Using an oracle or an AI game master without losing the sandbox",
      paragraphs: [
        "For a simple oracle, write the odds in three steps before you roll a six-sided die: likely means yes on 3 or higher, even means yes on 4 or higher, unlikely means yes on 5 or higher. A roll of 6 can add a small extra detail and a roll of 1 can add a complication, but only when the scene needs one. Those numbers are an example procedure for this loop, not a rule for every solo system. If your system has its own oracle or action moves, use those instead and keep this page for the job, heat and faction structure around them.",
        "The non-AI route is paper, dice and tables: slower in conversation scenes, but every fact stays where you wrote it. An AI GM route, such as a system-light solo adventure where the AI portrays the world and responds to typed choices, handles dialogue and scene pressure well and needs the same discipline from you. After each scene, copy the facts you accept into your own record: who met whom, what changed hands, which clock ticked and why. If the AI contradicts that record later, your record stands and you restate it. Never let either method decide your character's choices; that decision is the game you came to play.",
      ],
    },
    {
      kind: "example",
      heading: "Worked example: the cold-storage ledger",
      paragraphs: [
        "Ilya Venn, a former ferry clerk, owes two payments to the Dock Syndicate. Heat sits at one of six segments after a noisy delivery. The job board offers a paid copy of the cold-storage ledger for a food merchant who needs its stock information, an escort job for the Neighbourhood Association, and a quiet delivery for an unknown patron. Ilya takes the ledger job because only it pays enough to meet the debt, even though the Harbour Watch may investigate an intrusion at the docks.",
      ],
      items: [
        {
          term: "Casing",
          text: "Ilya asks whether the night clerk works alone. That is unlikely during a stock count, so the answer needs 5 or higher; the roll is 6, yes, with an extra detail. A short name and rumour roll makes the clerk an old ferry colleague who still resents Ilya for a lost cargo. Casing stops there: Ilya has an entry, a social risk and a reason not to be recognised.",
        },
        {
          term: "The job",
          text: "Inside, Ilya tries to copy the ledger while the clerk checks the yard. The chosen rules resolve the attempt as a partial success: the copy is made, but it takes too long. The clerk returns, glimpses someone copying pages without seeing their face, and reports the intrusion directly to the Harbour Watch; a yard camera also records an unidentified figure leaving. Those observations establish one heat trigger, so Heat fills one segment and moves to two of six. The camera did not see a face, so no second segment is added.",
        },
        {
          term: "Faction reaction",
          text: "The job ends the week, so active project clocks are checked. The Harbour Watch wanted arrests before an inspection and receives the clerk's report of the intrusion; its clock fills one segment to two of four. The Dock Syndicate was not acting this week and does not move. The merchant accepts the agreed copy and pays in full, then warns that the watch has asked cold stores for their camera records.",
        },
        {
          term: "Downtime and persistence",
          text: "Ilya pays one debt instalment, records the clerk as a compromised contact, notes that the watch holds an unidentified recording, and writes a new board. One offer grows directly from the fallout: the clerk, through a cousin, will pay to learn who commissioned the copy. The next session starts from changed ground rather than a fresh city.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "After every job, record these six things",
      intro: "Two minutes of writing keeps the next session honest:",
      items: [
        "What changed hands, who paid, and what your character still owes or is owed.",
        "Heat now, the trigger for the last segment filled, and what would clear heat in this city.",
        "Each faction clock that moved, why it moved, and the visible sign your character could notice.",
        "Contacts whose standing changed because of established events, if any, stated in plain words such as trusted, frightened or barred.",
        "One fact from an oracle or AI GM that you accepted into the record, with any contradiction resolved.",
        "The three jobs currently on the board; add a fallout offer when an established consequence points to one.",
      ],
    },
  ],
  systemsThatSupportThis: [
    {
      system: "Blades in the Dark",
      rationale:
        "Scores, downtime actions, Heat and faction progress clocks already divide play into a job, official attention and a city that moves between scores.",
      href: "https://bladesinthedark.com/",
    },
    {
      system: "Scum and Villainy",
      rationale:
        "The same score and downtime structure moves to a starship crew taking jobs among sector factions, with Heat and faction status carrying between sessions.",
      href: "https://evilhat.com/product/scum-and-villainy/",
    },
    {
      system: "Worlds Without Number",
      rationale:
        "Its faction turn gives organisations assets and goals that advance between sessions, which a solo player can run on paper to make a city move beyond one character.",
      href: "https://www.drivethrurpg.com/product/348809/Worlds-Without-Number-Free-Edition",
    },
  ],
  codexConnection: {
    heading: "Keep the city that answers back",
    paragraphs: [
      "This loop creates patrons, contacts, factions and debts faster than a notebook margin holds them. Codex Cryptica stores each as a linked vault entry, so the clerk, the cold store and the Dock Syndicate stay connected between sessions, and its Solo Adventure Mode can put the Oracle in the GM chair for a system-light adventure grounded in those records when you want an AI GM instead of dice and tables. The clocks and the job board remain yours to keep; the vault keeps the people and places they point at.",
    ],
    linkText: "See Codex Cryptica for solo worldbuilding",
    href: "/for/solo-worldbuilding",
  },
  relatedTopics: [
    {
      title: "Crime & Urban Sandbox Campaigns",
      description:
        "Find campaign systems, city design, rival factions, heat mechanics and solo play in one topic hub.",
      href: "/topics/crime-campaigns",
    },
    {
      title: "Solo RPG topic hub",
      description:
        "The general solo loop, oracles, campaign notes and the generators that feed solo play.",
      href: "/topics/solo-rpg",
    },
    {
      title: "Heist topic hub",
      description:
        "Running heists and scores, target design and worked examples for the job at the centre of a session.",
      href: "/topics/heists",
    },
  ],
  relatedTools: [
    {
      title: "Heist generator",
      description:
        "Draft a fictional score with casing details, security, complications and a getaway to seed a job board.",
      href: "/generators/heist",
    },
    {
      title: "Faction generator",
      description:
        "Give a new faction a goal and a method when the board needs a third pressure.",
      href: "/generators/faction",
    },
    {
      title: "Rumour generator",
      description:
        "Produce leads that can become job offers or signs that a faction clock has moved.",
      href: "/generators/rumour",
    },
  ],
  relatedForPages: [
    {
      title: "Codex Cryptica for Solo Worldbuilding",
      description:
        "Turn oracle answers and session facts into connected canon for a solo campaign.",
      href: "/for/solo-worldbuilding",
    },
    {
      title: "Sandbox RPG Campaigns",
      description:
        "Manage player-directed sandbox campaigns with relationship maps and faction tracking.",
      href: "/for/sandbox-campaigns",
    },
  ],
  relatedAnswers: [
    "how-do-you-play-a-tabletop-rpg-by-yourself",
    "what-is-a-solo-rpg-oracle",
    "how-do-you-keep-notes-for-a-solo-rpg-campaign",
    "how-do-you-keep-a-solo-rpg-from-feeling-random",
    "how-do-you-run-a-heist-in-a-tabletop-rpg",
    "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
    "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
    "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
    "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
    "how-do-you-run-factions-in-a-sandbox-campaign",
    "how-do-you-prepare-a-sandbox-rpg-campaign",
    "how-do-you-track-faction-turns-between-rpg-sessions",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How do you run a solo crime sandbox RPG? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-run-a-solo-crime-sandbox-rpg.jpg",
    imageAlt:
      "A lone courier carrying a sealed case along a rain-wet dock street at night past lit warehouse windows and a distant watchtower light",
  },
};
