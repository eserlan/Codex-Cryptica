import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { ValidSlug } from "./generator-slugs";

export const cosmicDrafts = {
  "star-system": {
    type: "location",
    title: "Lantern Verge",
    summary:
      "A contested frontier system where water, machinery and metal shipments keep three settlements dependent on one another.",
    content:
      "## Core Concept\nLantern Verge is a contested frontier in a grounded hard sci-fi setting. Water ice from its outer moon keeps the independent belt mines alive, while their metal shipments feed the inner world's machine shops.\n\n## The Star(s)\nA stable K-type orange dwarf anchors the system. Pell orbits near the inner edge of its habitable zone.\n\n## Major Bodies\n#### [Pell](/generators/world?developSystem=Lantern+Verge&developBody=Pell&developBodyType=Temperate+World&developContext=the+settled+inner+world+supplies+food+and+exports+replacement+machinery+to+the+outer+mines.+0.8+AU+from+the+star%2C+in+the+Lantern+Verge+system.) (Temperate World)\nthe settled inner world supplies food and exports replacement machinery to the outer mines; 0.8 AU from the star.\n\n#### [Cinder Belt](/generators/world?developSystem=Lantern+Verge&developBody=Cinder+Belt&developBodyType=Asteroid+Belt&developContext=independent+miners+sell+nickel+and+iron+for+Pell's+machine+shops+but+need+imported+water.+2.7+AU+from+the+star%2C+in+the+Lantern+Verge+system.) (Asteroid Belt)\nindependent miners sell nickel and iron for Pell's machine shops but need imported water; 2.7 AU from the star.\n\n#### [Harrow](/generators/world?developSystem=Lantern+Verge&developBody=Harrow&developBodyType=Ice+Giant&developContext=the+outer+giant+anchors+the+ice-hauling+corridor+used+by+all+settlements.+6.1+AU+from+the+star%2C+in+the+Lantern+Verge+system.) (Ice Giant)\nthe outer giant anchors the ice-hauling corridor used by all settlements; 6.1 AU from the star.\n\n- **[White Lock](/generators/world?developSystem=Lantern+Verge&developBody=White+Lock&developBodyType=Frozen+Moon&developContext=water+ice+mines+supply+the+belt+and+retain+reserves+for+the+outer+settlements.+orbiting+Harrow%2C+in+the+Lantern+Verge+system.)** (Frozen Moon): water ice mines supply the belt and retain reserves for the outer settlements.\n\n## Lifeforms\nPell supports native algae and hardy shoreline plants; beyond Pell the system is uninhabited except for constructed settlements and sealed mine stations.\n\n## Settlements & Factions\nThe Pell Port Authority operates the inner world's machine shops and inspection docks. It wants predictable shipments to maintain irrigation pumps and worker safety. The White Lock Co-operative controls the outer moon's ice extraction; it insists on reserve quotas for its members before exporting water. Independent crews in Cinder Belt rely on both groups and are trying to negotiate a shared transport agreement.\n\n## Resources & Strategic Importance\nWhite Lock exports water ice for drinking, life support and propellant production. Without belt metal, Pell cannot replace its worn pumps, and without Pell's machinery, White Lock's mine compressors cannot be repaired. No side can impose a permanent embargo without a cost.\n\n## Travel Hazards\nThe Cinder Drift is a shifting sheet of mining debris along the belt's usual transfer corridor. A charted lane adds two days to a typical shipment in this campaign; a shorter route requires fresh survey data and trained navigators.",
    lore: "## History\nPell funded the first outer mines and received preferential shipping rates for a generation. When the last mining lease ended, the White Lock workers established their own co-operative. The old rates remain on the port's books but no longer reflect the actual cost of extraction.\n\n## System-Wide Conflict or Mystery\nWhite Lock has reduced shipments to build reserves after a compressor failure. Pell wants emergency priority, while the belt crews have just enough water for one more shipping cycle. The repair parts exist on Pell, but the Port Authority refuses to release them without written supply guarantees. Each side can prevent shortages if the other trusts it.\n\n## Adventure Hooks\n- Escort the compressor parts through Cinder Drift and negotiate a temporary water release before the belt's reserves run low.\n- Recover survey data from a damaged navigation beacon so a bypass route becomes viable; the beacon's custodian wants access to the next shipment.\n- Mediate a shared reserve agreement among the two powers and independent captains, or arrange an alternative source. If ignored, the belt suspends production and Pell delays irrigation repairs.",
    bodies: [
      {
        name: "Pell",
        type: "Temperate World",
        description:
          "the settled inner world supplies food and exports replacement machinery to the outer mines",
        distanceAU: 0.8,
      },
      {
        name: "Cinder Belt",
        type: "Asteroid Belt",
        description:
          "independent miners sell nickel and iron for Pell's machine shops but need imported water",
        distanceAU: 2.7,
      },
      {
        name: "Harrow",
        type: "Ice Giant",
        description:
          "the outer giant anchors the ice-hauling corridor used by all settlements",
        distanceAU: 6.1,
      },
      {
        name: "White Lock",
        type: "Frozen Moon",
        description:
          "water ice mines supply the belt and retain reserves for the outer settlements",
        parentName: "Harrow",
      },
    ],
    starType: "K",
    labels: [
      "star-system",
      "single-star",
      "hard-sci-fi",
      "frontier",
      "contested",
      "grounded",
    ],
    status: "active",
  },
  constellation: {
    type: "note",
    kind: "constellation",
    title: "The Drowned Crown",
    summary:
      "The Drowned Crown is a constellation the Kesh Riders read as a serpent or dragon, tied to tidal or seasonal prediction.",
    content:
      "## Core Concept\nThe Drowned Crown is a constellation the Kesh Riders read as a serpent or dragon. Used by the Kesh Riders for tidal or seasonal prediction.\n\n## Origin Myth\nThe Kesh Riders tell that The Drowned Crown is a guardian who chose to stand watch from above rather than leave the living undefended. Its shape, read as a serpent or dragon, is how the story is remembered even by those who have never heard it told in full.",
    lore: "## Seasonal Visibility\nRises just before dawn in the last weeks of winter, a signal the thaw is close.\n\n## Practical Use\nUsed by the Kesh Riders for tidal or seasonal prediction.\n\n## Cultural & Religious Meaning\nRegarded by the Kesh Riders as an ancestor or founding hero.\n\n## Omens\nA red haze near it is taken as a sign a hidden grudge is about to surface.\n\n## Adventure Hook\nA member of the Kesh Riders insists The Drowned Crown rose out of season this year, and wants the party to find out why before the rest of the camp panics.",
    pattern: {
      stars: [
        {
          x: 61.5,
          y: 39.6,
          brightness: "moderate",
        },
        {
          x: 36.5,
          y: 6.3,
          brightness: "moderate",
        },
        {
          x: 65.9,
          y: 26,
          brightness: "bright",
          name: "Crown's Eye",
          notes:
            "The star the Kesh Riders point to first when teaching the shape to children.",
        },
        {
          x: 71.3,
          y: 35.7,
          brightness: "faint",
        },
        {
          x: 37,
          y: 38.2,
          brightness: "moderate",
        },
      ],
      lines: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
      ],
    },
    interpretations: [
      {
        culture: "the Kesh Riders",
        name: "The Drowned Crown",
        visualImpression: "Serpent or Dragon",
        originMyth:
          "The Kesh Riders tell that The Drowned Crown is a guardian who chose to stand watch from above rather than leave the living undefended. Its shape, read as a serpent or dragon, is how the story is remembered even by those who have never heard it told in full.",
        seasonalVisibility:
          "Rises just before dawn in the last weeks of winter, a signal the thaw is close.",
        practicalUse:
          "Used by the Kesh Riders for tidal or seasonal prediction.",
        culturalMeaning:
          "Regarded by the Kesh Riders as an ancestor or founding hero.",
        omen: "A red haze near it is taken as a sign a hidden grudge is about to surface.",
        adventureHook:
          "A member of the Kesh Riders insists The Drowned Crown rose out of season this year, and wants the party to find out why before the rest of the camp panics.",
      },
    ],
    labels: [
      "constellation",
      "classic-fantasy",
      "serpent-or-dragon",
      "tidal-or-seasonal-prediction",
    ],
    status: "active",
  },
} satisfies Partial<Record<ValidSlug, GeneratorOutput>>;
