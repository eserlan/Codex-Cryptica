import metadata from "./metadata/how-do-you-create-memorable-criminal-factions-and-rival-gangs";
import type { AnswerConfigInput } from "../schema";

export const howDoYouCreateMemorableCriminalFactionsAndRivalGangs: AnswerConfigInput =
  {
    slug: "how-do-you-create-memorable-criminal-factions-and-rival-gangs",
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
        heading: "Players remember behaviour, not heraldry",
        paragraphs: [
          "A gang name, a colour and a patch of territory give players something to recognise. They do not give you anything to run. When the party smuggles a crate through a checkpoint, burns a warehouse or misses a payment, each faction in the city should react differently, and that difference has to be decided before the session starts.",
          "For criminal groups the difference usually comes from money. A crew that earns from protection, a syndicate that earns from debt and a family that earns from smuggling can occupy the same street and still want different things from the party, fear different losses and offer different deals. Start there, then add the limits and people that stop the group behaving like every other gang with a new name.",
        ],
      },
      {
        kind: "list",
        heading: "Five decisions that make a criminal faction distinct",
        intro:
          "Write one plain sentence for each decision. If two factions share the same sentence, change one of them until they would handle the same problem in different ways.",
        items: [
          {
            term: "How does it earn?",
            text: "Name the income and who pays it. Protection money from market stalls, interest on loans nobody else would make, a cut from dock workers who unload at night, or fees for moving goods past an inspection. Income decides what the faction protects, what it notices and what a threat to it looks like at the table.",
          },
          {
            term: "What will it not do?",
            text: "Pick a profitable act the group refuses: no harming children of debtors, no selling to the harbour watch, no work during a religious festival, no breaking a truce once it is sworn in public. A limit gives players a way in, gives rivals a way to tempt the group, and gives you a reason it sometimes loses money on purpose.",
          },
          {
            term: "Who leads it, and what else do they want?",
            text: "The leader needs a want that is not just more territory: a son kept out of the trade, a debt to a patron who must never be named, a retirement that requires one last clean year, revenge for an old arrest. That want explains decisions profit alone would not, and it gives the party a second way to negotiate.",
          },
          {
            term: "Where is the crack inside it?",
            text: "Most gangs worth returning to contain a disagreement the party can find: an heir who wants expansion against an older lieutenant who wants quiet, earners who resent the share taken by the leadership, new recruits who do not share the founding rule. The crack is where informants, defectors and job offers come from.",
          },
          {
            term: "Which relationship forces it to choose?",
            text: "Tie the faction to one rival, patron, authority or dependent group so that helping one side costs it something with the other. A smuggler who owes the harbour watch a favour cannot simply refuse when the watch asks for a name. Forced choices produce scenes; loose hostility produces background noise.",
          },
        ],
      },
      {
        kind: "table",
        heading: "Three gangs for the same port, contrasted",
        headers: ["Faction", "Earns from", "Will not", "Internal crack"],
        rows: [
          [
            "The Copper Widows",
            "Market-quarter card tables and the markers losers sign",
            "Collect a marker by harming a debtor's family",
            "Founder wants quiet repayment; her nephew wants public punishment to build fear",
          ],
          [
            "The Ropewalk Crew",
            "Moving uninspected crates through the harbour at night",
            "Carry weapons or people, whatever the fee",
            "Boat crews want higher fees; Tomas, the shore broker, wants volume and accepts worse risks",
          ],
          [
            "The Chapel Boys",
            "Protection for stalls, carts and small workshops",
            "Take money from a business that pays another protector",
            "Older members honour old boundaries; younger members see empty streets as wasted income",
          ],
        ],
      },
      {
        kind: "example",
        heading: "The same three gangs as playable material",
        paragraphs: [
          "Each gang below is built from the five decisions above. The hook at the end of each entry is what the party can actually do, because a faction that offers no job, warning, debt or temptation will stay as background however detailed its history is.",
        ],
        items: [
          {
            term: "The Copper Widows: leader and hook",
            text: "Led by Mara Voss, a former croupier who remembers every marker she holds and wants her daughter kept clear of the trade. She will forgive part of a debt if the party finds who has been forging her seal on larger markers, because the forgeries threaten the rule that made her trusted: she always knows exactly what is owed. Players can gamble with her, work for her, steal her markers, or learn that her nephew has started collecting early and violently without her knowledge.",
          },
          {
            term: "The Ropewalk Crew: leader and hook",
            text: "Run from shore by Tomas Iley, who has not set foot on a boat since an inspection cost him two fingers and now wants enough saved to buy a legitimate warehouse. His crews will move sealed crates and ask no questions, but they put anything that smells of weapons or captives over the side and report who tried to ship it. The party can hire a crossing, discover why a regular crate never arrived, or be offered double pay for exactly the cargo the crew refuses, with the refusal itself as the warning.",
          },
          {
            term: "The Chapel Boys: leader and hook",
            text: "Led by an ex-choir singer called Bell, who took the name from the chapel whose roof their first protection money repaired and who still pays for its upkeep. Stallholders pay willingly because the Boys arrive fast and never invent charges, but younger members have started eyeing streets protected by a weaker group. The party can be hired to settle that boundary without bloodshed, find a stallholder paying both sides out of fear, or watch Bell choose between punishing his own members and losing face in front of every stall that pays him.",
          },
        ],
      },
      {
        kind: "prose",
        heading: "Build rivalries around a shared pressure, not a feud label",
        paragraphs: [
          "Writing that two gangs hate each other tells you nothing about the next session. A rivalry becomes playable when both groups need the same limited thing and cannot both have it: the only night route through the harbour, the favour of one corrupt inspector, the market quarter during festival week, or the loyalty of a fence who can move anything. Name the shared pressure, what each side will try first, and what each side will do if that fails.",
          "Add one relationship that complicates the contest. The Widows hold Tomas Iley's gambling markers. The Chapel Boys buy quiet information from a Ropewalk boatman. The harbour watch tolerates the Boys because they keep the market calm, which makes the watch slow to act when the Boys overreach. Now a favour for one gang changes the position of the other two, and the party can feel that change in prices, patrols, closed doors and warnings delivered by people who used to talk freely.",
          "Keep the number small. Three factions with named leaders, one crack each and two or three links between them will generate more usable scenes than eight gangs sketched to the same depth. Add a fourth only when the existing groups cannot produce a pressure the campaign needs, and design it against the ones already in play so its income, limit and crack differ from theirs.",
        ],
      },
      {
        kind: "checklist",
        heading: "Test each gang before it reaches the table",
        items: [
          "You can state how it earns, what it refuses to do and who leads it, in one sentence each, without checking your notes.",
          "Given the same incident, such as a burned warehouse or a missed payment, it reacts differently from every other gang in the setting.",
          "The leader wants something besides profit or territory, and that want could change an offer made to the party.",
          "There is a named disagreement inside the group that could produce an informant, a defector or a job.",
          "It is tied to at least one rival, patron or authority by a debt, dependency or shared pressure, so helping one side costs something with the other.",
          "The party has at least two ways to interact with it beyond fighting it, such as borrowing, hiring, trading information, exploiting its limit or widening its crack.",
          "You can name one visible sign that its position has changed, such as a price rising, a patrol moving, a stall closing or a former contact refusing to meet.",
        ],
      },
    ],
    systemsThatSupportThis: [
      {
        system: "Blades in the Dark",
        rationale:
          "Its faction rules track each group's tier, turf and progress clocks, and the crew's status with each faction, so a rivalry changes in visible steps between scores.",
        href: "https://bladesinthedark.com/",
      },
    ],
    codexConnection: {
      heading: "Where this lives in Codex Cryptica",
      paragraphs: [
        "Store each gang as its own entry with its leader, earners, territory and rivals linked rather than buried in prose. The links make the shared pressures visible: two gangs tied to the same inspector, fence or harbour route is a conflict you can run, and updating one relationship shows you which other groups feel the change.",
        "The free faction generator can draft a starting goal, obstacle and method when you face a blank page. The income, limit, leader's personal want and internal crack still need your choices, because those are the parts players will test.",
      ],
      linkText: "Try the faction generator",
      href: "/generators/faction",
    },
    relatedTools: [
      {
        title: "Faction generator",
        description:
          "Free, no login. Draft a faction with an agenda, leadership, resources and rivals, then add the income, limit and crack from this answer.",
        href: "/generators/faction",
      },
      {
        title: "Faction roster generator",
        description:
          "Generate named members for a faction that already exists, each with a motive and a stance toward the group, to populate its internal crack.",
        href: "/generators/faction-roster",
      },
      {
        title: "Heist generator",
        description:
          "Draft a score with a target, security and getaway when a gang rivalry needs a job the party can take tonight.",
        href: "/generators/heist",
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
        title: "Running and designing RPG heists",
        description:
          "The heist hub for running scores, designing targets and using worked examples when criminal factions set the job.",
        href: "/topics/heists",
      },
    ],
    relatedForPages: [
      {
        title: "Codex Cryptica for sandbox campaigns",
        description:
          "How linked factions, places and consequences stay organised when several gangs keep acting between sessions.",
        href: "/for/sandbox-campaigns",
      },
    ],
    relatedAnswers: [
      "how-do-you-create-a-criminal-underworld-for-a-tabletop-rpg",
      "how-do-you-create-a-fantasy-faction",
      "how-do-you-run-factions-in-a-sandbox-campaign",
      "how-do-you-handle-wanted-levels-and-heat-in-a-tabletop-rpg",
      "how-do-you-track-faction-turns-between-rpg-sessions",
      "how-do-you-run-a-heist-in-a-tabletop-rpg",
      "how-do-you-run-an-open-world-urban-sandbox-campaign",
      "how-do-you-run-an-rpg-campaign-in-one-city",
      "how-do-you-run-a-solo-crime-sandbox-rpg",
      "how-do-i-portray-a-believable-modern-city-in-an-urban-rpg",
    ],
    discovery: metadata.discovery,
    seo: {
      title:
        "Creating memorable criminal factions and rival gangs | Codex Cryptica",
      description: metadata.summary.seo.description,
      image:
        "https://assets.codexcryptica.com/og/how-do-you-create-memorable-criminal-factions-and-rival-gangs.jpg",
      imageAlt:
        "Rival gang leaders negotiate across a lamplit harbour warehouse table while dock workers load unmarked crates in the mist behind them",
    },
  };
