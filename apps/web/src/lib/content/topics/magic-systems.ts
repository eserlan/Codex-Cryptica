import type { TopicPathwayHubConfig } from "./pathway-hub-types";
import type { TopicImage, TopicToolLink, TopicWorkflowStep } from "./types";

export const MAGIC_SYSTEMS_TOPIC_CONFIG = {
  slug: "magic-systems",
  canonicalPath: "/topics/magic-systems",
  label: "fantasy",
  pathwaysNavLabel: "Magic system pathways",
  title: "Magic Systems: Create, Evaluate and Develop Magic",
  metaTitle: "Magic Systems: Create, Evaluate & Develop Magic | Codex Cryptica",
  description:
    "A curated guide to designing, testing and integrating magic systems for tabletop RPGs and fiction: hard, soft and hybrid author intent, creation pillars, mechanics checks, societal consequences, a worked example and live tools.",
  leadParagraph:
    "A magic system works when its rules, mysteries and costs match what your story or campaign table actually needs magic to do. This hub gathers Codex Cryptica's magic guidance into three pathways, from designing the source and limits of power, through testing how magic behaves under player and plot pressure, to tracing what real magic does to class, law, trade and city walls.",

  ogImage:
    "https://assets.codexcryptica.com/og/how-do-you-create-a-magic-system.jpg",
  ogImageAlt:
    "An arcane scholar consulting a parchment inscribed with glowing geometric seals and alchemical crucibles",

  heroImage: {
    src: "https://assets.codexcryptica.com/og/how-do-you-create-a-magic-system.jpg",
    alt: "An arcane scholar consulting a parchment inscribed with glowing geometric seals and alchemical crucibles",
    width: 1376,
    height: 768,
  } satisfies TopicImage,

  primaryAction: {
    label: "Start designing a magic system",
    href: "/answers/how-do-you-create-a-magic-system",
    secondary: {
      label: "Or test an idea in Idea Developer",
      href: "/tools/idea-developer",
    },
  },

  intentSpectrum: {
    heading: "Hard, soft and hybrid magic: judge by author intent",
    intro:
      "A magic system is not graded by how many rules or costs it lists. Judge it against author intent: what magic is meant to make possible, uncertain or dangerous for your players or readers.",
    note: "Hard, soft and hybrid are design postures, not ranks of quality. A strict tactical spell list fails a folk-horror tale if mystery evaporates; an unexplained miracle fails a puzzle-solving table if it solves a locked room by whim.",
    kinds: [
      {
        id: "hard",
        name: "Hard magic",
        tagline: "Clear rules and reliable edges",
        intent:
          "Let players and characters solve problems with magic through planning, ingenuity and known trade-offs without feeling arbitrary.",
        predictability:
          "Audiences know what magic can attempt, what materials or time it spends, and what cannot be bypassed before the scene begins.",
        tension:
          "Friction comes from hard prohibitions, scarce catalysts, casting time, noise and tactical opportunity cost.",
        pitfall:
          "Over-engineering every edge case into a physics textbook until casting loses atmosphere and slows play.",
      },
      {
        id: "soft",
        name: "Soft magic",
        tagline: "Wonder, dread and open boundaries",
        intent:
          "Keep magic eerie, wondrous or threatening so characters rely on wits, courage and bargains rather than treating power as a tool kit.",
        predictability:
          "Audiences understand the stakes, mood and danger around magic without knowing a reliable formula for invoking or controlling it.",
        tension:
          "Friction comes from uncertainty, steep personal or moral bargains, unintended ripples and the characters' own non-magical choices.",
        pitfall:
          "Using unexplained magic to rescue protagonists from a corner they did not earn their way out of.",
      },
      {
        id: "hybrid",
        name: "Hybrid magic",
        tagline: "Predictable craft beside wild forces",
        intent:
          "Give protagonists clear, grounded rules for what they use themselves while keeping ancient relics, patron spirits or rival powers strange.",
        predictability:
          "Routine practices follow stated constraints; deeper or older magic obeys rules only partially understood by mortals.",
        tension:
          "Friction comes from choosing between safe, modest guild craft and dangerous, unmeasured forces when ordinary tools fall short.",
        pitfall:
          "Letting the loose half quietly contradict or invalidate the limits players accepted for the structured half.",
      },
    ],
  },

  pathwaysHeading: "Three pathways through magic design",
  pathwaysIntro:
    "Follow the pathway that matches where your magic sits right now: building the premise, stress-testing its rules in play, or working out how society responds.",

  pathways: [
    {
      id: "creation",
      heading: "1. Creation",
      question:
        "Where does magic come from, what shapes it, and how did people learn to use it?",
      intro:
        "Choose the role magic should play for its audience, then establish its source, conduit, inescapable friction and limits. Separate cosmological origin from human discovery, and keep your starting scope close enough to use in play.",
      links: [
        {
          title: "Hard vs Soft Magic Systems: Which Should You Use?",
          href: "/answers/hard-vs-soft-magic-systems",
          badge: "Choose an Approach",
          description:
            "Compare what readers and players can predict, where mystery belongs, and how to combine dependable craft with unknown forces.",
        },
        {
          title: "How Do You Create a Magic System?",
          href: "/answers/how-do-you-create-a-magic-system",
          badge: "Core Guide",
          description:
            "Build around four pillars (source and conduit, inescapable cost, hard limitations and societal ripples) plus friction categories, the Ash-Weaving example and a consistency checklist.",
        },
        {
          title: "How Do You Create an Original Magic System?",
          href: "/answers/how-do-you-create-an-original-magic-system",
          badge: "Originality",
          description:
            "Change theme, source, action, constraint and consequence together to turn a familiar premise into a recognisable system, tested in a scene with a witness.",
        },
        {
          title: "How Do You Design Limitations for a Magic System?",
          href: "/answers/how-do-you-design-limitations-for-a-magic-system",
          badge: "Limits & Boundaries",
          description:
            "Separate scope, prerequisites, capacity, prohibitions, reliability and exceptions from prices, with a worked example of limits that create choices.",
        },
        {
          title: "What Are Interesting Costs of Using Magic?",
          href: "/answers/what-are-interesting-costs-of-using-magic",
          badge: "Costs & Consequences",
          description:
            "Sort costs by timing and bearer, then test incentives, recovery and the choices created even when a system has no resource pool.",
        },
        {
          title: "How Should Magic Have Been Discovered in My World?",
          href: "/answers/how-should-magic-have-been-discovered-in-my-world",
          badge: "Origin & History",
          description:
            "Separate where magic originates from how cultures first learned to work it, across eight discovery models that produce competing claims, licences and taboos.",
        },
        {
          title: "How Do Characters Learn and Improve Their Magic?",
          href: "/answers/how-do-characters-learn-and-improve-their-magic",
          badge: "Training & Progression",
          description:
            "Map one tradition's learning stages and bottlenecks, while keeping advancement granted by game rules on schedule and using the model directly for freeform or homebrew magic.",
        },
        {
          title:
            "What Is the Difference Between Gods and Demon Lords in a Fantasy World?",
          href: "/answers/what-is-the-difference-between-gods-and-demon-lords-in-a-fantasy-world",
          badge: "Patrons & Grants",
          description:
            "When magic flows from cosmic beings rather than study, distinguish nature, source, office, bargains and mortal ties so overlapping portfolios still generate play.",
        },
        {
          title: "How Do You Start Worldbuilding From Scratch?",
          href: "/answers/how-do-you-start-worldbuilding-from-scratch",
          badge: "Local Scope",
          description:
            "Anchor new magic rules in a five-mile local sandbox with immediate pressures and factions before writing centuries of distant cosmology.",
        },
      ],
    },
    {
      id: "evaluation-mechanics",
      heading: "2. Evaluation & Mechanics",
      question:
        "Will these rules hold up at the table when players test mysteries, death and gear?",
      intro:
        "Check whether a magic concept generates real decisions instead of flat lore, then stress-test its rules for loopholes and examine four pressure points that often break campaigns: divination, resurrection, magic items and scaling gear.",
      links: [
        {
          title: "How Do You Evaluate a Magic System?",
          href: "/answers/how-do-you-evaluate-a-magic-system",
          badge: "Evaluation Rubric",
          description:
            "Judge an existing draft against its intent across ten dimensions, record evidence and choose revisions by their impact.",
        },
        {
          title: "How Do You Find Loopholes in a Magic System?",
          href: "/answers/how-do-you-find-loopholes-in-a-magic-system",
          badge: "Rule Stress Test",
          description:
            "Test stacking, repetition, scale, substitution, delegation and knock-on effects, then repair an exploit without banning the magic.",
        },
        {
          title: "Is My RPG Campaign Idea Good?",
          href: "/answers/is-my-rpg-campaign-idea-good",
          badge: "Premise Check",
          description:
            "Run a magical concept through five practical questions (curiosity, active pressure, competing goals, player verbs and discovery) to see if it creates play.",
        },
        {
          title: "How Do You Balance a Magic System?",
          href: "/answers/how-do-you-balance-a-magic-system",
          badge: "Balance Checks",
          description:
            "Separate narrative balance from game balance, then test niche, opportunity cost, spotlight, counterplay and escalation, changing one lever at a time.",
        },
        {
          title:
            "How Do I Handle Divination Magic Without Letting One Character Solve Every Mystery?",
          href: "/answers/how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
          badge: "Information Magic",
          description:
            "Honour exactly what Commune, Speak with Dead, Zone of Truth and scrying guarantee while leaving proof, timing, rescue and choice in the group's hands.",
        },
        {
          title: "What Happens When Magic Fails?",
          href: "/answers/what-happens-when-magic-fails",
          badge: "Failure Modes",
          description:
            "Design partial success, backlash, misdirection, delay and uncertain outcomes, keep the expected cost of casting separate from failure, and tie mishaps to visible triggers instead of a random table.",
        },
        {
          title: "How to Keep Character Death Meaningful With Resurrection",
          href: "/answers/how-to-keep-character-death-meaningful-with-resurrection",
          badge: "Death & Revival",
          description:
            "Set a clear table contract for return from death, let consequences follow from elapsed time and spent resources, and trace revival into law and class.",
        },
        {
          title:
            "How Much Loot and How Many Magic Items Should I Give My Players?",
          href: "/answers/how-much-loot-and-how-many-magic-items-should-i-give-my-players",
          badge: "Item Pacing",
          description:
            "Separate consumables from permanent gear, judge impact by repeatability, action economy, attunement and obstacle bypass, and pace finds across a campaign.",
        },
        {
          title:
            "How Do I Upgrade a Player Character's Weapon Without Replacing It?",
          href: "/answers/how-do-i-upgrade-a-player-characters-weapon-without-replacing-it",
          badge: "Gear Progression",
          description:
            "Layer runes, spirit bindings, attunement costs and situational properties onto a signature weapon without inflating combat maths.",
        },
        {
          title: "Vaelgrasp, the Regent's Ruin",
          href: "/examples/vaelgrasp-the-regents-ruin-artifact",
          badge: "Worked Relic Example",
          description:
            "See an Artifact generator draft where healing power and creeping decay are the same mechanism in reverse, driving three distinct faction hooks.",
        },
      ],
    },
    {
      id: "world-consequences",
      heading: "3. World & Societal Consequences",
      question:
        "If this magic exists, how do class, law, trade, religion and city defences change?",
      intro:
        "Move beyond vague low-magic or high-magic labels. Follow capability, prevalence, cost and detectability outward into everyday streets, licences, prices, faiths and fortifications.",
      links: [
        {
          title: "How Does Magic Change Society in a Fantasy World?",
          href: "/answers/how-does-magic-change-society-in-a-fantasy-world",
          badge: "Cluster Overview",
          description:
            "Map five properties of magic across schooling, work, faith, law, war, status and government, with a rare-versus-common table and quick audit.",
        },
        {
          title: "How Common Should Magic Be in a Fantasy World?",
          href: "/answers/how-common-should-magic-be-in-a-fantasy-world",
          badge: "Prevalence & Access",
          description:
            "Set seven concrete dials from aptitude and training access to legal permission and service capacity, separating cities, circuits and rural hedge craft.",
        },
        {
          title: "How Does Magic Create Social Classes and Inequality?",
          href: "/answers/how-does-magic-create-social-classes-and-inequality",
          badge: "Class & Bottlenecks",
          description:
            "See when magic creates closed dynasties, chartered guilds, licensed staff or craft gaps, and give non-magical people workable counters and leverage.",
        },
        {
          title: "How Does Magic Affect Politics and Government?",
          href: "/answers/how-does-magic-affect-politics-and-government",
          badge: "Politics & Counters",
          description:
            "Turn magical capabilities into control, fear and countermeasures across advisory offices, licensing, courts, succession, logistics and anti-magic bodies.",
        },
        {
          title: "How Do I Build a Believable Economy for a Fantasy World?",
          href: "/answers/how-do-i-build-a-believable-economy-for-a-fantasy-world",
          badge: "Trade & Scarcity",
          description:
            "Trace six economic links from ground to table and ask what magic makes cheap, what remains scarce, and who taxes or guards the bottleneck.",
        },
        {
          title:
            "How Do Fantasy Cities Defend Against Flying Creatures and Teleportation?",
          href: "/answers/how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
          badge: "City Defence",
          description:
            "Layer selective citadel wards, logged arrival halls, netted muster yards and airspace law onto existing walls instead of building bunkers.",
        },
        {
          title: "How Do You Create a Believable Fictional Religion?",
          href: "/answers/how-do-you-create-a-believable-fictional-religion",
          badge: "Faith & Orthodoxy",
          description:
            "Ground divine magic and religious institutions in visible rites, prohibitions with teeth, monopolies and good-faith internal disputes.",
        },
      ],
    },
  ],

  examplesHeading: "Worked example: one premise across all three stages",
  examplesIntro:
    "Kiln-Glass Sigils begins with one physical idea: fusing powdered bone-ash into thin glass panes that hold a single impulse until cracked. Notice how author intent sets the rules before a single spell is written, and how evaluation and society follow directly.",
  exampleHighlightLabel: "What it proves:",

  inlineExample: {
    title: "Kiln-Glass Sigils: from premise to street law",
    genre: "Original Worked Example",
    summary:
      "Practitioners inscribe thin bone-ash glass panes while molten so each pane traps one impulse, such as stored warmth, deadened sound or a spoken witness oath, releasing it only when the glass shatters.",
    parts: [
      {
        term: "Core creation rule",
        text: "Source is kiln-fired ash-glass annealed with tallow smoke; cost is fragile material, fuel and hours at a furnace; hard limit is one release per pane, because fractured glass cannot be mended back into a working seal.",
      },
      {
        term: "Hard intent (tactical & heist tables)",
        text: "Standardised city panes carry stamped thickness grades: a silent pane hushes a narrow doorway for four minutes, and a cold pane freezes one lock bolt until warmed. Tension comes from weight, rattle under stealth, and deciding which pane to spend before an alarm.",
      },
      {
        term: "Soft intent (folk horror & mystery)",
        text: "No workshop publishes firing ratios; rural potters fire half-remembered charms whose cracked shards echo the last voice spoken beside the kiln. Players treat every pane as a risky, unpredictable relic because nobody knows what else woke in the ash.",
      },
      {
        term: "Hybrid intent (licensed craft vs deep glass)",
        text: "Civic glaziers sell reliable heating and shutter-sealing panes at posted guild rates, while wild volcanic glass dug beneath flooded quarries holds stray memories and twists witness oaths. The party plans around guild rules and dreads ungraded ruin shards.",
      },
      {
        term: "Evaluation & table check",
        text: "Does the system break mysteries or death? Ash-glass cannot read minds, reveal distant places or raise corpses, and broken shards left at a crime scene act as physical evidence that points back to a furnace batch.",
      },
      {
        term: "World & societal consequence",
        text: "Glazier guilds license fuel and flint-sand imports, watch patrols carry iron-shod staves to tap concealed pouches at city gates, wealthy houses glaze upper windows with ward-panes while poorer quarters hang soaked wool, and ungraded quarry glass sustains a black-market trade.",
      },
    ],
    highlight:
      "Author intent picks hard, soft or hybrid clarity; table checks catch broken mysteries early; and material limits automatically populate guilds, patrols and class divides",
  },

  toolsHeading: "Tools and generators to build out magic",
  toolsIntro:
    "Every generator below runs in your browser without an account and can save drafts straight into your local Codex vault. Idea Developer uses AI mode to stress-test your own magic premise; the generators also offer offline, non-AI templates.",

  generators: [
    {
      title: "RPG Idea Developer",
      href: "/tools/idea-developer",
      badge: "Test & Refine (AI)",
      description:
        "Bring a rough magic concept and run it through Assess, Develop, Explore alternatives, Make it playable or Challenge without losing its core. Requires AI mode.",
    },
    {
      title: "Magic Item Generator",
      href: "/generators/magic-item",
      badge: "Lasting Gear",
      description:
        "Draft weapons, rings and amulets with distinct properties and lore, then decide exact mechanical limits for your table.",
    },
    {
      title: "Minor Magic Item & Trinket Generator",
      href: "/generators/minor-magic-item",
      badge: "Everyday Charms",
      description:
        "Create single-use charms, draughts and flawed trinkets to show how common, modest magic looks in daily market life.",
    },
    {
      title: "Artifact & Relic Generator",
      href: "/generators/artifact-generator",
      badge: "Campaign Relics",
      description:
        "Build rare campaign-shaping relics with tiered powers, inescapable burdens, pursuing factions and destruction conditions.",
    },
    {
      title: "Tome & Forbidden Book Generator",
      href: "/generators/tome",
      badge: "Grimoires & Lore",
      description:
        "Produce grimoires, research logs and censored treatises with readable excerpts, study hazards and current custodians.",
    },
    {
      title: "RPG Faction Generator",
      href: "/generators/faction",
      badge: "Orders & Guilds",
      description:
        "Create arcane academies, licensing ministries, hedge circles and inquisitorial offices with goals, resources and rivals.",
    },
    {
      title: "Settlement Generator",
      href: "/generators/settlement",
      badge: "Lived-In Places",
      description:
        "Build towns and quarters where posted guild prices, temple queues, relay posts and smugglers reflect your magic rules.",
    },
    {
      title: "RPG Pantheon Generator",
      href: "/generators/pantheon-generator",
      badge: "Divine Sources",
      description:
        "Sketch competing gods, domains and mortal oaths when magic is granted by supernatural patrons rather than craft.",
    },
  ] satisfies TopicToolLink[],

  workflowHeading: "Practical path: from blank page to lived-in magic",
  workflowIntro:
    "Work through these five steps in order for a new campaign or setting, or jump straight to the step where your current magic system feels thin.",

  workflow: [
    {
      step: 1,
      title: "Choose intent, source and friction",
      description:
        "Decide whether you need hard predictability, soft mystery or a hybrid split, then define where power comes from, what it costs and what it can never do.",
      recommendedResource: {
        title: "How to Create a Magic System",
        href: "/answers/how-do-you-create-a-magic-system",
      },
    },
    {
      step: 2,
      title: "Set prevalence and discovery history",
      description:
        "Replace low-or-high magic labels with clear answers on aptitude, training, legal permission and who remembers the first breakthrough.",
      recommendedResource: {
        title: "Magic Prevalence Framework",
        href: "/answers/how-common-should-magic-be-in-a-fantasy-world",
      },
    },
    {
      step: 3,
      title: "Stress-test what magic could break",
      description:
        "Check whether your rules still invite player action, keep mysteries and death meaningful, and avoid easy workarounds.",
      recommendedResource: {
        title: "Find Loopholes in a Magic System",
        href: "/answers/how-do-you-find-loopholes-in-a-magic-system",
      },
    },
    {
      step: 4,
      title: "Trace class, law, trade and counters",
      description:
        "Follow those capabilities into licences, social bottlenecks, market scarcity and public countermeasures.",
      recommendedResource: {
        title: "How Magic Changes Society",
        href: "/answers/how-does-magic-change-society-in-a-fantasy-world",
      },
    },
    {
      step: 5,
      title: "Place physical artefacts and institutions",
      description:
        "Turn abstract rules into an enchanted item, charm, grimoire or guild the party can hold, bargain over or inspect.",
      recommendedResource: {
        title: "Magic Item Generator",
        href: "/generators/magic-item",
      },
    },
  ] satisfies TopicWorkflowStep[],

  relatedHeading: "Keep exploring",
  relatedTopics: [
    {
      title: "Codex Cryptica for Fantasy Worldbuilding",
      href: "/for/fantasy-worldbuilding",
      description:
        "Connect magical traditions, relics, dynasties and histories inside a local-first world bible.",
    },
    {
      title: "TTRPG Economy & Trade",
      href: "/for/economy-trade",
      description:
        "Follow how magical reagents, wards and transport shift scarcity, prices and regional power.",
    },
    {
      title: "Running D&D",
      href: "/topics/dnd",
      description:
        "Task-first guides for prepping sessions, balancing combat and tracking fantasy campaigns.",
    },
    {
      title: "All Fantasy Material on Explore",
      href: "/explore?label=fantasy",
      description:
        "Browse every guide, generator and worked example tagged #fantasy across Codex Cryptica.",
    },
  ],

  structuredData: {
    aboutName: "Magic Systems for Tabletop RPGs and Worldbuilding",
    aboutDescription:
      "Designing, evaluating and integrating hard, soft and hybrid magic systems for tabletop roleplaying campaigns and speculative worldbuilding.",
    itemListName: "Magic Systems Guides, Worked Examples & Tools",
    itemListDescription:
      "Curated pathways covering magic system creation, table evaluation and mechanics, societal consequences, an original worked example and live generators.",
    breadcrumbLabel: "Magic Systems",
  },
} satisfies TopicPathwayHubConfig;
