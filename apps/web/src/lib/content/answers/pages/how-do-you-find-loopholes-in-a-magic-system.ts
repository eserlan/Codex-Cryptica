import metadata from "./metadata/how-do-you-find-loopholes-in-a-magic-system";
import type { AnswerConfigInput } from "../schema";

export const howDoYouFindLoopholesInAMagicSystem: AnswerConfigInput = {
  slug: "how-do-you-find-loopholes-in-a-magic-system",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "A loophole is an unstated permission",
      paragraphs: [
        "A draft rule usually states what magic can do and leaves unstated what it cannot do, how often it can be done, and who else could do it. A loophole lives in that gap. If a charm can loosen one lock, a reader who wants out of a cell asks whether it can loosen every lock in a prison, and the rule, as written, has no answer.",
        "Read your own rule as that second reader. Assume a capable person inside the setting who has time, money and a reason to push the effect hard: a guild master who profits from it, a besieged steward who needs it, or a player character who will try it in the next session. You are not looking for silly readings of the wording. You are looking for uses that obey every stated condition and still produce a result you did not intend.",
        "Finding such a use does not automatically mean the rule must change. Settings need room for cleverness, and a use you did not foresee can become the best scene in a campaign. The work below separates a use worth keeping from one that quietly removes the problems your story or game depends on.",
      ],
    },
    {
      kind: "list",
      heading: "Six ways to stress-test a draft rule",
      intro:
        "Write the rule in one sentence first, with its cost or prerequisite, target, range and duration stated. For this literal-contract test, choose a repeatable rule a character can invoke: hard magic or the codified craft layer of a hybrid system, not soft omens kept outside mortal command. Then work through these six pressures and note every use that the sentence permits:",
      items: [
        {
          term: "Stacking",
          text: "Apply the same effect to the same target more than once, or have several casters apply it together. Ask whether the results add, multiply or refresh a duration. A ward that sheds one handful of rain is household magic; thirty casters shedding rain from the same roof all winter is a building material.",
        },
        {
          term: "Repetition",
          text: "Use the effect at its stated cost again and again for a day, a season and a year. Short effects become permanent arrangements when they can be renewed without fail. Note who would pay for that renewal and what job it replaces.",
        },
        {
          term: "Scale",
          text: "Raise the number of targets, the size of the target and the distance involved until the rule stops answering clearly. A charm that dries one pair of boots is a comfort. The same charm worded to dry anything the caster can see is a way to ruin a millpond, a siege store or a harvest.",
        },
        {
          term: "Resource substitution",
          text: "Replace each named input with the cheapest or most plentiful thing that still matches the wording. If the rule needs a fire, ask whether a kiln, a bonfire or a burning building qualifies. If it needs a personal possession, ask whose possession counts and how ownership is proved.",
        },
        {
          term: "Delegation",
          text: "Hand the effect to apprentices, hired casters, bound creatures, stored charges or objects, if the wording allows any of those. A personal gift becomes an industry when other people can be trained, paid or compelled to supply it on schedule.",
        },
        {
          term: "Unintended consequences",
          text: "Follow a permitted use one step past its purpose. Preserved food changes prices and siege planning. Reliable truth-telling changes courts and courtship. Ask who loses work, who gains leverage, and what a watch, guild or temple would do about it within a year. For the wider ripple from a working capability, see [How does magic change society in a fantasy world?](/answers/how-does-magic-change-society-in-a-fantasy-world).",
        },
      ],
    },
    {
      kind: "table",
      heading: "Clever use or plot-breaking exploit?",
      headers: ["Test", "Keep it as clever use", "Repair it as an exploit"],
      rows: [
        [
          "Cost",
          "The use still pays the full stated cost in time, fatigue, material or risk",
          "Substitution, delegation or stacking has made the cost trivial beside the result",
        ],
        [
          "Repeatability",
          "It solves this occasion, under these conditions, and needs the same effort next time",
          "It can be renewed on schedule and becomes the standing answer to a recurring problem",
        ],
        [
          "Premise",
          "It does what the system promised, in a sharper way than you expected",
          "It contradicts the promise, such as intimate household magic supplying industrial heat",
        ],
        [
          "Other solutions",
          "Mundane work, other characters and other spells still have reasons to exist",
          "It is cheaper and safer than every ordinary alternative, so nobody would choose them",
        ],
        [
          "Story and play",
          "It creates a choice, a debt, a witness or a consequence the table can act on",
          "It removes the choice the scene, mystery, journey or siege was built around",
        ],
      ],
    },
    {
      kind: "prose",
      heading: "How to judge a borderline use",
      paragraphs: [
        "A single surprising use rarely breaks anything. The warning sign is a combination: low cost, easy repetition and a result that replaces the ordinary answer to a recurring problem. Warming one kettle by an unusual route is colour. Warming every kettle in a street, every day, for the price of one hearth fire is an energy economy that your fuel merchants, chimneys and winter customs must now reflect.",
        "At the table, apply the same test to a player's proposal before you rule on it. If the use pays the stated cost and stays inside the premise, allow it and note the consequence for later. If it meets the three warning signs, say what part of the rule you are clarifying, apply the clarification from that point onward, and keep the result the player already earned unless the group agrees otherwise. Clarifying a limit is fairer than declaring after the fact that the effect never worked.",
        "For fiction, the reader is the one running the test. A protagonist who finds a permitted use feels ingenious. A protagonist who never finds one the reader spotted three chapters earlier feels careless, and a supporting cast that ignores an obvious standing use makes the setting feel unconsidered.",
      ],
    },
    {
      kind: "example",
      heading: "Worked example: stress-testing hearth-heat, then repairing it",
      paragraphs: [
        "The intended premise is small and specific: hearth-heat is domestic magic for warmth, cooking and comfort, tended by household casters. The draft rule reads: a hearth-witch can move heat from a fire she can see to an object she touches, for as long as she concentrates. Run the six pressures against that one sentence.",
      ],
      items: [
        {
          term: "Stack and scale",
          text: "Three hearth-witches stand beside one hearth, grip the cold haft of a long iron bar together, and pour heat into the bar at once while reliefs wait in shifts so concentration never lapses. Before long the working end reaches forging heat. Nothing in the draft caps how hot the target can become or how many casters may feed one object simultaneously, so a household charm now does a smith's work without charcoal or coal.",
        },
        {
          term: "Substitute and delegate",
          text: "The rule says a fire she can see, not a hearth she fuels, and says nothing about draining that fire as heat moves. An innkeeper can pay apprentices in rotation to keep bath vats hot all evening by watching one tallow lamp or a potter's kiln flue across the lane. The cost has shifted from tended household firewood to a cheap wage roster, cutting out the cordwood the inn once bought.",
        },
        {
          term: "The verdict",
          text: "This is an exploit, not cleverness. It is cheap beside a forge's fuel costs, repeatable on schedule, and it contradicts the premise of intimate household warmth. Left alone, it also rewrites smithing, fuel trade and siege stores, none of which the setting was built to support.",
        },
        {
          term: "The repair",
          text: "Revise the rule rather than banning heat-moving: while keeping one hand on the hearthstone, a hearth-witch can draw warmth from a hearth fire she tends into one object in the same room, dimming the embers as it warms and never heating it past boiling water. Each fire and object can hold only one transfer at a time, and the borrowed warmth fades within minutes outside the room.",
        },
        {
          term: "What the repair preserves",
          text: "A kettle still boils, bathwater warms without hauling cauldrons, wet boots dry and a sickroom stays comfortable, which is everything the premise promised. Because borrowed warmth draws down a tended hearth's embers and stops at boiling water, the inn still burns wood for the heat it uses, and iron never reaches forging heat even in an indoor workshop, so charcoal, coal and the smith keep their place. Test the revised rule again: delegation survives as paid domestic help, which fits the premise and puts hired hearth-tenders in manor houses, while stacking and cheap fire-substitution no longer reach industrial results.",
        },
      ],
    },
    {
      kind: "prose",
      heading: "Repair the wording, not the wonder",
      paragraphs: [
        "Change the smallest part of the rule that closes the unwanted use. The usual repairs are a cap on how hot, large or distant a target can be; one active transfer per source; a requirement that the caster tends, owns or remains beside the source; an effect that fades when the target leaves a stated place; or a cost that rises with repetition. For a choice between a cap, a prerequisite and a prohibition, see [How do you design limitations for a magic system?](/answers/how-do-you-design-limitations-for-a-magic-system). Each repair should leave the intended, everyday use untouched, so check that use by name after every change.",
        "Avoid repairs that depend on intention, such as ruling that the effect works only when used kindly, and avoid stacking exception upon exception until nobody can remember the rule at the table. A limit a player can state in one breath will be honoured. A paragraph of conditions will be argued with, forgotten or tested harder than the original wording.",
        "If an exploit is expensive, unreliable or bound to rare conditions, consider keeping it and writing its consequence into the setting instead. A difficult route to forge-heat might be exactly why one valley has a famous smithing guild and guarded hearthstones. The audit decides what must close; it does not require every surprise to close.",
      ],
    },
    {
      kind: "checklist",
      heading: "Loophole audit for a draft magic rule",
      intro:
        "Run this before the rule reaches a session or a manuscript chapter:",
      items: [
        "Write the rule in one sentence with its cost or prerequisite, target, range and duration stated, and underline any term a motivated reader could widen, such as fire, possession or touch.",
        "Test stacking, repetition, scale, resource substitution, delegation and unintended consequences in turn, and write down each permitted use you did not intend.",
        "For each unintended use, record whether it pays the full cost, can be renewed on schedule, and replaces the ordinary answer to a recurring problem. Keep uses that stay inside the premise and create choices or consequences; mark for repair only those that are cheap, repeatable and premise-breaking together.",
        "Repair by tightening one limit at a time, then confirm the intended everyday use still works exactly as named.",
        "Read the revised rule as the motivated reader once more, including with apprentices, hired help and the cheapest qualifying input.",
        "Note one visible consequence of the surviving clever uses, such as a guild rule, a guarded source or a changed price, so the setting shows that someone noticed.",
      ],
    },
  ],
  codexConnection: {
    heading: "Keep the draft rule and its repairs together in Codex Cryptica",
    paragraphs: [
      "Record each magical rule with its cost, range and hard limits, then link the stress-test notes and the revised wording to the guilds, households and places that would use or guard it. When a rule changes, the linked settlements and factions show which prices, laws and customs need a second look.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedAnswers: [
    "how-do-you-design-limitations-for-a-magic-system",
    "what-are-interesting-costs-of-using-magic",
    "how-do-you-create-a-magic-system",
    "how-do-you-balance-a-magic-system",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-affect-politics-and-government",
    "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
    "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
    "how-do-you-create-an-original-magic-system",
    "how-do-you-make-a-magic-system-internally-consistent",
  ],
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
      title: "Idea Developer",
      href: "/tools/idea-developer",
      description:
        "Use Challenge and Assess modes to stress-test a magic rule and its consequences.",
    },
    {
      title: "Magic Item Generator",
      href: "/generators/magic-item",
      description:
        "Explore the effects and limits of a magical object in a concrete example.",
    },
    {
      title: "Faction generator",
      href: "/generators/faction",
      description:
        "Develop the guilds and institutions that respond to a rule's surviving uses.",
    },
  ],
  relatedForPages: [
    {
      title: "Fantasy Worldbuilding",
      href: "/for/fantasy-worldbuilding",
      description:
        "Connect magic rules with the societies, places and institutions they shape.",
    },
  ],
  discovery: metadata.discovery,
  seo: {
    title: "How do you find loopholes in a magic system? | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-find-loopholes-in-a-magic-system.jpg",
    imageAlt:
      "Three hearth-witches test a heated iron bar beside a stone hearth while a clerk records the result at a wooden table",
  },
};
