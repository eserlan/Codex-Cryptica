import metadata from "./metadata/how-do-you-create-a-magic-system";
import type { AnswerConfigInput } from "../schema";

export const howDoYouCreateAMagicSystem: AnswerConfigInput = {
  slug: "how-do-you-create-a-magic-system",
  category: metadata.summary.category,
  labels: metadata.summary.labels,
  publishedAt: metadata.summary.publishedAt,
  question: metadata.summary.question,
  kind: metadata.summary.kind,
  shortAnswer: metadata.summary.shortAnswer,
  sections: [
    {
      kind: "prose",
      heading: "Limitations create tension, not power levels",
      paragraphs: [
        "A common trap when designing magic is compiling extensive lists of flashy elemental effects and destructive spells. In many games and stories, magic becomes dramatic and engaging because of what it cannot accomplish and what it costs the practitioner, rather than what it effortlessly solves.",
        "When magic has no defined friction or expense, it can trivialise mystery, logistics, and mortal struggle. If a spellcaster can conjure clean water, cure plagues, and collapse castle battlements at no meaningful cost, your setting's agriculture, medicine, and architecture should look radically unrecognisable. Firm boundaries preserve tension and keep player decisions consequential.",
        "How firm those boundaries should be is a design choice, not a rule. A hard system states its rules openly so players can plan around them. A soft system keeps its workings mysterious to preserve wonder, and relies on tone and consequence rather than published limits. Many tables use a hybrid. The framework below suits the hard and hybrid end best, so treat each pillar as a question to answer for your goals, not a requirement.",
      ],
    },
    {
      kind: "list",
      heading: "The four structural pillars of a magic system",
      intro:
        "Build your system around these four foundational questions before writing individual spells or abilities:",
      items: [
        {
          term: "The Source and Conduit",
          text: "Where does magical energy reside, and how does a mortal channel it? Is it an ambient environmental field, divine favour, extracted mineral fuel, or ancestral bloodline resonance?",
        },
        {
          term: "The Cost",
          text: "What does working magic consume or risk, if anything? Costs can be material reagents, physical stamina, cognitive degradation, social stigma, or irreversible corruptive entropy.",
        },
        {
          term: "The Limitations",
          text: "What can magic not do, and how firmly is that stated? Absolute rules suit hard systems: for example being unable to reverse true death, create matter from nothing, or read unvocalised thoughts, give the setting a distinct identity. A soft system can leave limits implied and let the story decide.",
        },
        {
          term: "The Societal Ripples",
          text: "How have ordinary people, laws, and commerce adapted? If fire magic exists, are wooden buildings illegal in city centres? Are truth-seeking mages required in courtrooms, or are their testimonies barred as corruptible hearsay?",
        },
      ],
    },
    {
      kind: "list",
      heading: "Categories of magical friction and costs",
      intro:
        "Select and combine different forms of friction to make spellcasting feel tactile and dangerous:",
      items: [
        {
          term: "Physiological costs",
          text: "Nosebleeds, temporary blindness, thermal exhaustion, or bone brittleness. Sorcerers carry visible physical marks and rely heavily on apothecary support.",
        },
        {
          term: "Material consumption",
          text: "Consumes refined metals, rare alchemical ash, or relics of ancient beasts. Magic is dominated by wealthy guilds, cartels, and imperial mining monopolies.",
        },
        {
          term: "Cognitive degradation",
          text: "The caster must sacrifice cherished personal memories or emotional empathy. Veteran practitioners become emotionally detached, erratic, or amnesiac hermits.",
        },
        {
          term: "Environmental entropy",
          text: "Casting blights local soil, silences birdsong, or draws hungry planar parasites. Mages are quarantined outside municipal walls and treated with suspicion.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked scenario: Designing the Ash-Weaving System",
      paragraphs: [
        "Observe how grounding magic in tangible costs reshapes an urban fantasy setting.",
      ],
      items: [
        {
          term: "The generic spell-list approach",
          text: "The creator wrote a standard wizard list: firebolts, telekinesis, and light spells cast by memorising words from leather-bound tomes, with resting slots as the only restriction. The city looked like standard medieval London, with no obvious signs that people could hurl lightning.",
        },
        {
          term: "The cost-and-consequence design",
          text: "The creator establishes that magic requires inhaling the cremated remains of sanctified martyrs, granting fleeting telekinetic control over burning embers and smoke. The cost is severe lung degradation and gradual loss of taste and smell. The societal ripples are profound: the cathedral operates a state-controlled mausoleum, crematoriums are fortified like banks, and elite city watchmen carry ceramic masks, salt-water sprayers, and fire blankets specifically designed to snuff out caster catalysts.",
        },
        {
          term: "Why it works",
          text: "Tying magic to a tangible, scarce resource created natural geopolitical conflict and distinctive city architecture. The physical cost gave characters identifiable traits and made spellcasting a deliberate, weighty tactical choice rather than an unthinking routine.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked scenario: a soft or hybrid alternative",
      paragraphs: [
        "Not every table wants Ash-Weaving's published costs. Here is the same city with looser rules.",
      ],
      items: [
        {
          term: "The soft core",
          text: "Magic is called the Hush. Nobody agrees where it comes from, and the rules are never written down. Players describe what they attempt, and the GM answers with consequences rather than numbers: a working might succeed, succeed with an unsettling omen, or draw attention.",
        },
        {
          term: "The hard edge",
          text: "Keep one or two firm rules so players can still make informed choices. For example, the Hush can never restore the dead, and every working leaves a trace that sensitive people can smell as cold ash.",
        },
        {
          term: "Why it works",
          text: "The mystery keeps magic wondrous, while the few firm rules let players plan. If your group enjoys puzzle-solving with magic, move towards the hard end; if it enjoys atmosphere and improvisation, stay soft.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Magic system consistency checklist",
      intro:
        "Check your magical rules against these practical questions. Some apply mainly to hard or hybrid systems; skip those that do not fit your design.",
      items: [
        "Is the source of power distinct, memorable, and limited in availability?",
        "If your system is hard or hybrid, are there clear prohibitions on what magic cannot achieve?",
        "Does casting require physical time, audible words, or tactile focus that enemies can interrupt?",
        "Have you accounted for how common folk and non-magical guards protect themselves from hostile spells?",
        "Does the existence of magic alter how armies fight, how merchants trade, and how rulers maintain authority?",
        "Is the failure state of a spell interesting rather than a boring binary miss? It need not be dangerous in every system.",
      ],
    },
  ],
  codexConnection: {
    heading: "Structuring magic rules in Codex Cryptica",
    paragraphs: [
      "Codex Cryptica allows you to organise magical traditions, arcane colleges, and rare spell components into an interconnected knowledge web. Link magical side effects directly to character sheets and faction records.",
      "Use custom entity tags and bidirectional links to track which guilds control rare reagents and which noble houses outlaw specific schools of sorcery.",
    ],
    linkText: "Explore the worldbuilding tool",
    href: "/solutions/worldbuilding-tool",
  },
  relatedTools: [
    {
      title: "Magic item generator",
      description:
        "Generate wondrous items, cursed relics, and volatile magical catalysts with distinct flaws.",
      href: "/generators/magic-item",
    },
    {
      title: "Faction generator",
      description:
        "Create arcane orders, clandestine covens, and inquisitorial witch-hunting guilds.",
      href: "/generators/faction",
    },
    {
      title: "Settlement generator",
      description:
        "Produce magical academies, fortified enclaves, and ritual sites adapted to magical laws.",
      href: "/generators/settlement",
    },
  ],
  relatedAnswers: [
    "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
    "what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
    "how-do-you-start-worldbuilding-from-scratch",
    "how-do-you-handle-character-death-in-a-tabletop-rpg",
    "how-do-you-make-npcs-memorable-without-lots-of-prep",
    "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
    "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
    "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
    "how-does-magic-affect-politics-and-government",
    "how-should-magic-have-been-discovered-in-my-world",
    "how-does-magic-create-social-classes-and-inequality",
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-to-keep-character-death-meaningful-with-resurrection",
  ],
  discovery: metadata.discovery,
  seo: {
    title:
      "How to Create a Magic System for Worldbuilding & TTRPGs | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-create-a-magic-system.jpg",
    imageAlt:
      "Fantasy illustration of an arcane scholar consulting a parchment inscribed with glowing geometric seals and alchemical crucibles",
  },
};
