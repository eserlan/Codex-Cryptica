import { factionConfig } from "./public-faction-constants";

export const creatureConfig = {
  genres: factionConfig.themes,
  categories: [
    "Natural Beast",
    "Magical Beast / Chimera",
    "Aberration / Eldritch Horror",
    "Undead / Reanimated",
    "Spirit / Extraplanar Entity",
    "Construct / Artificial Life",
    "Alien Fauna / Xenoform",
    "Engineered / Mutated Beast",
    "Swarm / Parasite Colony",
    "Colossal / Kaiju-Scale Titan",
  ],
  threatLevels: [
    "Harmless / Ambient",
    "Minor Nuisance / Scavenger",
    "Dangerous / Predator",
    "Apex Predator / Pack Threat",
    "Elite / Monstrous Hazard",
    "Legendary / Cataclysmic",
  ],
  sizes: [
    "Tiny / Diminutive",
    "Small",
    "Medium / Human-sized",
    "Large / Steed-sized",
    "Huge / Wagon-sized",
    "Gargantuan / Titanic",
  ],
  temperaments: [
    "Instinctual / Animal",
    "Cunning / Pack Mind",
    "Semi-Sapient / Tool-User",
    "Fully Sapient / Cultured",
    "Alien / Incomprehensible Mind",
  ],
  habitats: [
    "Subterranean / Caverns",
    "Dense Forest / Deep Jungle",
    "Mountain Peaks / Cliffs",
    "Swamps & Murky Wetlands",
    "Deserts & Arid Badlands",
    "Oceans & Deep Waters",
    "Urban Sewers & Ruins",
    "Derelict Spacecraft & Void",
    "Radioactive / Blighted Wastes",
    "Astral & Ethereal Planes",
  ],
  habitatByTheme: {
    "Classic Fantasy": [
      "Dense Forest / Deep Jungle",
      "Subterranean / Caverns",
      "Mountain Peaks / Cliffs",
      "Swamps & Murky Wetlands",
      "Deserts & Arid Badlands",
      "Oceans & Deep Waters",
    ],
    Pirate: [
      "Oceans & Deep Waters",
      "Swamps & Murky Wetlands",
      "Mountain Peaks / Cliffs",
      "Dense Forest / Deep Jungle",
    ],
    "Cyberpunk / Corporate": [
      "Urban Sewers & Ruins",
      "Subterranean / Caverns",
      "Radioactive / Blighted Wastes",
    ],
    "Gothic Horror": [
      "Urban Sewers & Ruins",
      "Dense Forest / Deep Jungle",
      "Subterranean / Caverns",
      "Swamps & Murky Wetlands",
      "Astral & Ethereal Planes",
    ],
    "Vampire / Urban Noir": [
      "Urban Sewers & Ruins",
      "Subterranean / Caverns",
      "Astral & Ethereal Planes",
    ],
    "Cosmic Horror": [
      "Subterranean / Caverns",
      "Oceans & Deep Waters",
      "Astral & Ethereal Planes",
      "Swamps & Murky Wetlands",
    ],
    "Sci-Fi / Space Opera": [
      "Derelict Spacecraft & Void",
      "Deserts & Arid Badlands",
      "Subterranean / Caverns",
      "Oceans & Deep Waters",
    ],
    "Modern Conspiracy": [
      "Urban Sewers & Ruins",
      "Dense Forest / Deep Jungle",
      "Subterranean / Caverns",
    ],
    "Post-Apocalyptic": [
      "Radioactive / Blighted Wastes",
      "Deserts & Arid Badlands",
      "Urban Sewers & Ruins",
      "Swamps & Murky Wetlands",
    ],
    "Western / Frontier": [
      "Deserts & Arid Badlands",
      "Mountain Peaks / Cliffs",
      "Subterranean / Caverns",
    ],
    Steampunk: [
      "Urban Sewers & Ruins",
      "Subterranean / Caverns",
      "Mountain Peaks / Cliffs",
    ],
    Lancer: [
      "Radioactive / Blighted Wastes",
      "Derelict Spacecraft & Void",
      "Subterranean / Caverns",
    ],
    "Space Opera Resistance": [
      "Derelict Spacecraft & Void",
      "Deserts & Arid Badlands",
      "Subterranean / Caverns",
    ],
    "Optimistic Exploration Sci-Fi": [
      "Dense Forest / Deep Jungle",
      "Oceans & Deep Waters",
      "Derelict Spacecraft & Void",
    ],
  } as Record<string, string[]>,
  ecologicalRoles: [
    "Apex Predator",
    "Ambush Hunter",
    "Herbivore / Migratory Grazer",
    "Scavenger / Carrion Eater",
    "Territorial Guardian",
    "Parasite / Symbiote",
    "Mount / Domesticated Beast",
    "Familiar / Companion",
    "Environmental / Supernatural Hazard",
    "Social / Tribal Builder",
  ],
} as const;

