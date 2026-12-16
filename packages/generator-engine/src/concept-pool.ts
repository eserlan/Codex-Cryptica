import {
  CONCEPT_DIMENSIONS,
  type ConceptDimension,
  type ConceptEntry,
  type GenreFamily,
} from "./concept-catalogue";

const OPTIMISTIC_GENRE = "Optimistic Exploration Sci-Fi";
const HOPEFUL_TONE = "Hopeful";

const GENRE_FAMILY = new Map<string, GenreFamily>([
  ["Classic Fantasy", "pre-industrial"],
  ["Pirate", "pre-industrial"],
  ["Western / Frontier", "pre-industrial"],
  ["Steampunk", "pre-industrial"],
  ["Gothic Horror", "gothic"],
  ["Vampire / Urban Noir", "gothic"],
  ["Vampire / Gothic Noir", "gothic"],
  ["Cosmic Horror", "gothic"],
  ["Modern Conspiracy", "modern"],
  ["Superhero / Comic Book", "modern"],
  ["Cyberpunk / Corporate", "modern"],
  ["Sci-Fi / Space Opera", "space"],
  ["Space Opera Resistance", "space"],
  [OPTIMISTIC_GENRE, "space"],
  ["Space Western", "space"],
  ["Lancer", "space"],
  ["Post-Apocalyptic", "post-apocalyptic"],
]);

/** The genre family for a known genre, or undefined for a custom one. */
export function genreFamily(genre: string): GenreFamily | undefined {
  return GENRE_FAMILY.get(genre);
}

/** Entries of one dimension that may be drawn for this genre and tone. */
export function conceptPool(
  dimension: ConceptDimension,
  genre: string,
  tone: string,
): ConceptEntry[] {
  const family = genreFamily(genre);
  const darkBlocked = tone === HOPEFUL_TONE || genre === OPTIMISTIC_GENRE;
  return CONCEPT_DIMENSIONS[dimension].filter((item) => {
    if (item.dark && darkBlocked) return false;
    if (!item.families?.length) return true;
    return family !== undefined && item.families.includes(family);
  });
}
