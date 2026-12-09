import metadata from "./metadata/how-does-magic-affect-a-fantasy-economy";
import type { AnswerConfigInput } from "../schema";

export const howDoesMagicAffectAFantasyEconomy: AnswerConfigInput = {
  slug: "how-does-magic-affect-a-fantasy-economy",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Start from bounded magic, not unlimited magic",
      paragraphs: [
        "A setting where any useful spell can be cast at any time, in any quantity, at no cost has no economy left to describe. Food, healing, transport and information stop constraining anyone, so prices become decoration and trade becomes a habit nobody needs. Most playable settings do not work that way, and treating unlimited magic as the default hides the choices that make magical trade interesting.",
        "Bounded magic behaves like any other way of getting work done. It needs someone able to do it, materials or time that could have been used elsewhere, and a result that can fail, run out, or arrive too late. Keep those limits fixed while you trace the effects. A keeping ward that needs a trained keeper, a measure of pine resin, and a sealed hold behaves differently from the same ward described only as keeping food fresh.",
        "Work with one capability the party will actually meet: keeping grain sound, sending a message, healing an injury, carrying a load, or nudging weather over one field. Follow that capability into one market, one route, or one workshop. A single traced capability gives you prices, jobs, and arguments you can use in play. A general claim about magic in the abstract gives you none of them.",
      ],
    },
    {
      kind: "list",
      heading: "Seven places to follow one capability",
      intro:
        "For the capability you picked, write one line for each heading below. If a line is hard to write, that gap usually marks the decision your setting still needs:",
      items: [
        {
          term: "Scarcity",
          text: "Name what stops being scarce and what becomes scarce instead. Grain that keeps for a season is easier to move, but ward-keepers in harvest week, clean resin, and sealed barges may now be the short supply. Price, waiting time, and bargaining power gather around the new bottleneck, so name who holds it.",
        },
        {
          term: "Substitutes",
          text: "Name the ordinary method the magic competes with, and when buyers switch back to it. Drying, salting, smoking, extra porters, and a slower courier all set a ceiling on what a magical service can charge. A ward that costs more than the spoilage it prevents, fails in wet weather, or changes the taste of the flour will lose custom to those older methods.",
        },
        {
          term: "Productivity",
          text: "State how much more one worker, crew, or workshop produces with magical help, and what limits that gain. A keeper who must ride with the barge can cover one downstream run at a time, so two keepers set the whole harvest-week capacity however many barges wait at the quay. Throughput per week is the useful figure, not the size of a single impressive casting.",
        },
        {
          term: "Transport",
          text: "Note how the capability changes distance, time, and loss on a named route. Cheaper carrying and lower spoilage make bulky, perishable, or urgent goods worth moving further, and they can move prosperity from a local mill or staging inn to a distant port. Ask which goods start travelling, which stop travelling, and which places gain or lose passing trade as a result.",
        },
        {
          term: "Labour",
          text: "Follow the work, not only the coin. Magical carrying shrinks porter work and grows work for keepers, seal-cutters, inspectors, and resin gatherers. Healing that returns injured workers sooner changes what employers will risk and what wages injured workers can demand. For each job that shrinks, name what those workers do next, who retrains them, and who resists the change.",
        },
        {
          term: "Regulation",
          text: "Decide who may sell the capability, how a buyer checks it, and who pays when it fails. Licences, guild seals, inspected reagents, and liability rules all add cost in coin, waiting, or paperwork, and they create frauds worth running: a forged seal, an unlicensed keeper, a ward renewed on paper only. Regulation shapes price as surely as the casting does.",
        },
        {
          term: "Externalities",
          text: "Externalities are costs or benefits that fall on people outside the bargain. Resin cutting that strips a hillside coppice, smoke from extra kilns, a village made dependent on one keeper, or quieter streets because fewer carts pass all land on neighbours who never bought a casting. Name who bears each effect, who complains first, and what they can do about it.",
        },
      ],
    },
    {
      kind: "table",
      heading: "The same capability under tighter and looser limits",
      headers: ["Limit you set", "When it is tight", "When it is loose"],
      rows: [
        [
          "Casters available",
          "Fees stay high, queues form at peak season, and patrons book keepers in advance",
          "Fees fall toward the cost of materials, and smallholders can buy the service directly",
        ],
        [
          "Cost per use",
          "Only high-value or bulky cargo justifies the casting, and substitutes keep the rest of the market",
          "Ordinary households use the service routinely, and mundane providers must specialise or leave",
        ],
        [
          "Reliability",
          "Buyers insure, duplicate, or keep the old method running beside the magic",
          "Buyers dismantle the old method, so a failure later becomes a crisis rather than an inconvenience",
        ],
        [
          "Legal access",
          "Licensed sellers charge for permission as well as skill, and unlicensed practice supplies a cheaper, riskier market",
          "Inspection focuses on fraud and failure, and price competition decides most bargains",
        ],
      ],
    },
    {
      kind: "example",
      heading: "Worked example: barley, salt, and a keeping ward",
      paragraphs: [
        "Woldham is an upland settlement that grows more barley than it can eat and has no salt of its own. Saltwick, a coastal port five days downriver, has salt pans and mills but poor grain land. The magical capability is a keeping ward: a trained keeper seals a barge hold so barley stays sound for the downstream run. The ward needs the keeper on board, pine resin for the seal, and an unbroken hold. The prices below are illustrative figures for this example, chosen so the arithmetic can be followed.",
      ],
      items: [
        {
          term: "The trade before the ward",
          text: "Without a ward, Woldham mills most of its barley at home because whole grain sours and sprouts on a slow barge. Flour travels badly in damp weather, so Saltwick buys what it can locally, pays dearly for imported grain in winter, and mills at small scale. Woldham spends its limited coin on salt brought upriver, and its millers, carters, and staging inns take a steady share of the work.",
        },
        {
          term: "The ledger with the ward",
          text: "A barge leaves Woldham with 100 sacks of barley. Unwarded, the crew expects to sell 82 sacks at Saltwick and throw 18 sacks away as spoiled. At an illustrative 10 copper a sack, that cargo earns 820 copper. Warded, the crew expects to sell 97 sacks and lose 3, earning 970 copper. The ward costs 60 copper on this run: 30 for the keeper, 20 for resin, and 10 for the port inspection and seal. The warded cargo nets 910 copper, a gain of 90 copper on the same harvest. The gain comes from spoilage avoided, not from barley created, and it disappears in any week when no keeper can be booked.",
        },
        {
          term: "Who gains, who loses, and who checks",
          text: "Saltwick millers gain steady whole grain and can mill larger batches. Barge crews gain longer contracts, and resin cutters gain a buyer who needs clean resin every week. Woldham millers lose grinding work and begin milling for local baking only, while two staging inns lose flour carts that now pass them by. Saltwick council requires a stamped seal before warded grain enters the granary, charges the inspection fee in the ledger above, and makes the barge owner liable when a sealed hold is opened early. An unlicensed keeper offering a cheaper seal at Woldham undercuts the guild rate and leaves buyers to argue about liability when a cargo sours.",
        },
        {
          term: "Side effects the party can see",
          text: "Resin cutting has thinned the coppice above Woldham, so household fuel costs more and the council has started licensing cutters. Harvest week now has a queue for the two licensed keepers, and a farmer who misses his slot must choose between the unlicensed keeper, drying his barley and accepting a lower price, or waiting while his grain heats in the stack. At Saltwick the party sees the change without a lecture: a seal being checked at the granary door, a Woldham miller looking for dock work, and salt sellers willing to take barley in payment because the barges now arrive sound.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Before magical trade reaches the table",
      intro: "For each capability your players will meet at market, confirm:",
      items: [
        "Have you stated who can cast it, what each use costs, how long it lasts, and how it fails?",
        "What ordinary substitute competes with it, and at what price, delay, or risk do buyers switch back?",
        "Can you write the gain in one ledger line: output before, output after, minus keeper, materials, and inspection?",
        "Which jobs shrink, which grow, and what do the workers who lose custom do next?",
        "Who may lawfully sell it, how does a buyer check the seal or licence, and who pays when it fails?",
        "What cost falls on neighbours who bought nothing, and where will the party see or hear that cost?",
        "Does one visible detail at market show the new arrangement: a queue, a seal check, a changed price, or a closed workshop?",
      ],
    },
  ],
  codexConnection: {
    heading: "Keep magical trade consistent in Codex Cryptica",
    paragraphs: [
      "A magical capability touches more notes than one settlement file holds comfortably: the keeper and her guild, the resin coppice, the barge route, the port inspection, and the millers who lost work. Codex Cryptica holds those as linked entities, so when a keeper is booked out or a seal rule changes, the settlements, factions, and prices that depend on the ward stay in the same place you prep from.",
      "Record the capability with its limits, then link it to the places that sell it, the workers it displaces, and the route it changes. The settlement and faction generators can supply the starting towns and guilds. The ledger, the bottleneck, and the side effects remain decisions for the Game Master (GM).",
    ],
    linkText: "Try the settlement generator",
    href: "/generators/settlement",
  },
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
      title: "Settlement generator",
      description:
        "Build the grain town, port, granary, and inspection office where magical trade becomes visible.",
      href: "/generators/settlement",
    },
    {
      title: "Faction generator",
      description:
        "Create the keepers guild, millers, resin cutters, and port council who gain or lose from the change.",
      href: "/generators/faction",
    },
    {
      title: "World generator",
      description:
        "Sketch the uplands, river, and coast so production, need, and the trade route have ground to sit on.",
      href: "/generators/world",
    },
  ],
  relatedForPages: [
    {
      title: "Fantasy Worldbuilding",
      description:
        "Shape economies, faiths and settlements that give magic a social home.",
      href: "/for/fantasy-worldbuilding",
    },
    {
      title: "Economy and Trade",
      description:
        "Price magical services, trade in reagents and follow the coin across regions.",
      href: "/for/economy-trade",
    },
  ],
  relatedAnswers: [
    "how-do-i-build-a-believable-economy-for-a-fantasy-world",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-create-social-classes-and-inequality",
    "how-do-scarcity-and-shortages-affect-prices-and-conflict-in-an-rpg-world",
    "how-do-trade-routes-shape-cities-and-kingdoms-in-an-rpg-world",
    "how-do-i-decide-what-a-settlement-produces-imports-and-exports",
    "how-do-i-build-a-believable-post-scarcity-civilisation",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How does magic affect a fantasy economy? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-does-magic-affect-a-fantasy-economy.jpg",
    imageAlt:
      "A fantasy river port where ward-keepers seal grain barges beside salt pans while inspectors check cargo at the quay",
  },
};
