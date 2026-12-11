import metadata from "./metadata/how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg";
import type { AnswerConfigInput } from "../schema";

export const howDoYouCreateACriminalUnderworldForATabletopRpg: AnswerConfigInput =
  {
    slug: "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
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
        heading: "Start with demand, not with a boss",
        paragraphs: [
          "An underworld is a fictional network, not a single villain with henchmen. It exists because ordinary people in your setting want something they cannot get openly: untaxed cargo landed at night, a debt settled without a magistrate, a forged pass, a card game that pays out, a missing heirloom recovered without questions. Name that demand first. It tells you who the customers are, and customers are what keep the network alive after the party arrests, robs or recruits any one member.",
          "Keep the detail at story level. The game needs to know that a crew lands untaxed brandy and that the harbour watch suspects where, not how a real smuggling operation would be run. Motives, territory and consequences carry the play; operational detail adds risk to the fiction and nothing to the session.",
        ],
      },
      {
        kind: "list",
        heading: "Five parts that make the network playable",
        intro:
          "Write one or two lines for each. If a part is missing, the party will find the gap before you do.",
        items: [
          {
            term: "Demand",
            text: "What is wanted, by whom, and why it cannot be bought openly. A port that taxes brandy heavily creates different criminals from a city where a temple bans fortune-telling.",
          },
          {
            term: "Territory and income",
            text: "Which docks, market rows, bridges or villages each group holds, and what fictional income that ground gives them. Territory the players can walk through beats a list of crimes they only hear about.",
          },
          {
            term: "People in the middle",
            text: "The intermediaries who connect groups that will not meet directly: a fence who buys from two rival crews, a debt broker both sides trust, a barge captain who carries messages. Intermediaries are the NPCs (non-player characters) the party will actually talk to.",
          },
          {
            term: "Debts and protection",
            text: "Who owes money, a favour or silence to whom, and who pays for protection from whom. A debt gives a group a reason to act this week; protection gives stallholders a reason to lie to the watch.",
          },
          {
            term: "Pressure from outside",
            text: "A watch captain with a promotion to win, a new tax, a visiting inspector, a bad harvest that makes customers desperate. Outside pressure stops the underworld sitting still between the party's visits.",
          },
        ],
      },
      {
        kind: "example",
        heading: "Worked faction map: the Saltmarket in Brinehaven",
        paragraphs: [
          "Brinehaven is an invented port. Its council taxes brandy and lamp oil, so both are landed at night. Four actors and the lines between them are enough to run the district. Read each line as a sentence: who needs whom, and who can hurt whom.",
        ],
        items: [
          {
            term: "The Miregate Crew holds the east mudflats",
            text: "They land untaxed brandy for publicans in the Saltmarket. They pay the Lantern Keeper, the Pale Lantern Society's broker, for word of watch patrols, and they owe the Ledger Hands for the boat they lost last winter.",
          },
          {
            term: "The Ledger Hands hold the debt books",
            text: "A family of clerks who lend coin to crews and stallholders and keep written records nobody else may see. They want the Miregate debt repaid before the council audits the harbour tax receipts. The current account for last winter's lost boat remains unpaid, and the crew has asked for an extension. They will not lend to the Pale Lantern Society, whose members pay in rumours that cannot be checked.",
          },
          {
            term: "The Pale Lantern Society sells information",
            text: "Fortune-tellers and cab drivers who trade in who met whom, who is suddenly spending, and which warehouse stood empty last night. They hold no ground. The Miregate Crew and Saltmarket stallholders buy from them, which is why nobody moves against them openly.",
          },
          {
            term: "Captain Ysolde Rann and the harbour watch",
            text: "Rann wants one public arrest before the audit to keep her post. She does not need to break the whole network, and the Ledger Hands know it, so they may offer her a small crew to save the debt books.",
          },
          {
            term: "What the party can observe and hear",
            text: "Brandy is cheap in the Saltmarket and lamp oil is dear, a stallholder pays a boy to watch the bridge, and a fortune-teller refuses payment in coin. None of that explains the map, but each detail points at one line on it. Rumours do the same out loud. One is true: the Miregate Crew pays the Lantern Keeper, the Pale Lantern Society's broker, for word of watch patrols. One is false: the Miregate winter-boat debt has been repaid; the Ledger Hands' current account still lists it as unpaid, and the crew has asked for an extension. Rumours let players find the lines without seeing your notes, and the false one gives investigation something to pay off.",
          },
        ],
      },
      {
        kind: "prose",
        heading: "What changes when the party interferes",
        paragraphs: [
          "Run consequences along the lines you have already drawn. Suppose the party burns the Miregate boat to stop a landing. Work through the map: brandy prices rise within days, so publicans look for a new supplier; the Ledger Hands lose their repayment and press two stallholders who owed smaller sums; the Pale Lantern Society sells the story of the fire three times, in three versions; Captain Rann claims the fire proves her patrols work and asks the council for more men. The party sees the price rise, the pressed stallholders and at least one rumour. They do not need to see your notes.",
          'That is the test of the map. If you can answer "who gains, who loses, and what would a bystander notice?" for a disruption, the underworld will keep generating scenes without a script. If you cannot, add a debt or an intermediary before you add another faction.',
        ],
      },
      {
        kind: "list",
        heading: "Hooks that come off the map",
        intro:
          "Each hook below is one line of the Brinehaven map pulled until it reaches the party. Write yours the same way: pick a connection, then put its strain in front of the players.",
        items: [
          {
            term: "The debt comes due",
            text: "The Ledger Hands ask the party to collect the Miregate debt, in coin or in service, before the audit. Refusing is also an answer, and the Ledger Hands will remember it.",
          },
          {
            term: "A rumour with a price",
            text: "A Pale Lantern fortune-teller offers to sell the party one true fact about the night landing, and warns them that the same fact has already been sold to someone else.",
          },
          {
            term: "Protection, offered politely",
            text: "A friendly stallholder begs the party to be seen drinking at her stall this week. She does not explain why. The Miregate Crew, who have just lost income, are choosing which stalls still count as theirs.",
          },
          {
            term: "The useful arrest",
            text: "Captain Rann offers to overlook the party's own recent trouble if they can give her one arrest that looks well in a report. Every group on the map will have a view on who she takes.",
          },
        ],
      },
      {
        kind: "prose",
        heading: "A rival gang is one node, not the whole map",
        paragraphs: [
          'Designing one memorable rival gang (its leader, signs, habits and grudge against the party) is a different job from building an underworld. A gang answers "who opposes us this month?"; an underworld answers "what happens to the price of brandy, the watch and three people\'s debts when that gang falls?" Build the map first if the campaign will return to the same streets. Build only the gang if the party is passing through and will never see the consequences land.',
          "The same distinction keeps scope under control. Three or four connected actors, one intermediary and one outside pressure will carry a district. Add a new actor only when an existing line cannot produce the scene you need.",
        ],
      },
      {
        kind: "checklist",
        heading: "Check the underworld before the first session",
        items: [
          "You can name the demand in one sentence, and it follows from a law, tax, ban or shortage in the setting.",
          "Each group holds ground or an asset the players can visit, threaten or take.",
          "At least one intermediary deals with two groups that will not meet directly.",
          "Every group owes something, is owed something, or pays for protection.",
          "One outside pressure is changing something this month; a date, such as an audit, helps but is not required.",
          "You have one rumour per connection, and at least one rumour is wrong in a way the party can discover.",
          "For one likely disruption, you can say who gains, who loses, and what a bystander would notice.",
        ],
      },
    ],
    systemsThatSupportThis: [
      {
        system: "Blades in the Dark",
        rationale:
          "Its crew claims map, turf and heat rules give an underworld mechanical weight: taking ground changes what a crew holds, and heat tracks how hard the watch responds.",
        href: "https://bladesinthedark.com/",
      },
    ],
    codexConnection: {
      heading: "Keeping the map current in Codex Cryptica",
      paragraphs: [
        "Record each group, intermediary and territory as a linked entity in your vault, with the debt or payment as the relationship. When the party burns the Miregate boat, update that one link and the graph shows which groups, people and places the consequence can reach. The faction generator can draft a starting group with a base, a resource others need, a goal and a rival if a blank page is the problem; the connections between groups are still yours to draw.",
      ],
      linkText: "Try the faction generator",
      href: "/generators/faction",
    },
    relatedTopics: [
      {
        title: "Crime & Urban Sandbox Campaigns",
        description:
          "Find campaign systems, city design, rival factions, heat mechanics and solo play in one topic hub.",
        href: "/topics/crime-campaigns",
      },
      {
        title: "Running and designing RPG heists",
        description:
          "The heist hub: running frameworks, target design and worked scores that can target places on your map.",
        href: "/topics/heists",
      },
    ],
    relatedTools: [
      {
        title: "Faction generator",
        description:
          "Draft one group with a base, a resource others need, a goal and a rival, then place it on your underworld map.",
        href: "/generators/faction",
      },
      {
        title: "NPC generator",
        description:
          "Name the fence, debt broker or lookout who carries messages between groups that will not meet.",
        href: "/generators/npc",
      },
      {
        title: "Heist generator",
        description:
          "Turn one warehouse, debt book or landing place on the map into a score the party can attempt.",
        href: "/generators/heist",
      },
      {
        title: "Secret society generator",
        description:
          "For the one actor on the map whose membership is itself hidden: cells, oaths and recognition signs.",
        href: "/generators/secret-society",
      },
    ],
    relatedAnswers: [
      "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
      "how-do-you-run-a-gta-inspired-tabletop-rpg-campaign",
      "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
      "how-do-you-run-an-open-world-urban-sandbox-campaign",
      "how-do-you-create-a-fantasy-faction",
      "how-do-you-run-factions-in-a-sandbox-campaign",
      "how-do-you-track-faction-turns-between-rpg-sessions",
      "how-do-you-create-a-secret-society-for-an-rpg-campaign",
      "how-do-you-run-a-heist-in-a-tabletop-rpg",
      "what-makes-a-good-heist-target-in-a-tabletop-rpg",
      "how-do-you-organise-npc-relationships",
      "how-do-you-run-a-conspiracy-campaign",
      "how-do-you-run-a-solo-crime-sandbox-rpg",
    ],
    discovery: metadata.discovery,
    seo: {
      title: "Create a criminal underworld for a tabletop RPG | Codex Cryptica",
      description: metadata.summary.seo.description,
      image:
        "https://assets.codexcryptica.com/og/how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg.jpg",
      imageAlt:
        "Criminal intermediaries in period coats study a hand-drawn district map by lamplight in a dockside warehouse at twilight",
    },
  };
