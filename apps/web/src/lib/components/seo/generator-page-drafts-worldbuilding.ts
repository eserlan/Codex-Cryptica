import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { ValidSlug } from "./generator-slugs";

export const worldbuildingDrafts = {
  "language-generator": {
    type: "note",
    kind: "language",
    title: "Iofielefana",
    summary:
      "A lyrical common speech used by traders and ferry crews in the river towns.",
    lore: '### At a Glance\n- **Genre / Setting:** Classic Fantasy\n- **Tone:** Lyrical & Vowel-rich\n- **Role:** Common Speech\n- **Name Structure:** Compound Words\n\n\n### Example Names\n- **Mioshanavae** — friend of light (person)\n- **Aeviliofi** — city of water (place)\n- **Nanaaevi** — leader of the city (title)\n\n### At the Table\n- Use "Mioshana vae" as a greeting meaning "friend of light."\n- Lean on the lyrical & vowel-rich sound profile when voicing speakers.',
    content:
      "## Pronunciation & Phonology\n**Consonants:** l, m, n, s, v, y, f, r, sh\n\n**Vowels:** ae, ia, ea, io, ele, ana, i\n\n**Phonotactics:** CV, CVCV, VCV\n\n\n\n## Cultural Role & Usage\nUsed for ferry fares, market agreements and greetings between speakers in the river towns.\n\n**Register:** Common Speech\n\n\n## Word Formation & Naming Conventions\n**Word formation:** Combine two known words without reversing their meanings.\n\n**Compounding:** The main word comes first, then the qualifier.\n\n**Personal names:** Name a quality or relationship, followed by a qualifier.\n\n**Place names:** Use the type of place, followed by its distinguishing feature.\n\n**Titles:** Role followed by its domain.\n\n### Demonstrated Rules\n- **Head first (morphology):** Put the head word before the qualifier; join the words when forming names.\n\n## Common Vocabulary & Word Bank\n| Word | Pronunciation | Meaning | Part of Speech |\n| --- | --- | --- | --- |\n| mioshana | MIOSHANA | friend |  |\n| elerea | ELEREA | enemy |  |\n| liofi | LIOFI | water |  |\n| vifia | VIFIA | fire |  |\n| iafia | IAFIA | shadow |  |\n| vae | VAE | light |  |\n| aevi | AEVI | city |  |\n| vio | VIO | journey |  |\n| lanavana | LANAVANA | sword-oath |  |\n| nana | NANA | leader |  |\n\n## Sample Phrases\n- **Mioshana iafia** (*Mioshana iafia*) — A friend in shadows. — friend + shadow\n- **Nana aevi** (*Nana aevi*) — The leader of the city. — leader + city\n- **Mioshana vae** (*Mioshana vae*) — Friend of light. — friend + light",
    labels: ["language", "classic-fantasy", "conlang"],
    status: "active",
    languageProfile: {
      inputs: {
        genre: "Classic Fantasy",
        tone: "Lyrical & Vowel-rich",
        role: "Common Speech",
        structure: "Compound Words",
      },
      phonology: {
        consonants: ["l", "m", "n", "s", "v", "y", "f", "r", "sh"],
        vowels: ["ae", "ia", "ea", "io", "ele", "ana", "i"],
        phonotactics: ["CV", "CVCV", "VCV"],
      },
      rules: [
        {
          id: "head-first",
          domain: "morphology",
          description:
            "Put the head word before the qualifier; join the words when forming names.",
        },
      ],
      morphology: {
        wordFormation:
          "Combine two known words without reversing their meanings.",
        compounding: "The main word comes first, then the qualifier.",
      },
      naming: {
        personalNamePatterns: [
          "Name a quality or relationship, followed by a qualifier.",
        ],
        placeNamePatterns: [
          "Use the type of place, followed by its distinguishing feature.",
        ],
        titlePatterns: ["Role followed by its domain."],
        examples: [
          {
            name: "Mioshanavae",
            meaning: "friend of light",
            use: "person",
          },
          {
            name: "Aeviliofi",
            meaning: "city of water",
            use: "place",
          },
          {
            name: "Nanaaevi",
            meaning: "leader of the city",
            use: "title",
          },
        ],
      },
      lexicon: [
        {
          word: "mioshana",
          pronunciation: "MIOSHANA",
          meaning: "friend",
        },
        {
          word: "elerea",
          pronunciation: "ELEREA",
          meaning: "enemy",
        },
        {
          word: "liofi",
          pronunciation: "LIOFI",
          meaning: "water",
        },
        {
          word: "vifia",
          pronunciation: "VIFIA",
          meaning: "fire",
        },
        {
          word: "iafia",
          pronunciation: "IAFIA",
          meaning: "shadow",
        },
        {
          word: "vae",
          pronunciation: "VAE",
          meaning: "light",
        },
        {
          word: "aevi",
          pronunciation: "AEVI",
          meaning: "city",
        },
        {
          word: "vio",
          pronunciation: "VIO",
          meaning: "journey",
        },
        {
          word: "lanavana",
          pronunciation: "LANAVANA",
          meaning: "sword-oath",
        },
        {
          word: "nana",
          pronunciation: "NANA",
          meaning: "leader",
        },
      ],
      grammar: {
        phrasePatterns: ["Content word followed by a qualifying content word"],
        examples: [
          {
            text: "Mioshana iafia",
            pronunciation: "Mioshana iafia",
            translation: "A friend in shadows.",
            breakdown: "friend + shadow",
          },
          {
            text: "Nana aevi",
            pronunciation: "Nana aevi",
            translation: "The leader of the city.",
            breakdown: "leader + city",
          },
          {
            text: "Mioshana vae",
            pronunciation: "Mioshana vae",
            translation: "Friend of light.",
            breakdown: "friend + light",
          },
        ],
      },
      register: {
        role: "Common Speech",
      },
      tableUseTips: [
        'Use "Mioshana vae" as a greeting meaning "friend of light."',
        "Lean on the lyrical & vowel-rich sound profile when voicing speakers.",
      ],
    },
    languageProfileVersion: 1,
  },
  "magic-system": {
    type: "note",
    kind: "magic-system",
    title: "Tide-Mark Reckoning",
    summary:
      "Estuarine cargo inspectors strike salt-quenched bronze forks to seal weights, sound sunken hazards and hold rough harbour water still.",
    content: [
      "## Overview & Sensory Signature",
      "Along deep-channel ports, licensed weigh-clerks dip hollow bell-metal forks into stoneware crocks of aged brine and strike them against dockside capstans. A clear pitch pulls floating silt into visible contour lines beneath the hull and stills short harbour chop within a boat-length for a few minutes.",
      "",
      "## Source & Access",
      "Power sits in exact acoustic ratios preserved in barrelled estuarine brine and tuned bell-bronze castings. Without dampened bronze forged over tidal silt, an oath or rhythm has nothing to catch hold of.",
      "",
      "## Primary Capabilities",
      "- **Sensing, Divination & Truth-Testing:** Reveals submerged timber wrecks, ballast tampering and hollow false keels beneath sealed dockside manifests.",
      "- **Warding, Sealing & Sanctuary:** Settles rough surge inside canal lock-gates long enough to winch wounded crews clear.",
      "",
      "## Limits, Costs & Hard Prohibitions",
      "- **Tangible Material Burn & Scarcity:** Each brine-quenched fork holds accurate pitch for twelve reckonings before creeping salt corrosion flats its tone permanently.",
      "- **Hard Domain Prohibitions:** Tide-Mark chimes cannot cure rot or hypothermia, crack worked masonry, or compel a witness to speak true words.",
      "",
      "## Failure Behaviour",
      "Striking out of quarter-tide cadence sours the brine crock and pulls every loose iron compass needle within sixty paces toward the nearest sunken anchor until the next high slack.",
      "",
      "## Learning & Progression",
      "Apprentices train three winters reading harbour tide boards and filing flat bronze blanks before a master founder stamps their first working fork.",
      "",
      "## Society, Institutions & Daily Life",
      "Port customs courts withhold hull insurance on winter cargo unless an assay clerk notches the freight bill with a licensed chime, while deep-channel smugglers pay twice scrap price for discarded salt-pitted forks.",
      "",
      "## Linked Records",
      "- **Institution (Faction):** **The Estuarine Assay Guild** (*regulated by*) — Issues stamped forks and adjudicates salvage claims.",
      "- **Resource (Item):** **Salt-Pitted Tuning Chimes** (*channels*) — Notched bell-bronze forks tied into oiled leather wraps.",
    ].join("\n"),
    lore: [
      "### At a Glance",
      "- **System Design:** Hybrid (Structured Craft, Uncanny Edges)",
      "- **Tone:** Grounded & Institutional",
      "- **Genre:** Classic Fantasy",
      "",
      "### Institution Internal Tension (GM Only)",
      "Senior founders ration clean kiln sand to port families while sending junior weigh-clerks onto shifting mudflats during spring squalls.",
      "",
      "### Hidden Truths, Loopholes & Escalation",
      "- Two winter shipwrecks declared total losses were deliberately mis-sounded so senior assayers could strip the copper hull-sheathing unseen.",
      "- Salvagers discovered that chimes quenched over deep basalt harbour reefs hold resonance through dead slack water, bypassing guild lockouts.",
      "- If maritime insurers lose faith in stamped freight bills after a forged cargo claim, merchant syndicates will hire mercenaries to seize a licensed foundry.",
      "",
      "### Adventure Hooks",
      "- A harbour captain offers salvage rights on a grounded brig if the party recovers his stolen manifest fork before the high tide customs audit.",
      "- Every iron compass along the lower wharf swung toward the condemned quarantine pier an hour ago, hours before the scheduled slack.",
    ].join("\n"),
    labels: ["magic-system", "classic-fantasy", "hybrid-magic"],
    status: "draft",
    magicSystem: {
      title: "Tide-Mark Reckoning",
      summary:
        "Estuarine cargo inspectors strike salt-quenched bronze forks to seal weights, sound sunken hazards and hold rough harbour water still.",
      genre: "Classic Fantasy",
      rigidity: "hybrid",
      designApproach: "Hybrid (Structured Craft, Uncanny Edges)",
      tone: "Grounded & Institutional",
      source: "Disciplined Technique & Training",
      capabilities: "Sensing, Divination & Truth-Testing",
      limitsAndCosts: "Tangible Material Burn & Scarcity",
      hasExplicitCosts: true,
      failureBehaviour: "Unintended Side-Effects & Collateral Drift",
      learningProgression: "Apprenticeship & Guild Certification",
      worldImpact: "Institutions, Law & Licensing",
      content: [
        "## Overview & Sensory Signature",
        "Along deep-channel ports, licensed weigh-clerks dip hollow bell-metal forks into stoneware crocks of aged brine and strike them against dockside capstans. A clear pitch pulls floating silt into visible contour lines beneath the hull and stills short harbour chop within a boat-length for a few minutes.",
        "",
        "## Source & Access",
        "Power sits in exact acoustic ratios preserved in barrelled estuarine brine and tuned bell-bronze castings. Without dampened bronze forged over tidal silt, an oath or rhythm has nothing to catch hold of.",
        "",
        "## Primary Capabilities",
        "- **Sensing, Divination & Truth-Testing:** Reveals submerged timber wrecks, ballast tampering and hollow false keels beneath sealed dockside manifests.",
        "- **Warding, Sealing & Sanctuary:** Settles rough surge inside canal lock-gates long enough to winch wounded crews clear.",
        "",
        "## Limits, Costs & Hard Prohibitions",
        "- **Tangible Material Burn & Scarcity:** Each brine-quenched fork holds accurate pitch for twelve reckonings before creeping salt corrosion flats its tone permanently.",
        "- **Hard Domain Prohibitions:** Tide-Mark chimes cannot cure rot or hypothermia, crack worked masonry, or compel a witness to speak true words.",
        "",
        "## Failure Behaviour",
        "Striking out of quarter-tide cadence sours the brine crock and pulls every loose iron compass needle within sixty paces toward the nearest sunken anchor until the next high slack.",
        "",
        "## Learning & Progression",
        "Apprentices train three winters reading harbour tide boards and filing flat bronze blanks before a master founder stamps their first working fork.",
        "",
        "## Society, Institutions & Daily Life",
        "Port customs courts withhold hull insurance on winter cargo unless an assay clerk notches the freight bill with a licensed chime, while deep-channel smugglers pay twice scrap price for discarded salt-pitted forks.",
      ].join("\n"),
      lore: [
        "### At a Glance",
        "- **System Design:** Hybrid (Structured Craft, Uncanny Edges)",
        "- **Tone:** Grounded & Institutional",
        "- **Genre:** Classic Fantasy",
        "",
        "### Hidden Truths, Loopholes & Escalation",
        "- Two winter shipwrecks declared total losses were deliberately mis-sounded so senior assayers could strip the copper hull-sheathing unseen.",
        "- If maritime insurers lose faith in stamped freight bills after a forged cargo claim, merchant syndicates will hire mercenaries to seize a licensed foundry.",
        "",
        "### Adventure Hooks",
        "- A harbour captain offers salvage rights on a grounded brig if the party recovers his stolen manifest fork before the high tide customs audit.",
        "- Every iron compass along the lower wharf swung toward the condemned quarantine pier an hour ago, hours before the scheduled slack.",
      ].join("\n"),
      labels: ["magic-system", "classic-fantasy", "hybrid-magic"],
      institution: {
        title: "The Estuarine Assay Guild",
        publicRole:
          "Issues stamped bell-metal forks, inspects dockside salt vats and adjudicates storm-salvage claims along the river mouth.",
        internalTension:
          "Master founders hoard clean kiln sand while junior weigh-clerks are dispatched onto sinking hulks during spring tides.",
        secret:
          "Two winter shipwrecks declared total losses were deliberately mis-sounded so senior assayers could strip the copper hull-sheathing unseen.",
        relationshipLabel: "regulated by",
        labels: ["guild", "coastal", "magic-system"],
      },
      resource: {
        title: "Salt-Pitted Tuning Chimes",
        entityType: "item",
        description:
          "Finger-length forks of pale bell-bronze carried in oiled leather wraps, notched along the tang after each estuarine rite.",
        scarcityOrAccess:
          "Only four licensed foundries quench bell-bronze in deep-silt brine; pitted forks fetch double scrap price from smugglers trying to counterfeit seal resonance.",
        gmSecret:
          "Salvagers discovered that chimes quenched over deep basalt harbour reefs hold resonance through dead slack water, bypassing guild lockouts.",
        relationshipLabel: "channels",
        labels: ["artifact-reagent", "harbour", "magic-system"],
      },
      connections: [
        {
          targetTitle: "The Estuarine Assay Guild",
          relationship: "regulated by",
        },
        {
          targetTitle: "Salt-Pitted Tuning Chimes",
          relationship: "channels",
        },
      ],
    },
  },
} satisfies Partial<Record<ValidSlug, GeneratorOutput>>;
