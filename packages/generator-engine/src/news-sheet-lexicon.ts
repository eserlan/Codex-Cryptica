import { INHABITANT_NAMES_BY_GENRE } from "./public-settlement-inhabitant-names";
import { pickRandomItems, type Rng } from "./random-utils";

/**
 * Genre vocabulary for the non-AI news sheet (#6711). Incident templates are
 * written once and take their places, institutions and trades from here.
 *
 * Unless noted, a term is singular and reads correctly after "the".
 */
export interface NewsLexicon {
  /** A named route everyone uses. */
  crossing: string;
  /** Full phrase, with its article, that reads after "by". */
  detour: string;
  authority: string;
  watch: string;
  inspectors: string;
  /** Regular plural (adds "s"); used without "the". */
  trader: string;
  /** Plural. */
  vehicles: string;
  store: string;
  /** Uncountable stock kept in the store. */
  goods: string;
  /** Uncountable everyday necessity; differs from `goods`. */
  staple: string;
  /** Job title, without an article. */
  worker: string;
  /** Where the worker is employed. */
  post: string;
  /** Full phrase, with its article. */
  venue: string;
}

function lexicon(
  crossing: string,
  detour: string,
  [authority, watch, inspectors]: [string, string, string],
  [trader, vehicles]: [string, string],
  [store, goods, staple]: [string, string, string],
  [worker, post, venue]: [string, string, string],
): NewsLexicon {
  return {
    crossing,
    detour,
    authority,
    watch,
    inspectors,
    trader,
    vehicles,
    store,
    goods,
    staple,
    worker,
    post,
    venue,
  };
}

const FANTASY = lexicon(
  "North Bridge",
  "the old ford",
  ["town council", "town watch", "masons' guild"],
  ["wool merchant", "wagons"],
  ["guild warehouse", "lamp oil", "flour"],
  ["toll clerk", "toll house", "the Lantern tavern"],
);

export const NEWS_LEXICON_BY_GENRE: Record<string, NewsLexicon> = {
  Fantasy: FANTASY,
  "Dark Fantasy": lexicon(
    "Gallows Bridge",
    "the marsh road",
    ["burghers' council", "night watch", "masons' lodge"],
    ["candle maker", "carts"],
    ["tithe barn", "tallow", "salt"],
    ["parish clerk", "burial office", "the Black Ewe inn"],
  ),
  Pirate: lexicon(
    "Long Quay",
    "the shingle beach",
    ["harbour council", "harbour guard", "shipwrights' guild"],
    ["spice trader", "cargo boats"],
    ["customs shed", "gunpowder", "fresh water"],
    ["tally clerk", "customs house", "the Drowned Bell"],
  ),
  Cyberpunk: lexicon(
    "Kestrel Overpass",
    "the flood tunnels",
    ["district administration", "contract police office", "transit utility"],
    ["parts dealer", "delivery rigs"],
    ["freight depot", "coolant", "clean water"],
    ["data clerk", "permit office", "the Blue Socket noodle bar"],
  ),
  "Sci-Fi": lexicon(
    "East Docking Spar",
    "the maintenance ring",
    ["station council", "station security office", "engineering section"],
    ["freight broker", "shuttles"],
    ["cargo bay", "reactor coolant", "filtered water"],
    ["traffic controller", "docking office", "the Airlock canteen"],
  ),
  Modern: lexicon(
    "Mill Street Bridge",
    "the ring road",
    ["city council", "police department", "highways department"],
    ["market trader", "delivery vans"],
    ["council depot", "road salt", "heating oil"],
    ["planning officer", "records office", "the Corner Café"],
  ),
  Horror: lexicon(
    "Chapel Bridge",
    "the quarry lane",
    ["parish council", "sheriff's office", "county surveyor's office"],
    ["shopkeeper", "cars"],
    ["feed store", "lamp fuel", "firewood"],
    ["school caretaker", "village school", "the Station Tearoom"],
  ),
  Vampire: lexicon(
    "Canal Street Bridge",
    "the old tram tunnel",
    ["steward's office", "sheriff's office", "wardens' office"],
    ["gallery owner", "courier cars"],
    ["private clinic", "donated plasma", "clinic stock"],
    ["night archivist", "court archive", "the Velvet Hour club"],
  ),
  "Cosmic Horror": lexicon(
    "Harbour Causeway",
    "the cliff path",
    ["harbour board", "coastguard station", "county surveyor's office"],
    ["fish merchant", "lorries"],
    ["ice house", "preserving salt", "lamp paraffin"],
    ["tide recorder", "observatory", "the Whaler's Rest"],
  ),
  "Post-Apocalyptic": lexicon(
    "Overpass Gate",
    "the dry riverbed",
    ["settlement council", "wall guard", "salvage crew"],
    ["scrap trader", "carts"],
    ["supply bunker", "fuel", "clean water"],
    ["ration clerk", "ration office", "the Bus Shelter bar"],
  ),
  Western: lexicon(
    "Canyon Trestle",
    "the wash trail",
    ["town council", "marshal's office", "railroad survey office"],
    ["cattle buyer", "freight wagons"],
    ["freight shed", "blasting powder", "feed grain"],
    ["telegraph clerk", "telegraph office", "the Silver Spur saloon"],
  ),
  Steampunk: lexicon(
    "Meridian Viaduct",
    "the canal towpath",
    ["board of works", "constabulary", "engineers' institute"],
    ["clock maker", "steam drays"],
    ["dirigible shed", "lifting gas", "boiler coal"],
    ["patent clerk", "patent office", "the Brass Kettle tearoom"],
  ),
  Lancer: lexicon(
    "Northern Causeway",
    "the survey track",
    ["colonial administration", "militia post", "engineering corps"],
    ["supply contractor", "haulers"],
    ["printer depot", "printer feedstock", "filtered water"],
    ["comms technician", "relay station", "the Hangar Six mess"],
  ),
  "Space Opera Resistance": lexicon(
    "Landing Bridge",
    "the scrapyard tunnels",
    ["sector administration", "garrison command", "port engineers' office"],
    ["scrap dealer", "cargo speeders"],
    ["customs vault", "starship fuel", "ration paste"],
    ["dock registrar", "landing office", "the Broken Moon cantina"],
  ),
  "Optimistic Exploration Sci-Fi": lexicon(
    "Promenade Concourse",
    "the service lifts",
    ["station council", "station security office", "engineering team"],
    ["import merchant", "cargo pods"],
    ["science annex", "sample preservative", "replacement filters"],
    ["survey cartographer", "survey office", "the Long View café"],
  ),
};

export function newsLexicon(genre: string): NewsLexicon {
  return NEWS_LEXICON_BY_GENRE[genre] ?? FANTASY;
}

const SURNAMES = [
  "Tolliver",
  "Penrose",
  "Marsh",
  "Okafor",
  "Lindqvist",
  "Brandt",
  "Sorrel",
  "Hadley",
  "Pike",
  "Ferreira",
];

/** Ten distinct people, so nobody in an issue shares a name by accident. */
export function newsPeople(genre: string, rng: Rng): string[] {
  const firstNames =
    INHABITANT_NAMES_BY_GENRE[genre === "Lancer" ? "Sci-Fi" : genre] ??
    INHABITANT_NAMES_BY_GENRE.Fantasy;
  const surnames = pickRandomItems(SURNAMES, SURNAMES.length, rng);
  return pickRandomItems(firstNames, surnames.length, rng).map(
    (name, i) => `${name} ${surnames[i]}`,
  );
}
