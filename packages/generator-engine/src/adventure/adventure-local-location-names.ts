/**
 * Deterministic, genre-aware location naming for the local adventure builder.
 *
 * Replaces truncated 4-word prose slices with proper-noun + site-noun place
 * names paired coherently with each location's description seed.
 */

import { sameName } from "../adventure-name";
import { adventureGenreKey } from "../public-adventure-constants";
import { type Rng, defaultRng, pickFrom } from "../random-utils";

type RegisterKey =
  | "fantasy"
  | "dark-gothic"
  | "cosmic"
  | "scifi"
  | "cyber-noir"
  | "pirate"
  | "western"
  | "post-apoc"
  | "steampunk"
  | "superhero";

interface LocationRegister {
  prefixes: readonly string[];
  fallbackNouns: readonly string[];
}

interface SiteNounRule {
  pattern: RegExp;
  noun: string;
  useThe?: boolean;
}

const GENRE_TO_REGISTER: Record<string, RegisterKey> = {
  Fantasy: "fantasy",
  "Dark Fantasy": "dark-gothic",
  "Gothic Horror": "dark-gothic",
  "Cosmic Horror": "cosmic",
  "Sci-Fi / Space Opera": "scifi",
  Lancer: "scifi",
  "Space Opera Resistance": "scifi",
  "Optimistic Exploration Sci-Fi": "scifi",
  "Cyberpunk / Corporate": "cyber-noir",
  "Modern Conspiracy": "cyber-noir",
  "Vampire / Urban Noir": "cyber-noir",
  Pirate: "pirate",
  "Western / Frontier": "western",
  "Space Western": "western",
  "Post-Apocalyptic": "post-apoc",
  Steampunk: "steampunk",
  "Superhero / Comic Book": "superhero",
};

