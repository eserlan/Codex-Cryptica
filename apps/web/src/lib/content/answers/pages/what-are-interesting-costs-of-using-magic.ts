import metadata from "./metadata/what-are-interesting-costs-of-using-magic";
import type { AnswerConfigInput } from "../schema";

export const whatAreInterestingCostsOfUsingMagic: AnswerConfigInput = {
  slug: "what-are-interesting-costs-of-using-magic",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "A cost has to change the choice, not only the price",
      paragraphs: [
        "A [limit](/answers/how-do-you-design-limitations-for-a-magic-system) says what magic cannot do. A cost says what the caster, the party or somebody else gives up when it does work. The two are often confused, and the confusion produces flat design: a spell that drains a resource nobody tracks, harms a caster nobody cares about, or risks a consequence that never arrives at the table. If casting still feels like the obvious answer in every situation, the cost is decoration.",
        "Start from one effect your table or story actually uses, such as healing, sending a message, mending a gate or lighting a flooded road. Ask three questions about that effect before you invent any flavour: when does the bill arrive, who pays it, and can that payment be recovered, repaid or passed to someone else? The answers decide behaviour far more than the name of the resource does. A small cost paid at once encourages frequent, casual use. The same cost saved up and charged a month later encourages borrowing, denial and a difficult conversation when it lands.",
      ],
    },
    {
      kind: "table",
      heading: "Six kinds of cost, sorted by timing and bearer",
      headers: [
        "Kind of cost",
        "When and who pays",
        "What it changes at the table",
      ],
      rows: [
        [
          "Immediate",
          "At casting, paid by the caster",
          "Casters ration use within a scene and look for a mundane option first when the effect is minor.",
        ],
        [
          "Deferred",
          "Hours, days or a season later, usually paid by the caster or their household",
          "Magic solves today's problem by creating tomorrow's. Players plan around the due date or gamble that they will be elsewhere when it arrives.",
        ],
        [
          "Externalised",
          "At casting or later, paid by neighbours, a place, a patron or the next user",
          "Casting becomes a moral and political act. Bystanders demand licences, compensation or a ban, even when the spell helped them.",
        ],
        [
          "Opportunity",
          "At casting, paid as the better use that is now closed off",
          "The question stops being whether to cast and becomes what to spend the one casting, the quiet hour or the unmarked route on instead.",
        ],
        [
          "Social",
          "Over the following days, paid in standing, trust or obligation",
          "A successful casting can still cost the caster a favour owed, a reputation for meddling, or a place on a guild register they would rather avoid.",
        ],
        [
          "Uncertain",
          "At an unknown time, in an unknown size, paid by whoever is exposed when it lands",
          "Players weigh a gamble rather than a price. It stays fair when the kind and gravity of risk are telegraphed in advance, through clear rules in tactical play or omens and folklore in softer magic, even when the exact outcome stays unknown.",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "Incentives and recovery decide whether a cost is fair",
      paragraphs: [
        "Every cost trains behaviour, whether you intended it or not. If casting leaves the caster exhausted for a day, parties will rotate casters, hire a spare, or save magic for emergencies and trudge through minor problems on foot. If the bill can be paid in coin, wealthy casters will cast freely and poor casters will not, which is a statement about your setting whether or not you meant to make it. If a cost can be passed to an unnamed stranger, some casters will do so at once and others will refuse on principle. Name the behaviour you want, then check whether the cheapest way to obey your cost produces it.",
        "Recovery needs the same care as the charge. A cost that clears after one night of rest is a pacing tool: it spaces castings out but rarely changes a plan. A cost that clears only through a specific act, such as returning to a shrine, repaying a lender or spending a week without casting, creates journeys and appointments. A cost that never clears changes the character, so reserve it for effects the table agrees are major, and say so before the first casting. Where recovery is possible but slow, show progress in plain terms the player can track: a debt shrinking, a name fading from a register, a stretch of river running clear again. A cost nobody can see recovering feels like a punishment the game master (GM) applies by mood.",
      ],
    },
    {
      kind: "list",
      heading: "Costs for systems with no resource to spend",
      intro:
        "Free casting in resource terms does not have to mean free casting in the fiction. If your system has no mana, spell slots or fatigue track, move the price into time, attention, exposure or obligation:",
      items: [
        {
          term: "Time and attention",
          text: "The working takes an unbroken hour, a full night of watching, or the caster's complete attention while it lasts. The party pays by waiting, standing guard or travelling without their lookout, and an interruption wastes the attempt rather than merely delaying it.",
        },
        {
          term: "Exposure",
          text: "Casting can be seen, heard or traced. A light that guides the party also marks their position, a sending names both speakers to anyone listening at either end, and a mended gate leaves work that any inspector can date. The cost is being known about, and it is paid whether the spell succeeded or not.",
        },
        {
          term: "Obligation",
          text: "The effect works because somebody or something allows it: a patron, a guild, a river spirit or the keeper of a shared store. Each use is recorded and can be called in. The caster pays later, in service, and can refuse the price only by refusing the next casting as well.",
        },
        {
          term: "A closed alternative",
          text: "One bridge can be warded or one message sent before the tide turns, but not both. No resource is spent, yet the choice is real because the other need stays unmet and the table watches its consequence arrive.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked example: the harbour light at Kellwick",
      paragraphs: [
        "Kellwick is a harbour town cut off when the causeway floods. Its wardens can raise a steady light over the water so boats can cross the bay in the dark while carts wait for low water. The system has no resource pool: any trained warden can raise the light. The costs below are what stop the light from ending every travel problem in the campaign.",
      ],
      items: [
        {
          term: "The need",
          text: "The party reaches Kellwick at dusk with a wounded ally who needs the surgeon across the bay, and a cargo of grain that will spoil if it waits two days for the tide road. A boat can cross in an hour under the harbour light, or the party can wait, or hire a smuggler who knows the unlit channel and takes an undated favour in kind because his passengers can give no answers either.",
        },
        {
          term: "The cost stack",
          text: "Raising the light is immediate in one sense: the warden on duty must stand on the exposed jetty for the whole crossing and can do nothing else, so the harbour loses its lookout. It is externalised in another: the light draws the attention of the customs house, whose clerk records each crossing entered in the register and charges the boat's owner at the end of the month. It is social for the warden who raises it without an entry in the register, because the guild treats an unrecorded crossing as private hire and can strike her name off for a season. The uncertain part is stated plainly at the jetty: on a still night the light carries, and pilots from the rival port at Anselm can time Kellwick's traffic by it.",
        },
        {
          term: "What the players can choose",
          text: "The party can cross openly tonight by guaranteeing or reimbursing the boatman's customs bill, due at the end of the month. The warden leaves the harbour without its lookout for an hour, the beam may let Anselm's pilots time Kellwick's traffic on a still night, and the crossing puts the party's names and cargo in the monthly ledger read by the antagonist's agent. They can persuade a warden to raise the light off the register, keeping their names out of the ledger but risking her guild standing: if discovered, she can lose her place for a season, and the party will owe support to her household. Or they can refuse the light, wait two days for the tide road and stay unseen while the grain spoils and their wounded ally risks worsening before reaching the surgeon, or hire the smuggler through the unlit channel for an undated favour in kind. Each route offers a choice the players can weigh before they commit.",
        },
        {
          term: "Why it works",
          text: "No points were spent and nothing was rolled to decide whether the light worked. The choice came from timing, bearer and recovery: the party can repay the boatman's bill, a struck-off name takes a season to restore, and a favour owed to the smuggler has no date on it. Change who bears the charge and exposure: under a blanket harbour charter, the warden's guild runs scheduled night crossings, accepts the beam's visibility as a public risk, keeps no passenger ledger and leaves the keeper without personal liability. The same light then becomes a routine civic ferry with a queue instead of a dilemma. That is the test of the design: moving the cost should visibly move the behaviour.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Cost audit: run one effect through these questions",
      intro:
        "Take the effect your table uses most often and answer in one line each:",
      items: [
        "When does the cost fall due: at casting, on a stated later date, or at an unknown time within a stated range?",
        "Who pays it if the caster does nothing clever: the caster, the party, a named other person, a place, or a patron?",
        "Can the cost be passed on, paid in coin or worked off, and what does that transfer say about wealth and standing in the setting?",
        "How does the payer recover, how long does recovery take, and what visible sign shows that it is happening?",
        "What behaviour does the cheapest response to this cost produce, and is that the behaviour you want at the table?",
        "What can players see or ask before casting that tells them the likely price, so the cost reads as a choice rather than a surprise?",
        "If your system has no resource pool, which of time, attention, exposure, obligation or a closed alternative carries the price instead?",
        "Test the effect twice: once where the caster pays, and once where somebody else does. If play feels identical, the bearer is not yet doing any work.",
      ],
    },
  ],
  codexConnection: {
    heading: "Tracking the costs of magic in Codex Cryptica",
    paragraphs: [
      "Record each capability's cost, timing, bearer and recovery terms on linked entities in a local Codex Cryptica vault. Connect debts, registers and patrons to the factions, settlements and characters affected, so a cost's path through the setting stays visible.",
      "Use Labels and entity connections to follow who owes what, who can call in a bargain, and what must happen before a cost is repaid or recovered.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedTools: [
    {
      title: "Artifact generator",
      description:
        "Create magical objects with powers, limits and costs that can shape a setting.",
      href: "/generators/artifact-generator",
    },
    {
      title: "Faction generator",
      description:
        "Build the guilds, patrons and institutions that set or collect the costs of magic.",
      href: "/generators/faction",
    },
    {
      title: "Settlement generator",
      description:
        "Develop the settlements where magical costs shape work, trade and daily life.",
      href: "/generators/settlement",
    },
  ],
  relatedForPages: [
    {
      title: "Fantasy worldbuilding",
      description:
        "Connect magic costs to the people, places and institutions that shape a fantasy setting.",
      href: "/for/fantasy-worldbuilding",
    },
    {
      title: "Economy and trade worldbuilding",
      description:
        "Trace how magical costs affect trade, scarcity and who pays across an economy.",
      href: "/for/economy-trade",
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
  relatedAnswers: [
    "how-do-you-design-limitations-for-a-magic-system",
    "how-do-you-find-loopholes-in-a-magic-system",
    "how-do-you-create-a-magic-system",
    "how-do-you-balance-a-magic-system",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-create-social-classes-and-inequality",
    "how-does-magic-affect-politics-and-government",
    "how-should-magic-have-been-discovered-in-my-world",
    "how-do-you-create-an-original-magic-system",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "What are interesting costs of using magic? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/what-are-interesting-costs-of-using-magic.jpg",
    imageAlt:
      "A twilight harbour where a warden holds a small light over flooded water while a clerk records the crossing and travellers wait on the jetty",
  },
};
