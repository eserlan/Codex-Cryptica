import { CREATURE_SIZE_CUES, CREATURE_SPECIES_CUES } from "./creature-lexicon";

export const NUMBER_WORDS: ReadonlyMap<string, number> = new Map([
  ["zero", 0],
  ["one", 1],
  ["single", 1],
  ["sole", 1],
  ["two", 2],
  ["twin", 2],
  ["dual", 2],
  ["double", 2],
  ["three", 3],
  ["triple", 3],
  ["tri", 3],
  ["four", 4],
  ["quad", 4],
  ["quadruple", 4],
  ["five", 5],
  ["six", 6],
  ["seven", 7],
  ["eight", 8],
  ["nine", 9],
  ["ten", 10],
  ["twelve", 12],
]);

/** Body parts most animals have. Their colour or shape helps rank pictures,
 * but a different one does not make a different creature. */
const ORDINARY_PART_RE = /(?:^|-)(?:eyes|ears|whiskers|claws|paws|tail)$/;

/** Words that make an ordinary part unusual: how many, where, or what kind. */
const UNUSUAL_PART_RE =
  /(?:^|-)(?:many|multi|multiple|paired|extra|clustered|no|missing|empty|stitched|stalk|stalked|compound|faceted|chest|belly|back|shoulder|palm|headed|tipped|prehensile|barbed|spiked|forked|split|finned|club|clubbed|stinger|segmented|scythe|sickle|blade|bladed|crab|metal|iron|bone|skeletal|stone|crystal|serpent|fish|crocodile|human)-/;

const PLACE_RE =
  /-(?:canopy|passes|marshes|woods|badlands|tundra|ruins|(?:road|path|pass|forest|jungle|mountain|peak|cliff|cave|cavern|tunnel|swamp|marsh|bog|desert|dune|plain|grassland|valley|river|lake|coast|coastline|shore|sewer)s?)$/;

function isOrdinaryPart(cue: string): boolean {
  return (
    ORDINARY_PART_RE.test(cue) &&
    !UNUSUAL_PART_RE.test(cue) &&
    !cue
      .split("-")
      .some((word) => NUMBER_WORDS.has(word) || CREATURE_SPECIES_CUES.has(word))
  );
}

/** A cue that describes a creature or where it lives without defining it. */
export function isMonsterDetailCue(cue: string): boolean {
  return isOrdinaryPart(cue) || PLACE_RE.test(cue);
}

const COLOUR_WORDS: ReadonlySet<string> = new Set(
  "black white grey gray brown red tawny golden silver pale dark amber russet cream".split(
    " ",
  ),
);

const KIND_SYNONYMS: ReadonlyMap<string, string> = new Map([
  ["cat", "feline"],
  ["dog", "canine"],
  ["hound", "canine"],
  ["horse", "equine"],
  ["bird", "avian"],
  ["ape", "simian"],
]);

/** Nouns that say nothing about which animal it is. */
const GENERIC_NOUNS: ReadonlySet<string> = new Set([
  "predator",
  "hunter",
  "animal",
  "beast",
  "creature",
]);

/**
 * The part of a cue that says which creature it is, without size or colour:
 * "horse-sized-feline" and "giant-black-cat" are both "feline", and
 * "four-legged-predator" is "quadruped". Any other word is kept, so
 * "winged-cat" never equals "cat".
 */
export function monsterKind(cue: string): string {
  const words = cue
    .replace(/^four-legged(?=-|$)/, "quadruped")
    .replace(/(?:^|-)[a-z]+-sized(?=-)/, "")
    .split("-")
    .filter(
      (word) =>
        word && !CREATURE_SIZE_CUES.has(word) && !COLOUR_WORDS.has(word),
    )
    .map((word) => KIND_SYNONYMS.get(word) ?? word);
  if (words.length > 1 && GENERIC_NOUNS.has(words.at(-1)!)) words.pop();
  return words.join("-") || cue;
}