const LOCATION_REGISTERS: Record<RegisterKey, LocationRegister> = {
  fantasy: {
    prefixes: [
      "Crosscut",
      "Ironvault",
      "Brindleford",
      "Thornmere",
      "Alderford",
      "Coppergate",
      "Highbridge",
      "Amberwick",
      "Bramblegate",
      "Kestrel",
      "Cinderford",
      "Wolfcrag",
      "Sunspire",
      "Briarford",
      "Mirebell",
      "Hearthspire",
    ],
    fallbackNouns: ["Keep", "Crossroads", "Shrine", "Market", "Watch"],
  },
  "dark-gothic": {
    prefixes: [
      "Marrowfen",
      "Gallowsmere",
      "Grimward",
      "Candlewick",
      "Barrowhill",
      "Bleakford",
      "Sablegate",
      "Cinderwell",
      "Dreadmoor",
      "Wraithmoor",
      "Tollbridge",
      "Palewick",
      "Bellweather",
      "Carfax",
      "Mortlake",
      "Rivenhall",
    ],
    fallbackNouns: ["Abbey", "Manor", "Chapel", "Crossroads", "Catacombs"],
  },
  cosmic: {
    prefixes: [
      "Saltwick",
      "Brineport",
      "Fogpoint",
      "Tidewater",
      "Seawatch",
      "Gullrock",
      "Deepmere",
      "Rimeport",
      "Coldharbour",
      "Alderwatch",
      "Bellrock",
      "Kelpmere",
      "Siltford",
      "Stormhead",
      "Duskwater",
      "Shalecliffe",
    ],
    fallbackNouns: [
      "Observatory",
      "Archive",
      "Station",
      "Harbour",
      "Lighthouse",
    ],
  },
  scifi: {
    prefixes: [
      "Kepler",
      "Cygnus",
      "Helios",
      "Vanguard",
      "Horizon",
      "Meridian",
      "Halcyon",
      "Aegis",
      "Solstice",
      "Orion",
      "Centauri",
      "Borealis",
      "Nautilus",
      "Hyperion",
      "Caldera",
      "Zenith",
    ],
    fallbackNouns: ["Station", "Relay", "Outpost", "Dock", "Platform"],
  },
  "cyber-noir": {
    prefixes: [
      "Blueglass",
      "Nightmarket",
      "Midtown",
      "Gridline",
      "Redline",
      "Blackglass",
      "Downlink",
      "Lowlight",
      "Overpass",
      "Signal",
      "Cobalt",
      "Rainwall",
      "Wirework",
      "Neonward",
      "Velvet",
      "Skybridge",
    ],
    fallbackNouns: ["Arcade", "Plaza", "Terminal", "District", "Vault"],
  },
  pirate: {
    prefixes: [
      "Barnacle",
      "Cutlass",
      "Saltwind",
      "Reefbreak",
      "Crowfoot",
      "Blacktide",
      "Rumrunner",
      "Brinebay",
      "Galleon",
      "Driftwood",
      "Shoalwater",
      "Corsair",
      "Kraken",
      "Bilgewater",
      "Grogport",
      "Windward",
    ],
    fallbackNouns: ["Anchorage", "Cove", "Harbour", "Fort", "Reef"],
  },
  western: {
    prefixes: [
      "Reddust",
      "Drygulch",
      "Copperhead",
      "Alkali",
      "Rimrock",
      "Hardscrabble",
      "Sagebrush",
      "Coyote",
      "Sundown",
      "Lonesome",
      "Dustbowl",
      "Ironhorse",
      "Silverlode",
      "Tumbleweed",
      "Buzzard",
      "Flatrock",
    ],
    fallbackNouns: ["Outpost", "Crossing", "Saloon", "Depot", "Gulch"],
  },
  "post-apoc": {
    prefixes: [
      "Rustwall",
      "Scrapyard",
      "Cinder",
      "Dustfall",
      "Radwater",
      "Slagheap",
      "Sunbleached",
      "Irongate",
      "Crater",
      "Overgrowth",
      "Drywell",
      "Rebar",
      "Siltline",
      "Glassflat",
      "Breaker",
      "Barricade",
    ],
    fallbackNouns: ["Bunker", "Settlement", "Crossing", "Ruins", "Outpost"],
  },
  steampunk: {
    prefixes: [
      "Brassworks",
      "Clockwork",
      "Aether",
      "Cogsworth",
      "Steamvalve",
      "Copperfield",
      "Sootfall",
      "Piston",
      "Pendulum",
      "Gaslamp",
      "Fulcrum",
      "Rivet",
      "Mainspring",
      "Bellows",
      "Smokestack",
      "Flywheel",
    ],
    fallbackNouns: ["Foundry", "Terminus", "Hall", "Workshop", "Works"],
  },
  superhero: {
    prefixes: [
      "Metro",
      "Apex",
      "Centennial",
      "Vanguard",
      "Titan",
      "Beacon",
      "Aegis",
      "Ironclad",
      "Pinnacle",
      "Midway",
      "Starlight",
      "Trident",
      "Founders",
      "Liberty",
      "Capitol",
      "Monolith",
    ],
    fallbackNouns: ["Tower", "Plaza", "Station", "District", "Campus"],
  },
};

/**
 * Ordered whole-word site noun matchers (specific before generic so compound
 * phrases like `vault-city` or `boarding house` win over bare `city`/`house`).
 */
