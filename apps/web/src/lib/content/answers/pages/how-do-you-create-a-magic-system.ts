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
      heading: "Match your rules to what magic is meant to do",
      paragraphs: [
        "A common trap when designing magic is compiling long lists of elemental effects and destructive spells before deciding what magic is for at your table or in your fiction. Without a clear dramatic role, individual spells become disconnected tricks.",
        "Decide first whether your setting calls for hard, soft, or hybrid magic, and judge every rule against that purpose. Players and protagonists can fairly solve central conflicts with magic only to the degree its rules or warning signs are established. In a tactical campaign or mystery, a caster who can conjure water, cure plagues, and collapse battlements freely, with no known limits, flattens logistics, danger, and hard choices until ordinary struggle loses weight.",
        "Soft magic does a different job. When magic exists to create wonder, hazard, omen, or moral pressure rather than a repeatable toolkit, keeping its exact limits unexplained can strengthen the story, provided its tone stays consistent and its dangers are signalled through telegraphed omens, folklore, and patron demands rather than arbitrary fiat. Hybrid designs mix both, giving characters dependable everyday practices while leaving ancient relics, spirits, or deeper forces mysterious.",
      ],
    },
    {
      kind: "table",
      heading: "Hard, soft, and hybrid designs at a glance",
      headers: [
        "Approach",
        "Best fit",
        "Rules and boundaries",
        "How restraint works",
      ],
      rows: [
        [
          "Hard magic",
          "Tactical TTRPG play, puzzle plots, and stories where characters use magic to solve obstacles by rule",
          "Explicit mechanics, known prerequisites, repeatable effects, and clear prohibitions",
          "Resource costs, casting time, counters, and difficult trade-offs",
        ],
        [
          "Soft magic",
          "Mythic fantasy, horror, and stories where magic drives wonder, omen, or atmosphere rather than problem-solving",
          "Loose or hidden rules, rare alignments, and effects beyond routine mortal control",
          "Unpredictability, moral stakes, patron demands, and social caution",
        ],
        [
          "Hybrid magic",
          "Campaigns and fiction needing reliable player or protagonist tools alongside wider mystery",
          "Clear rules for common craft paired with uncodified spirits, relics, or deeper forces",
          "Predictable boundaries for everyday use, with awe and risk kept at the edges",
        ],
      ],
    },
    {
      kind: "list",
      heading: "The four structural pillars of a magic system",
      intro:
        "Build your system around these four foundational questions before writing individual spells or rituals:",
      items: [
        {
          term: "Origin and access",
          text: "Where does magic come from, and who can reach it? It might be an ambient environmental field, divine or patron favour, extracted mineral fuel, ancestral lineage, or a property bound to sacred names, vows, and places.",
        },
        {
          term: "Capabilities and boundaries",
          text: "What can magic reach in your setting, and where does that reach stop? Define its scope, its prerequisites, how much one practitioner can do at once, and the impossibilities that shape your setting, such as reversing true death, creating matter from nothing, or reading unvocalised thoughts. Hard systems state these limits outright so players and readers can reason fairly about outcomes; soft and hybrid systems can keep some powers wholly outside mortal command. For a fuller framework, see [How do you design limitations for a magic system?](/answers/how-do-you-design-limitations-for-a-magic-system).",
        },
        {
          term: "Costs, commitments, and risks",
          text: "What does a working demand of the practitioner, or expose them to, each time it is used? Repeatable craft suits a price in reagents, stamina, memory, or time. Where a resource meter would turn mystery into accounting, bind use instead to sworn vows, patron obligations, or the social exposure of being seen to practise.",
        },
        {
          term: "Societal and narrative ripples",
          text: "How have ordinary people, laws, and customs adapted? If reliable fire magic is common, wooden buildings may be outlawed in city centres; if truth-seeking magic exists, courts may require it or bar it as unreliable hearsay. Even rare or mysterious magic shapes folk taboos, shrines, and local precautions. Define only the rules and social traces that touch immediate play or the scenes you are writing now, and sketch distant mysteries lightly until characters reach them.",
        },
      ],
    },
    {
      kind: "list",
      heading: "Categories of magical friction and costs",
      intro:
        "When your system uses an explicit price or hazard, choose one or two categories that reinforce your setting's themes rather than stacking all four:",
      items: [
        {
          term: "Physiological costs",
          text: "Nosebleeds, temporary blindness, thermal exhaustion, or bone brittleness. Sorcerers may carry visible physical marks and rely heavily on apothecary support.",
        },
        {
          term: "Material consumption",
          text: "Working magic consumes refined metals, rare alchemical ash, or relics of ancient beasts. Access can easily become dominated by wealthy guilds, cartels, and mining monopolies.",
        },
        {
          term: "Cognitive degradation",
          text: "The caster sacrifices cherished personal memories or emotional empathy. Veteran practitioners often become emotionally detached, erratic, or isolated.",
        },
        {
          term: "Environmental entropy",
          text: "Casting blights local soil, silences birdsong, or draws hungry planar parasites. In settings where this occurs, mages may be quarantined outside municipal walls and treated with suspicion.",
        },
      ],
    },
    {
      kind: "example",
      heading: "Worked scenario: Designing the Ash-Weaving System (hard magic)",
      paragraphs: [
        "Observe how grounding a hard, tactical magic system in tangible costs reshapes an urban fantasy setting.",
      ],
      items: [
        {
          term: "The generic spell-list approach",
          text: "The creator wrote a standard wizard list: firebolts, telekinesis, and light spells cast by memorising words from leather-bound tomes, with resting slots as the only restriction. The city looked like standard medieval London, with no obvious signs that people could hurl fire or move objects unseen.",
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
      heading:
        "Worked scenario: Harbour Cords and the Deep Mist (hybrid magic)",
      paragraphs: [
        "Contrast Ash-Weaving with a coastal setting designed for moral pressure and steady travel tension rather than tactical spellcraft.",
      ],
      items: [
        {
          term: "The dependable folk layer",
          text: "Sailors carry three-knot harbour cords tied by a shrine-keeper against a spoken vow, such as never withholding salvage or rounding the reef bell after dark. While the vow holds, the cord stays dry and unknots itself before a sudden squall, giving the crew reliable warning without stamina drain or a spell-failure roll. Breaking the vow leaves the cord stiff with salt, and no shrine will tie another until the offender makes public restitution in open court.",
        },
        {
          term: "The soft, unruled layer",
          text: "Beyond the outer skerries, the sea-mist answers grief, broken guest-right, and old debts with no spell list or predictable price. One night a drowned pilot's lantern guides a smuggling skiff cleanly into cove; the next, the mist swallows the reef bell when a town magistrate cheats a bereaved family. Nobody can measure, bottle, or command the mist, and removing the harbour cords entirely yields a purely soft system where all magic remains outside mortal control.",
        },
        {
          term: "What changes at the table",
          text: "In play, the crew can rely on harbour cords for navigation prep and face clear social fallout if anyone breaks a vow, while the unmapped sea-mist keeps voyages tense around grief, guest-right, and disputed salvage. Restraint comes from community trust and moral stakes rather than resource depletion or combat counters.",
        },
      ],
    },
    {
      kind: "checklist",
      heading: "Magic system consistency checklist",
      intro:
        "Test your magical rules against your intended story or campaign goals:",
      items: [
        "Have you decided whether your system is hard, soft, or hybrid, so players or readers know when magic solves problems by rule and when it stays mysterious?",
        "Is the origin of magic distinct and fitting for your setting, whether that is a scarce reagent, a learnable craft, a patron's favour, or an unmapped force?",
        "Where your system needs restraint, do its boundaries match its style: explicit prohibitions and measurable costs for rule-driven play, or rarity, vows, and thematic limits for softer magic?",
        "If characters use magic directly in tactical or high-stakes scenes, are casting time, interruption, and ordinary countermeasures clear enough for the table?",
        "Does a failed or broken working produce an outcome that fits your tone, whether that means a dangerous backlash, a social or moral cost, or simple uncertainty?",
        "Does visible, reliable magic leave believable traces on how communities trade, govern, worship, and protect themselves?",
      ],
    },
  ],
  codexConnection: {
    heading: "Structuring magic rules in Codex Cryptica",
    paragraphs: [
      "Record magical traditions, arcane colleges, vows, and rare reagents as linked entities in Codex Cryptica. Connect effects, side effects, and traditions directly to character and faction records so you can see how each rule touches play.",
      "Use Labels and entity connections to track which guilds control rare reagents, which houses outlaw specific practices, and which settlements recognise particular traditions.",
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
    "how-common-should-magic-be-in-a-fantasy-world",
    "how-should-magic-have-been-discovered-in-my-world",
    "how-does-magic-change-society-in-a-fantasy-world",
    "how-does-magic-affect-politics-and-government",
    "how-does-magic-create-social-classes-and-inequality",
    "how-do-i-start-worldbuilding-for-a-novel-or-short-story",
    "what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
    "how-do-you-start-worldbuilding-from-scratch",
    "how-do-you-handle-character-death-in-a-tabletop-rpg",
    "how-do-you-make-npcs-memorable-without-lots-of-prep",
    "how-do-i-run-common-character-roles-in-a-fantasy-rpg",
    "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
    "how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
    "what-happens-when-magic-fails",
    "how-to-keep-character-death-meaningful-with-resurrection",
    "how-does-magic-change-warfare",
    "how-do-characters-learn-and-improve-their-magic",
    "how-do-you-balance-a-magic-system",
    "how-do-you-create-an-original-magic-system",
    "what-are-interesting-costs-of-using-magic",
    "how-do-you-find-loopholes-in-a-magic-system",
    "what-are-the-different-types-of-magic-systems",
    "how-do-you-make-a-magic-system-internally-consistent",
  ],
  discovery: metadata.discovery,
  seo: {
    title:
      "How to Create a Magic System for Worldbuilding & TTRPGs | Codex Cryptica",
    description: metadata.summary.seo.description,
    image:
      "https://assets.codexcryptica.com/og/how-do-you-create-a-magic-system.jpg",
    imageAlt:
      "An arcane study overlooking a starry galaxy, with glowing geometric polyhedra floating above rune-inscribed parchments and brass armillary spheres",
  },
};