export const CREATURE_NAME_PREFIXES = [
  "Mire",
  "Gloom",
  "Ash",
  "Iron",
  "Cinder",
  "Bramble",
  "Dusk",
  "Void",
  "Spire",
  "Chasm",
  "Frost",
  "Rust",
  "Silk",
  "Venom",
  "Bone",
  "Storm",
  "Silt",
  "Coral",
  "Obsidian",
  "Blight",
] as const;

export const CREATURE_NAME_ROOTS = [
  "Stalker",
  "Basilic",
  "Gorgon",
  "Crawler",
  "Strider",
  "Howler",
  "Skimmer",
  "Carapace",
  "Lurker",
  "Maw",
  "Gargoyle",
  "Wyrm",
  "Siphon",
  "Scuttler",
  "Behemoth",
  "Leech",
  "Wraith",
  "Gnasher",
  "Weaver",
  "Prowler",
] as const;

export const LOCAL_SIGNATURE_TRAITS = [
  {
    ability: "Caustic Silt Spray",
    abilityDesc:
      "Exhales a blinding cone of mineral-heavy brine that irritates eyes and calcifies soft fabric upon drying.",
    weakness:
      "Sensitive gill-slits vulnerable to freshwater dilution or high-pitched sonic vibrations.",
    signs: [
      "Chalky white mineral crusts clinging to shoreline vegetation.",
      "A low, vibrating rhythmic rasping heard through stone walls at dusk.",
      "Scattered skeletons of river fowl stripped cleanly of cartilage.",
    ],
    salvage:
      "Intact glandular sac yielding a caustic desiccant solvent; petrified scale plates suitable for acid-resistant plating.",
    hiddenAbility:
      "Secondary calcification reaction: any organic tissue struck by its silt spray hardens progressively over hours unless treated with weak acid.",
    secretWeakness:
      "Submersion in aerated freshwater triggers sudden violent osmotic shock, paralyzing its lateral respiratory gills.",
  },
  {
    ability: "Bio-Electric Stun Discharge",
    abilityDesc:
      "Discharges a sudden arc of disruptive galvanic energy through conductive terrain, stunning nearby nervous systems.",
    weakness:
      "Insulated groundings and rubberized materials disperse its charge harmlessly; grounding spikes force its charge to misfire.",
    signs: [
      "Twitching, magnetized iron filings clinging to damp stones.",
      "Pungent ozone scent hanging heavy in stagnant low-lying air.",
      "Burnt scorch rings radiating outward from shallow burrows.",
    ],
    salvage:
      "Conductive dorsal filaments capable of storing galvanic charges; amber-tinted ocular lenses.",
    hiddenAbility:
      "Galvanic Overcharge: after absorbing electrical or energetic attacks, its next physical strike arcs chain-lightning to all adjacent grounded metal.",
    secretWeakness:
      "Driving a conductive rod directly into its dorsal node shorts out its nervous system, rendering it comatose for several minutes.",
  },
  {
    ability: "Chameleonic Refraction",
    abilityDesc:
      "Shifts dermal chromatophores to match surface textures and ambient light, becoming virtually invisible while motionless.",
    weakness:
      "Violent sudden vibrations or flour/powder coatings disrupt the optical alignment of its scales immediately.",
    signs: [
      "Unsettling optical mirages and shifting shadows in peripheral vision.",
      "Oddly parallel claw scrapes along high branch burls.",
      "Sudden cessation of all insect chirping when passing specific trees.",
    ],
    salvage:
      "Chromatophoric hide patches that retain light-bending qualities for several weeks if preserved in alcohol.",
    hiddenAbility:
      "Refractive Mirage Decoy: when startled, sheds a phantom afterimage while slipping silently into shadows in the opposite direction.",
    secretWeakness:
      "Extreme cold temperatures freeze the lipid layer beneath its dermal chromatophores, locking it into a stark, luminescent white silhouette.",
  },
] as const;