const SITE_NOUN_PATTERNS: readonly SiteNounRule[] = [
  { pattern: /\bvault-city\b/i, noun: "Hold" },
  { pattern: /\bblood vault\b/i, noun: "Vault" },
  { pattern: /\b(?:traveller'?s )?inn\b/i, noun: "Inn", useThe: true },
  { pattern: /\bboarding house\b/i, noun: "Boarding House", useThe: true },
  { pattern: /\bsafe house\b/i, noun: "Safe House", useThe: true },
  { pattern: /\bopera house\b/i, noun: "Opera House", useThe: true },
  { pattern: /\bcourthouse\b/i, noun: "Courthouse" },
  { pattern: /\blighthouse\b/i, noun: "Lighthouse" },
  { pattern: /\bassay office\b/i, noun: "Assay Office", useThe: true },
  { pattern: /\bdata haven\b/i, noun: "Arcade" },
  { pattern: /\bdata cent(?:re|er)\b/i, noun: "Data Centre" },
  { pattern: /\bserver farm\b/i, noun: "Server Farm" },
  { pattern: /\bmembers' club\b/i, noun: "Club", useThe: true },
  { pattern: /\bgeneration ship\b/i, noun: "Ark" },
  { pattern: /\bwrecked ship\b/i, noun: "Wreck", useThe: true },
  { pattern: /\bresearch vessel\b/i, noun: "Vessel" },
  { pattern: /\borbital elevator\b/i, noun: "Terminus" },
  { pattern: /\brelay station\b/i, noun: "Relay" },
  { pattern: /\btruck stop\b/i, noun: "Depot" },
  { pattern: /\bsuspension bridge\b/i, noun: "Bridge" },
  { pattern: /\btrench-line\b/i, noun: "Trench" },
  { pattern: /\bchokepoint\b/i, noun: "Chokepoint" },
  { pattern: /\b(?:airship|railhead) terminus\b/i, noun: "Terminus" },
  { pattern: /\btransit hub\b/i, noun: "Hub" },
  { pattern: /\bplague pit\b/i, noun: "Pit", useThe: true },
  { pattern: /\b(?:gibbet-)?crossroads\b/i, noun: "Crossroads" },
  { pattern: /\bguild hall\b/i, noun: "Guildhall" },
  { pattern: /\bministry building\b/i, noun: "Ministry", useThe: true },
  { pattern: /\boffice building\b/i, noun: "Plaza" },
  { pattern: /\bbio-lab\b/i, noun: "Lab" },
  { pattern: /\bimpound yard\b/i, noun: "Yard" },
  { pattern: /\bairstrip hangar\b/i, noun: "Hangar" },
  { pattern: /\bbio-dome\b/i, noun: "Bio-Dome" },
  { pattern: /\brooftop\b/i, noun: "Heights" },
  { pattern: /\bpress conference\b/i, noun: "Stage" },
  { pattern: /\b(?:skyscraper|tower)\b/i, noun: "Tower" },
  { pattern: /\bsea-fort\b/i, noun: "Fort" },
  { pattern: /\bkeep\b/i, noun: "Keep" },
  { pattern: /\bshrine\b/i, noun: "Shrine" },
  { pattern: /\bgrove\b/i, noun: "Grove" },
  { pattern: /\bvessel\b/i, noun: "Vessel" },
  { pattern: /\bbarge\b/i, noun: "Barge" },
  {
    pattern: /\b(?:subway|weather station|orbital station|station)\b/i,
    noun: "Station",
  },
  { pattern: /\b(?:capsule hotel|hotel)\b/i, noun: "Hotel" },
  { pattern: /\bpenthouse\b/i, noun: "Penthouse" },
  { pattern: /\bmasquerade\b/i, noun: "Hall" },
  { pattern: /\bneighbourhood\b/i, noun: "Quarter" },
  { pattern: /\bcatacomb\b/i, noun: "Catacombs", useThe: true },
  { pattern: /\bcathedral\b/i, noun: "Cathedral" },
  { pattern: /\bmonastery\b/i, noun: "Monastery" },
  { pattern: /\bsanitarium\b/i, noun: "Sanitarium" },
  { pattern: /\bmausoleum\b/i, noun: "Mausoleum" },
  { pattern: /\bobservatory\b/i, noun: "Observatory" },
  { pattern: /\barchive\b/i, noun: "Archive" },
  { pattern: /\barcology\b/i, noun: "Arcology" },
  { pattern: /\b(?:bazaar|concourse|plaza)\b/i, noun: "Plaza" },
  { pattern: /\bterraformer\b/i, noun: "Terraformer" },
  { pattern: /\bshipyard\b/i, noun: "Shipyard" },
  { pattern: /\bwaystation\b/i, noun: "Waystation" },
  { pattern: /\banchorage\b/i, noun: "Anchorage" },
  { pattern: /\bsaloon\b/i, noun: "Saloon", useThe: true },
  { pattern: /\bworkshop\b/i, noun: "Workshop" },
  { pattern: /\bfactory\b/i, noun: "Foundry" },
  { pattern: /\bcourtroom\b/i, noun: "Court" },
  { pattern: /\b(?:hospital|prison)\b/i, noun: "Complex" },
  { pattern: /\bsilo\b/i, noun: "Silo" },
  { pattern: /\bcaravan\b/i, noun: "Caravan" },
  { pattern: /\bfreighter\b/i, noun: "Freighter" },
  { pattern: /\bcavern\b/i, noun: "Cavern" },
  { pattern: /\bclaim\b/i, noun: "Claim" },
  { pattern: /\brig\b/i, noun: "Rig" },
  { pattern: /\branch\b/i, noun: "Ranch" },
  { pattern: /\b(?:canyon )?pass\b/i, noun: "Pass" },
  { pattern: /\b(?:coach road|border crossing)\b/i, noun: "Crossing" },
  {
    pattern: /\b(?:platform|campus|facility|base|zone|settlement)\b/i,
    noun: "Station",
  },
  { pattern: /\bcolony\b/i, noun: "Colony" },
  { pattern: /\bvault\b/i, noun: "Vault" },
  { pattern: /\bestate\b/i, noun: "Estate" },
  { pattern: /\bhaven\b/i, noun: "Haven" },
  { pattern: /\btunnels\b/i, noun: "Tunnels", useThe: true },
  { pattern: /\bport\b/i, noun: "Port" },
  { pattern: /\bvillage\b/i, noun: "Village" },
  { pattern: /\btown\b/i, noun: "Town" },
  { pattern: /\bcity\b/i, noun: "City" },
  { pattern: /\b(?:system|world)\b/i, noun: "Reach" },
];

const OVERFLOW_QUALIFIERS = [
  "North",
  "Lower",
  "Old",
  "Outer",
  "High",
  "Upper",
] as const;

function resolveSiteNoun(
  rawSeed: string,
  register: LocationRegister,
  index: number,
): { noun: string; useThe: boolean } {
  for (const rule of SITE_NOUN_PATTERNS) {
    if (rule.pattern.test(rawSeed)) {
      return { noun: rule.noun, useThe: Boolean(rule.useThe) };
    }
  }
  const noun = register.fallbackNouns[index % register.fallbackNouns.length]!;
  return { noun, useThe: false };
}

function formatName(prefix: string, noun: string, useThe: boolean): string {
  return useThe ? `The ${prefix} ${noun}` : `${prefix} ${noun}`;
}

function collidesWithUsed(candidate: string, usedNames: Set<string>): boolean {
  for (const existing of usedNames) {
    if (sameName(existing, candidate)) return true;
  }
  return false;
}

/**
 * Derive a natural, genre-appropriate proper-noun + site-noun place name
 * paired coherently with `rawSeed`, guaranteeing uniqueness against `usedNames`
 * (under `normName`/`sameName`) and `usedPrefixes`.
 */
export function buildLocalLocationName(
  rawSeed: string,
  genre: string,
  index: number,
  usedNames: Set<string>,
  usedPrefixes: Set<string>,
  rng: Rng = defaultRng,
): string {
  const canonicalGenre = adventureGenreKey(genre);
  const registerKey = GENRE_TO_REGISTER[canonicalGenre] ?? "fantasy";
  const register = LOCATION_REGISTERS[registerKey];
  const { noun, useThe } = resolveSiteNoun(rawSeed, register, index);

  const available = register.prefixes.filter((prefix) => {
    if (usedPrefixes.has(prefix.toLowerCase())) return false;
    const candidate = formatName(prefix, noun, useThe);
    return !collidesWithUsed(candidate, usedNames);
  });

  if (available.length > 0) {
    const prefix = pickFrom(available, rng);
    const candidate = formatName(prefix, noun, useThe);
    usedPrefixes.add(prefix.toLowerCase());
    usedNames.add(candidate);
    return candidate;
  }

  // Exhaustion fallback: pair a prefix with an era/directional qualifier,
  // preferring placements that avoid `sameName` containment collisions.
  const basePrefix = pickFrom(register.prefixes, rng);
  const orderedPrefixes = [
    basePrefix,
    ...register.prefixes.filter((p) => p !== basePrefix),
  ];

  for (const prefix of orderedPrefixes) {
    for (const qualifier of OVERFLOW_QUALIFIERS) {
      const qualified = formatName(`${prefix} ${qualifier}`, noun, useThe);
      if (!collidesWithUsed(qualified, usedNames)) {
        usedPrefixes.add(prefix.toLowerCase());
        usedNames.add(qualified);
        return qualified;
      }
    }
  }

  let n = 2;
  while (true) {
    const candidate = formatName(`${basePrefix}${n}`, noun, useThe);
    if (!collidesWithUsed(candidate, usedNames)) {
      usedNames.add(candidate);
      return candidate;
    }
    n += 1;
  }
}
