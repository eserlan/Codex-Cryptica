import metadata from "./metadata/how-do-you-create-an-original-magic-system";
import type { AnswerConfigInput } from "../schema";

export const howDoYouCreateAnOriginalMagicSystem: AnswerConfigInput = {
  slug: "how-do-you-create-an-original-magic-system",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Original means recognisable in use, not unprecedented",
      paragraphs: [
        "Most familiar abilities have been described before: healing, fire, flight, speaking with the dead. Chasing an effect nobody has ever imagined usually produces a longer spell list, not a more distinctive system. Readers and players recognise a system by how it behaves in a scene: who can use it, what the caster has to do in front of witnesses, what it refuses to do, and what trouble follows afterwards.",
        "That is also where this page differs from the [general guide to creating a magic system](/answers/how-do-you-create-a-magic-system), which is structural: match hard, soft or hybrid rules to your purpose, then set an origin, boundaries, costs or conditions, and effects on society. The originality question comes next. Given two systems that both have a source and a cost, what makes one of them feel like itself and the other like any other wizardry with different names?",
      ],
    },
    {
      kind: "list",
      heading: "Five parts that combine into an identity",
      intro:
        "Write one sentence for each part. The combination matters more than any single answer, so change the parts together rather than polishing one in isolation:",
      items: [
        {
          term: "Theme",
          text: "What the magic is about in human terms, stated plainly: debt, grief, hunger, hospitality, record-keeping, tides. The theme is a test for later choices. If a proposed rule has nothing to do with it, the rule belongs to a different system.",
        },
        {
          term: "Source",
          text: "Where the power was before the caster used it, and whether using it depletes, moves or angers that source. A source that can be used up or taken from somewhere else creates decisions that an endless ambient supply does not.",
        },
        {
          term: "Action",
          text: "What the caster observably does: rings a bell, eats a page, stitches a wound shut, names a debt aloud. The action is what other characters can watch, interrupt, forbid or learn to recognise, so it does more work at the table than an internal act of will.",
        },
        {
          term: "Constraint",
          text: "What the magic cannot do, or can do only under a condition that sometimes fails. One clear constraint is enough to start; it can be a countable rule at a tactical table or a taboo or condition in softer magic. It should rule out the obvious easy solution often enough that characters need another plan.",
        },
        {
          term: "Consequence",
          text: "What changes for people who did not cast anything: a price rises, a river falls, a witness remembers, a licence is required, a family loses its rain. If nobody else is affected, the system has flavour but no pressure on play or on the story.",
        },
      ],
    },
    {
      kind: "table",
      heading: "Three starting points, only one changes how play feels",
      headers: ["Starting point", "What changes", "What stays the same"],
      rows: [
        [
          "A list of effects",
          "Names and descriptions of spells",
          "Who acts, what it costs and what follows are still generic",
        ],
        [
          "Elemental specialisation",
          "Fire becomes sand, mist, bone or starlight",
          "The caster still points, pays the same cost and solves the same problems",
        ],
        [
          "A new combination",
          "Theme, source, action, constraint and consequence change together",
          "The underlying ability can stay familiar and still behave differently in a scene",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "Transform a familiar premise in small iterations",
      paragraphs: [
        "Start with the most ordinary version of the ability you want, written in one line: a wizard makes fire, a priest heals wounds, a witch moves weather. Keep that line visible so you can see what each iteration actually changed.",
        "Change two parts at a time, then test the result before changing anything else. A useful test is a short scene with a witness in it: can a non-caster see what is happening, react to it, and be affected by the outcome? If the only difference is vocabulary, revert one change and move a different part. Changing the action and the constraint tends to alter a scene more than renaming the source, because witnesses can respond to an action and a constraint can block a plan in the moment.",
        "Stop iterating when you can answer three questions without inventing new rules on the spot: what does a beginner try first, what do they do when the constraint blocks them, and who complains about the consequence? Those answers are the material of encounters, rumours, laws and prices. Write them down with the five sentences; they are part of the system, not decoration around it.",
      ],
    },
    {
      kind: "example",
      heading: "Worked example: turning weather magic into borrowed weather",
      paragraphs: [
        "The starting premise is deliberately ordinary: a coastal mage can summon rain. Each iteration keeps rain as the ability and changes the combination around it, using debt as the theme.",
      ],
      items: [
        {
          term: "Familiar start",
          text: "A mage waves a staff, spends magical energy and rain falls on the harbour. It quenches fires and fills cisterns. Nobody on the quay needs to do anything, and the only question is whether the mage has energy left.",
        },
        {
          term: "First change: source and action",
          text: "Rain cannot be created, only moved. The caster rings the harbour bell and names a place whose weather is being taken. Townspeople can now hear magic being worked from streets away, gather to object, or ring the bell themselves in an emergency and face the charge afterwards.",
        },
        {
          term: "Second change: constraint and consequence",
          text: "The bell can only draw rain already gathered over an inland parish bound by charter stone to the harbour, never from open sea or a cloudless sky, and the named parish loses the rain it would have had. A valley promised a wet week stays dry, its farmers can identify the date and the bell that took it, and the harbour keeps a written register of takings so claims can be argued in the autumn court.",
        },
        {
          term: "At the table",
          text: "A warehouse catches fire at night. If every bound parish is dry, the constraint blocks the bell outright and the quay must fight the blaze by hand. Tonight one inland valley of newly sown fields holds rain: the party can ask the bell-keeper to take it, try buckets and ropes while the fire spreads, or let the warehouse burn and protect the houses beside it. The players know what the bell does, when it cannot help, what it will cost someone else, and who will arrive next week with a claim. The Game Master does not need a new spell; the choice is already difficult.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Test whether the system has its own identity",
      intro: "Apply these to a draft before adding more spells or schools:",
      items: [
        "State the theme, source, action, constraint and consequence in one sentence each, without naming a spell.",
        "Describe one scene in which a non-caster watches the action, understands part of what is happening and reacts.",
        "Name the obvious problem the constraint prevents magic from solving, and what characters do instead.",
        "Name one person or group harmed, paid, licensed or put out of work by the consequence, and what they do about it.",
        "Remove the element or visual theme and check whether the system still behaves differently from generic wizardry; if it does not, change the action or constraint and test again.",
      ],
    },
  ],
  codexConnection: {
    heading: "Keep the five sentences with the people they affect",
    paragraphs: [
      "A system stays recognisable only if its action, constraint and consequence are applied the same way each time they come up. In Codex Cryptica you can record a magical tradition's five sentences as one entity in a local vault and link it to the offices, places and claimant groups its action and consequence touch, such as the bell-keepers, the bound parishes and the autumn court, so the next claim or emergency starts from the rules you already set.",
    ],
    linkText: "See how Codex Cryptica works as a worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedTopics: [
    {
      title: "Magic Systems topic hub",
      description:
        "Creation, mechanics checks and societal consequences for fantasy magic, gathered in three pathways.",
      href: "/topics/magic-systems",
    },
  ],
  relatedTools: [
    {
      title: "Idea Developer",
      description:
        "Uses AI mode to test, challenge or develop a rough magical premise while keeping its recognisable core.",
      href: "/tools/idea-developer",
    },
    {
      title: "Faction generator",
      description:
        "Groups who profit from, license or object to a system's consequence, such as claimants or a rival guild.",
      href: "/generators/faction",
    },
    {
      title: "Magic item generator",
      description:
        "Objects that carry a tradition's action or constraint, useful for testing how the system behaves in a character's hands.",
      href: "/generators/magic-item",
    },
  ],
  relatedForPages: [
    {
      title: "Fantasy Worldbuilding",
      description:
        "Keep magical traditions, places, factions and their consequences connected in one local vault.",
      href: "/for/fantasy-worldbuilding",
    },
  ],
  relatedAnswers: [
    "how-do-you-create-a-magic-system",
    "how-do-you-design-limitations-for-a-magic-system",
    "what-are-interesting-costs-of-using-magic",
    "how-do-you-find-loopholes-in-a-magic-system",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-should-magic-have-been-discovered-in-my-world",
    "how-does-magic-affect-politics-and-government",
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How Do You Create an Original Magic System? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-create-an-original-magic-system.jpg",
    imageAlt:
      "Harbour bell-keepers ringing a large bronze bell on a wet stone quay while townspeople carry buckets towards a burning warehouse under storm clouds",
  },
};
