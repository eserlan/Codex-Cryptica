import metadata from "./metadata/what-rpg-systems-work-best-for-a-gta-style-campaign";
import type { AnswerConfigInput } from "../schema";

export const whatRpgSystemsWorkBestForAGtaStyleCampaign: AnswerConfigInput = {
  slug: "what-rpg-systems-work-best-for-a-gta-style-campaign",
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
      heading: "What GTA-style asks of a system",
      paragraphs: [
        "Grand Theft Auto is a video game series by Rockstar Games. No official or licensed Grand Theft Auto tabletop roleplaying game (RPG) has been published, and this page has no connection to Rockstar. A GTA-style tabletop campaign therefore means borrowing the shape of play, not the setting or branding: a crew at liberty in a modern city, work taken from fixers and fences, money and reputation spent between jobs, rivals who react, and police attention that rises when jobs get loud.",
        "That shape separates the candidates more clearly than genre does. Ask which part the rules should carry for you: the crew and its turf, the action set piece, the open city between jobs, or a single evening of crime going wrong. A system can be excellent at one part and silent on the others, and the silent parts become the Game Master (GM) prep you have to supply yourself.",
      ],
    },
    {
      kind: "table",
      heading: "Decision table: direct fit, adaptation and limits",
      headers: ["System", "Fit", "Choose it when", "Limit to accept"],
      rows: [
        [
          "Copperhead County",
          "Direct modern fit",
          "You want a present-day criminal crew, turf and police pressure in a long campaign",
          "An early-access Forged in the Dark PDF on itch.io (playable, still in development) set in rural and small-city Tennessee noir; relocate its county factions for a coastal metropolis",
        ],
        [
          "Blades in the Dark",
          "Adaptation",
          "You want crew advancement, flashbacks, downtime and a wanted level, and will reskin its haunted industrial fantasy city as a modern one",
          "Ghosts, electroplasm and nineteenth-century technology are written into the setting, so vehicles, phones and firearms need table agreements",
        ],
        [
          "Everyday Heroes",
          "Direct modern fit",
          "Your group knows Dungeons & Dragons fifth edition and wants modern classes, firearms and chase rules without learning a new engine",
          "It models heroic action characters rather than a crew; turf, heat and faction turns are campaign structure the GM adds",
        ],
        [
          "Outgunned",
          "Direct modern fit",
          "You want fast cinematic action, chases and heists in the style of an action film, in short campaigns or one-shots",
          "Heroes are larger than life and the focus is the set piece; running a business, holding turf and tracking a city economy sit outside its centre",
        ],
        [
          "Cyberpunk RED",
          "Adaptation",
          "You want detailed gunplay, vehicles, fixers and gangs in a dense city, and the group is happy to move the campaign into the near future",
          "Night City in 2045, cyberware and its corporations are the setting as written; stripping out the future technology is a conversion, not a switch you flip",
        ],
        [
          "Cities Without Number",
          "Adaptation",
          "You want a sandbox where factions scheme between missions and the players pick their own jobs across a city you build with its generators",
          "Cyberpunk as written, with hacking and cyberware; its free version makes trying it cheap, but a present-day game needs the same conversion work as Cyberpunk RED",
        ],
        [
          "Fiasco",
          "Direct modern fit, one session only",
          "You want one evening of small-time crime collapsing under bad decisions, with no GM and no preparation",
          "Characters and their relationships are built to fall apart in a single session; it has no campaign advancement, turf or sandbox play",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "The crew campaign: Copperhead County and Blades in the Dark",
      paragraphs: [
        "Forged in the Dark games, the family descended from Blades in the Dark, run a campaign as a repeating cycle. The crew takes a score, a criminal job played out with flashbacks that let players establish preparation when a problem appears, rather than planning every step beforehand. Downtime follows: the crew is paid, injuries and stress are treated, and heat, the record of official suspicion from the job, can push the crew up a wanted level. Factions advance their own goals on progress clocks between scores, so a rival gang acts while the crew is busy elsewhere.",
        "Copperhead County takes that cycle into present-day organised crime and political corruption in a fictional slice of Tennessee, so the modern details are already in place. Blades in the Dark itself is set in Doskvol, a haunted industrial city of lightning barriers and ghost fields. Its crew types, claim maps and entanglements transfer well; its technology and supernatural elements do not, and the group should decide early how it is replacing them. If the campaign you picture is mostly jobs, turf and consequences, start here before considering a more traditional game.",
      ],
    },
    {
      kind: "prose",
      heading:
        "Traditional modern action: Everyday Heroes, Cyberpunk RED and Cities Without Number",
      paragraphs: [
        "Everyday Heroes, from Evil Genius Games, rebuilds the d20 Modern idea on 2014 fifth-edition rules: six attribute-based hero archetypes branching into roughly twenty modern classes, plus professions, backgrounds and rules for firearms and chases. A group that already plays Dungeons & Dragons can read a character sheet in minutes. What it does not supply is the campaign loop above: nobody tracks the crew as a character, and police attention, turf and rival moves are procedures the GM designs or borrows. Choose it when moment-to-moment competence and familiar combat matter more than crew bookkeeping.",
        "Cyberpunk RED, from R. Talsorian Games, offers ten Roles from Solo and Fixer to Nomad, detailed combat and a worked city of gangs and corporations in Night City. Cities Without Number, from Sine Nomine Publishing, is built the other way round: lighter old-school rules, generators for districts, gangs and missions, faction schemes and a heat system that give a sandbox city momentum between sessions, with a free version of the core rules. Both are credible urban crime games the moment the group accepts cyberware and a near future. Neither is a present-day game without conversion work, and it is better to relocate your campaign to their futures than to strip out parts the character options assume.",
      ],
    },
    {
      kind: "prose",
      heading: "One session, cinematic play and solo play",
      paragraphs: [
        "Fiasco, from Bully Pulpit Games, is a Game Master-less game for three to five players that runs in a single session. In both the current card-based edition and the earlier dice-based Fiasco Classic, on each turn a player chooses either to frame the scene or decide how it resolves while the rest of the table handles the other half. A playset supplies relationships, needs, locations and objects; the Tilt introduces two complications at the midpoint before an Aftermath settles how badly things ended. It reproduces a crime film in which the plan fails better than any game on this page. It will not sustain the same crew for ten sessions, and asking it to do so fights its design.",
        "Outgunned, from Two Little Mice, sits between Fiasco and a campaign game: its Director's Cut system rolls small pools of six-sided dice looking for matched pairs and triples, and play is built around action and heist films. Use it when the evening itself should feel like the set piece, including the chase, and treat turf and money as light bookkeeping between adventures.",
        "None of these games is a dedicated solo campaign system. For solo play, keep the group system you prefer and add an emulator such as Mythic Game Master Emulator Second Edition, which answers the questions a GM would normally settle with fate charts and meaning tables while your chosen rules resolve the actions. Fiasco is often mistaken for a solo option because it has no GM; it still needs a table of players inventing each other's complications, which is a different job from an emulator's.",
      ],
    },
    {
      kind: "example",
      heading: "One job, two tables",
      paragraphs: [
        "A three-person crew in a fictional coastal city needs money quickly, and a fence offers them a job: take a rival crew's takings from a cash office before the money moves at midnight. The job is a game situation, run two ways.",
      ],
      items: [
        {
          term: "At the Copperhead County table",
          text: "The crew accepts the score and uses a flashback to establish that their driver parked a second car nearby earlier that day. Inside, a locked grille was not in the fence's description. The driver forces it with an action roll that succeeds with a consequence: the grille opens, but its silent alert turns a street camera onto their getaway and records the second car's plate. The crew gets the rival's takings and is paid by the fence. The recorded plate raises Heat, and because the job hit a rival crew, its faction clock advances. In downtime, the crew chooses Low-profile to cool Heat, leaving each member one free activity; one player uses Bank/Live Large to clear stress.",
        },
        {
          term: "At the Everyday Heroes table",
          text: "The crew chooses the same approach: while one member distracts the guard, the driver forces the grille with a crowbar. Her ability check succeeds and they reach the cash, but the alert turns a street camera onto their getaway and records the second car's plate. Before play, the group agreed that the GM would note two consequences after each job: police follow up when the crew leaves identifiable evidence, and a crew whose money is taken responds. The GM records both; next session, police begin looking for the car and the rival crew comes after its takings. The prepared office map can help run this approach, but the group's simple note-based procedure, rather than a supplied heat or faction system, carries those consequences between jobs.",
        },
        {
          term: "What the comparison shows",
          text: "Both crews got the cash and left the same evidence, so both face police attention and a rival response. Copperhead County supplies Heat, faction and downtime procedures for those consequences; this Everyday Heroes group agreed a simple procedure of its own. A prepared map can serve either table. The demonstrated difference is how much of the campaign procedure comes with the game and how much the group adds.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Before you commit to a crime system",
      intro: "Settle these with the group before anyone buys a rulebook:",
      items: [
        "Name the campaign loop you want most: crew and turf, tactical modern action, an open sandbox city, cinematic set pieces, or a single evening of crime going wrong.",
        "Decide whether the setting must be the present day. If it must, shortlist Copperhead County, Everyday Heroes and Outgunned before converting a cyberpunk game.",
        "Ask who tracks police attention and rival factions between sessions: a shared mechanic such as heat and faction clocks, or the GM's own notes. Agree this openly, because it shapes every session after the first job.",
        "Agree the tone boundary for fictional crime at your table, including which crimes stay off screen, and build an original city and cast so players can steer the campaign rather than replay a video-game plot.",
        "For solo play, budget for an emulator alongside your chosen system rather than expecting a group game to referee itself.",
        "Read the quickstart or free version where one exists, as with Cities Without Number, and run one job before committing to a long campaign.",
      ],
    },
  ],
  systemsThatSupportThis: [
    {
      system: "Copperhead County",
      rationale:
        "A Forged in the Dark game of present-day organised crime whose crew, score, heat and downtime cycle carries a modern crime campaign without reskinning.",
      href: "https://zzzwizard.itch.io/copperhead",
    },
    {
      system: "Blades in the Dark",
      rationale:
        "Its crew sheet, claim map, flashbacks, heat and wanted levels give a criminal crew shared advancement and police pressure, in a haunted industrial setting that needs adapting for the present day.",
      href: "https://bladesinthedark.com/",
    },
    {
      system: "Everyday Heroes",
      rationale:
        "Built on 2014 fifth-edition rules for the modern world, with six attribute-based archetypes, twenty modern classes, professions, firearms and chase rules for groups who want familiar tactical play.",
      href: "https://evilgeniusgames.com/",
    },
    {
      system: "Cities Without Number",
      rationale:
        "Faction schemes, a heat system and generators for districts, gangs and missions give a city sandbox momentum between jobs; a free version of the core rules is available.",
      href: "https://www.sinenominepublishing.com/",
    },
  ],
  codexConnection: {
    heading: "Track the city whichever system you choose",
    paragraphs: [
      "Codex Cryptica does not run any of these rule systems, and it will not track heat or roll a score for you. What it holds is the city around the jobs: the fence who offered the work, the rival crew whose clock is advancing, the districts the crew holds and the debts they owe, recorded as linked campaign material you can find again between sessions.",
      "That support is system-agnostic, so it stays useful if the campaign starts in one game and the group later moves it to another.",
    ],
    linkText: "See Codex Cryptica for sandbox campaigns",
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
        "Frameworks, target design and worked examples for running criminal jobs at the table.",
      href: "/topics/heists",
    },
  ],
  relatedTools: [
    {
      title: "Heist generator",
      description:
        "Draft a score with casing intel, layered security, complications and getaway routes for your crew's next job.",
      href: "/generators/heist",
    },
    {
      title: "Faction generator",
      description:
        "Create rival crews and organisations with goals and resources for the factions acting between jobs.",
      href: "/generators/faction",
    },
  ],
  relatedForPages: [
    {
      title: "Codex Cryptica for Sandbox Campaigns",
      description:
        "Support for player-directed campaigns where factions, locations and consequences stay connected between sessions.",
      href: "/for/sandbox-campaigns",
    },
    {
      title: "Codex Cryptica for Cyberpunk RED",
      description:
        "Notes and worldbuilding support for groups whose crime campaign moves into Night City.",
      href: "/for/cyberpunk-red",
    },
  ],
  relatedAnswers: [
    "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
    "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
    "how-do-you-run-a-heist-in-a-tabletop-rpg",
    "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
    "how-do-you-run-character-roles-in-a-cyberpunk-rpg",
    "how-do-you-run-a-chase-in-a-tabletop-rpg",
    "what-rpg-system-is-good-for-solo-play",
    "what-rpg-works-for-political-intrigue-and-faction-play",
    "what-rpg-should-i-play-for-investigative-horror",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "Best RPG systems for a GTA-style campaign | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/what-rpg-systems-work-best-for-a-gta-style-campaign.jpg",
    imageAlt:
      "Three fictional crew members talking beside an unbranded sedan on a palm-lined coastal city street at sunset, with a marina behind them",
  },
};
