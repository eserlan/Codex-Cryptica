import { CREATURE_SIZE_CUES, CREATURE_SPECIES_CUES } from "./creature-lexicon";

/** Body parts most animals have. Their colour or shape helps rank pictures,
 * but a different one does not make a different creature. */
const ORDINARY_PART_RE = /(?:^|-)(?:eyes|ears|whiskers|claws|paws|tail)$/;

/** Words that make an ordinary part unusual: how many, where, or what kind. */
const UNUSUAL_PART_WORDS: ReadonlySet<string> = new Set([
  ..."one single sole two twin dual double three triple four quad five six seven eight nine ten twelve many multi multiple paired extra clustered".split(
    " ",
  ),
  ..."no missing absent empty stitched stalk stalked compound faceted mounted chest belly back shoulder palm".split(
    " ",
  ),
  ..."headed tipped prehensile barbed spiked spiny forked split finned clubbed club stinger stinging segmented scythe sickle blade bladed crab pincer mechanical metal iron bone skeletal stone crystal serpent fish crocodile human humanoid".split(
    " ",
  ),
]);

const PLACE_RE =
  /-(?:road|roads|path|paths|pass|passes|canopy|forest|forests|woods|woodland|jungle|mountain|mountains|peaks|cliffs|caves|cavern|caverns|tunnels|swamp|swamps|marsh|marshes|bog|bogs|desert|deserts|dunes|badlands|tundra|plains|grassland|grasslands|valley|valleys|river|rivers|lake|lakes|coast|coastline|shore|shores|ruins|sewers)$/;

function isOrdinaryPart(cue: string): boolean {
  return (
    ORDINARY_PART_RE.test(cue) &&
    !cue
      .split("-")
      .some(
        (word) =>
          UNUSUAL_PART_WORDS.has(word) || CREATURE_SPECIES_CUES.has(word),
      )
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
