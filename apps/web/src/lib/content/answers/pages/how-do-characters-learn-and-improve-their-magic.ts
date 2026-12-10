import metadata from "./metadata/how-do-characters-learn-and-improve-their-magic";
import type { AnswerConfigInput } from "../schema";

export const howDoCharactersLearnAndImproveTheirMagic: AnswerConfigInput = {
  slug: "how-do-characters-learn-and-improve-their-magic",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Four dials matter before scale",
      paragraphs: [
        "Writers and Game Masters (GMs) often treat improvement as a single ladder where each rung means a larger effect. That habit creates two problems. In fiction, every new ability has to outdo the last one until earlier threats stop mattering. At the table of a tabletop roleplaying game (TTRPG), one character's growing numbers can quietly take over jobs that belonged to the whole group. Separate the four things that can improve and the ladder becomes a set of dials you can move independently.",
        "A learner can gain repertoire (more effects or applications), reliability (the same effect works under worse conditions or with less preparation), control (finer limits, such as affecting one person in a crowd instead of the whole room), and judgement (knowing when not to cast, what a working will cost, and how witnesses will react). Raw scale, meaning larger area, longer duration or greater force, is a fifth dial and the one readers and players notice fastest. If scale is the only dial that moves, escalation is built into the design. If the other dials move first, a master looks different from a beginner even when both are limited to the same room, the same hour or the same single target.",
        "Write one sentence for what a beginner can do, one for what a competent practitioner can do, and one for what a master can do. If the three sentences differ only in size words such as bigger, longer or stronger, revise them until at least two dials other than scale have moved. That single test prevents most endless escalation before play or drafting begins.",
      ],
    },
    {
      kind: "list",
      heading: "The learning path: five stages with different gates",
      intro:
        "Use these stages for one tradition in your setting, not as a universal biography. A character may enter at different points, skip a stage through patronage or theft, or stall permanently at any gate:",
      items: [
        {
          term: "Access",
          text: "The character can perceive or attempt magic at all. Access may come from aptitude, a place, an object, a patron or a first accidental success. Name how access is recognised, who can confirm it, and what happens to people who show it in the wrong place. Access without instruction produces wild, narrow or dangerous ability: strong in one repeated trick, unreliable everywhere else.",
        },
        {
          term: "Guided basics",
          text: "A teacher, text, spirit or supervised routine turns accidents into repeatable basics: how to start, stop, aim and pay the cost safely. The learner gains a small repertoire (often two or three effects) with strict conditions. Players should see the conditions at this stage: a spoken phrase, a prepared surface, daylight, a witness or a material that runs out.",
        },
        {
          term: "Supervised practice",
          text: "Repetition under correction builds reliability and control. The learner practises the same basics in worse conditions: tired, rushed, observed or with poor materials. Improvement here looks undramatic on paper, so show it in scenes: the working holds, the cost is paid cleanly, or the learner aborts without harm. This stage takes the longest and is where most learners stop.",
        },
        {
          term: "Independent competence",
          text: "The practitioner can be trusted alone: they choose effects, judge risk, refuse unsuitable jobs and teach basics to others. Competence is a social judgement as much as a skill level. Decide who grants it (a guild examination, a temple licence, a master's public word or a community's habit of asking for them) and what its loss means.",
        },
        {
          term: "Mastery and specialisation",
          text: "The master deepens one area at the expense of breadth, invents a variation, or learns to combine, counter or teach at a high level. Mastery should add choices, not remove limits. A master binder who can work two materials still cannot work a third, still tires, and still needs materials that someone controls. If mastery removes the original cost entirely, the earlier stages stop constraining the story.",
        },
      ],
    },
    {
      kind: "table",
      heading: "Bottlenecks: why progress stalls and what the stall creates",
      headers: [
        "Bottleneck",
        "What stalls",
        "What to show the reader or players",
      ],
      rows: [
        [
          "Teacher scarcity",
          "Guided basics and supervised practice",
          "Waiting lists, service owed to a master, travel to a school or the risk of learning from an unlicensed teacher",
        ],
        [
          "Cost of practice",
          "Reliability and repertoire",
          "Materials, fees or time priced per attempt, so learners practise cheap effects and avoid the one they need most",
        ],
        [
          "Body and material limits",
          "Scale and duration",
          "Fatigue, injury, ageing or a material that cracks, spoils or runs out; rest and supply become planning problems",
        ],
        [
          "Permission and licensing",
          "Independent competence",
          "Examinations, oaths, forbidden branches and unlicensed practice that works but cannot be sold or admitted in public",
        ],
        [
          "Risk of failure",
          "New repertoire and experimentation",
          "Known effects stay safe while new ones misfire; cautious practitioners plateau and reckless ones carry scars, debts or enemies",
        ],
        [
          "Plateau of talent or tradition",
          "Mastery",
          "A ceiling the tradition cannot pass, whether from aptitude, a missing text or a method that was never recorded; masters argue about the ceiling itself",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "Institutions decide who gets to improve",
      paragraphs: [
        "Training never happens in a vacuum. A school can standardise basics and examine competence, but it chooses its entrants and sets fees, terms and forbidden subjects. An apprenticeship gives close correction and real work, but ties the learner's progress to one master's goodwill, habits and blind spots. A temple or order can grant access and discipline together, at the price of obedience and a doctrine about which uses count as proper. Self-teaching from texts, ruins or experiment avoids those controls and pays for the freedom with gaps, misreadings and failures nobody warned the learner about. A patron, whether a spirit, a noble house or an older practitioner, can open a gate overnight and close it just as fast.",
        "Choose the dominant route for each tradition and state its trade-off in one line each: what it provides, what it charges, and whom it excludes. You need that line when you write prices, journeys and conflicts. A village learner who must travel to a city school for two winters faces different scenes from one who can learn at the kiln from an aunt, and a GM can turn either route into play: an entrance interview, a term of service, a stolen workbook or a master who will teach the basics but not the licensed branch.",
        "Keep the institution's interest visible. Schools protect their examinations, guilds protect their licences, and teachers protect methods that keep them needed. Those interests explain why knowledge does not spread evenly even when many people have aptitude, and they give an improving character someone to negotiate with, disappoint or leave, rather than a progress bar that fills on its own.",
      ],
    },
    {
      kind: "prose",
      heading: "Grow sideways before you grow upwards",
      paragraphs: [
        "When a character needs a visible advance, reach for lateral growth first: a new application of an old effect, the same effect made reliable in rain, darkness or haste, a narrower version that works discreetly, or the ability to counter, repair or teach what they already know. Lateral growth gives writers fresh scenes and gives players fresh decisions without raising the ceiling for every later threat. A practitioner who learns to hold a ward while moving has gained a real advantage; the ward itself need not cover a larger building.",
        "Reserve upward growth for steps the setting treats as expensive and uncommon: a longer duration that needs a fixed site, a second material that needs a second teacher, or a scale increase that needs a team, a rite or a licence. Price each upward step with time, obligation or risk, and let the price appear in play before the benefit does. If every character improves on the same schedule, vary what improves instead: one gains repertoire, another gains reliability, a third gains the standing to practise openly. The group then feels distinct, and no single character has to carry every magical job. When a game's rules grant magical advancement through levels or experience, keep those benefits on the rules' schedule. Both the 2014 and 2024 fifth-edition Dungeons & Dragons rules grant casters spells and higher-level spell slots through levelling; use the stages to explain those gains in the fiction and to shape NPCs. In freeform, skill-based or homebrew magic, the model can govern advancement directly.",
      ],
    },
    {
      kind: "example",
      heading: "Worked example: Joss learns clay-binding at the kilns",
      paragraphs: [
        "In this invented setting, binders persuade one worked material to hold a shape, a repair or a warmth. Nobody binds a second material without a second teacher, and fired clay cracks if it is bound while it is still cooling. The kiln guild examines competence and licenses public work. Use the stages below to prepare scenes; Joss is a kiln worker's child with access but no money for school fees.",
      ],
      items: [
        {
          term: "Access and guided basics",
          text: "Joss steadies a sagging pot on the wheel three days running before an aunt who binds clay for the kiln recognises the sign and agrees to teach the basics after work. In the first month Joss learns two effects under strict conditions: hold a crack shut while glue sets, and keep a kiln shelf level through one firing. Both need dry hands, spoken counts and unhurried time. The reader sees the conditions fail once in public: wet hands, a slipped count, and a shelf of bowls lost. The aunt charges no coin; she charges first claim on Joss's bound repairs for the kiln.",
        },
        {
          term: "Supervised practice and the cost bottleneck",
          text: "Through one winter Joss practises the same two effects with poor clay, tired hands and a kiln master calling time. Reliability improves: the crack-hold now works with damp hands, and the shelf-hold survives a rushed firing. Repertoire does not grow, because practice clay costs money and the aunt will not waste good stock on experiments. At the table, the GM shows this as a choice the players can act on: pay for good clay and learn faster, work the kiln's repairs and learn slowly, or borrow clay from a rival kiln and owe them a favour.",
        },
        {
          term: "Competence, permission and a lateral advance",
          text: "The guild examination asks for the two basics under observation, plus judgement: Joss must refuse a paid job to bind a cooling pot, because fired-too-soon clay cracks. Passing grants a licence for public repair work in the parish. The advance that changes play is lateral, not larger: Joss learns to hold a crack shut while moving, carrying a mended jar to a customer as the glue sets instead of leaving it on the kiln bench overnight. Scale has not moved. The jar is the same size; the choices around it are new, and the rival kiln now has a reason to hire, copy or discredit the method.",
        },
        {
          term: "Mastery stalls at the tradition ceiling",
          text: "A second material, wood, would let Joss bind cart frames and roof beams, but the only licensed wood-binder within reach teaches at the city school for fees Joss cannot pay, and the guild forbids its licensed clay-binders from taking unlicensed wood instruction. An unlicensed wood-binder works the river docks. Joss can deepen clay work instead, learning to read why a firing failed from the crack pattern, which makes Joss valuable as a teacher and an examiner. The ceiling produces the next story: save for school, break the guild rule in secret, or accept mastery inside clay and the standing that comes with it. None of those options requires a bigger effect.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Progression design checklist",
      intro:
        "Copy these lines into your notes for one tradition, then answer them for a beginner, a competent practitioner and a master before you write scenes or set advancement rules:",
      items: [
        "Access: how does a learner first perceive or attempt this magic, how is it recognised, and what happens when it appears in the wrong place?",
        "Instruction: who teaches the basics, what do they charge in coin, time, service or obedience, and whom do they refuse to teach?",
        "Four dials: what changes in repertoire, reliability, control and judgement between beginner, competent practitioner and master, separately from scale?",
        "Bottleneck: where do most learners stall, what causes the stall, and what can the reader or players see when a character reaches it?",
        "Permission: who judges competence, what public work needs a licence, and what can an unlicensed practitioner do but not admit or sell?",
        "Lateral growth: name two advances that add applications, reliability or standing without increasing area, duration or force.",
        "Priced upward step: what is the one rare scale increase in this tradition, and what time, obligation or risk must appear before a character gains it?",
        "Institutional interest: what does the school, guild, temple or teacher protect by controlling progress, and who loses when a learner finds another route?",
      ],
    },
  ],
  codexConnection: {
    heading: "Keep each learner's path with the tradition they study",
    paragraphs: [
      "Record the stages, bottlenecks and licences for a tradition alongside the guilds, schools and teachers that control them, so a character's next advance points to a person, a price and a place rather than a number. When a bottleneck changes, the linked records show which learners, settlements and rivals it touches.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedTopics: [
    {
      title: "Magic Systems Topic Hub",
      href: "/topics/magic-systems",
      description:
        "Explore magic creation, evaluate how it works at the table, and trace its effects on society.",
    },
  ],
  relatedAnswers: [
    "how-do-you-create-a-magic-system",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-create-social-classes-and-inequality",
    "how-should-magic-have-been-discovered-in-my-world",
    "how-do-you-balance-a-magic-system",
    "how-does-magic-change-society-in-a-fantasy-world",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How Do Characters Learn and Improve Their Magic? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-characters-learn-and-improve-their-magic.jpg",
    imageAlt:
      "A young clay-binder steadies a cracked pot on a kiln shelf while an older teacher watches, in warm kiln light with finished bowls nearby",
  },
};
