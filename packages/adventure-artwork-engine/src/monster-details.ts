import { isCreatureBearingCue } from "./creature-bearing";
import { CREATURE_KIND_WORDS, creatureKindOf } from "./creature-kinds";
import {
  CREATURE_ALIASES,
  CREATURE_SIZE_CUES,
  CREATURE_SPECIES_CUES,
} from "./creature-lexicon";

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
const ORDINARY_PART_RE =
  /(?:^|-)(?:eyes|ears|whiskers|claws|paws|tail)$|-(?:faces?|fingers|hands|lips|hair)$/;

/** Words that make an ordinary part unusual: how many, where, or what kind. */
const UNUSUAL_PART_RE =
  /(?:^|-)(?:many|multi|multiple|paired|extra|clustered|no|empty|stitched|stalk|stalked|compound|faceted|chest|belly|back|shoulder|palm|headed|tipped|prehensile|barbed|spiked|forked|split|finned|club|clubbed|stinger|segmented|scythe|sickle|blade|bladed|crab|metal|iron|bone|skeletal|stone|crystal|serpent|fish|crocodile|human|skull|animal|insect|mirror|masked|webbed|clawed|missing)-/;

/** What a creature wears. Worn things vary between creatures of one kind. */
const CLOTHING_RE =
  /-(?:garments?|robes?|rags|cloaks?|hems?|sleeves|shrouds?|hoods?|veils?|gowns?|clothes|clothing)$/;

/** Things standing near a creature, not part of it. */
const NEARBY_RE =
  /-(?:latch|latches|doors?|doorways?|thresholds?|windows?|taverns?|gravestones?|tombstones?|footprints|tracks)$/;

/** Sounds cannot be painted, so they never decide a match or reach a prompt. */
const SOUND_RE =
  /-(?:carols?|songs?|singing|chants?|chorus|harmony|melody|voices?|calls?|howls?|howling|cries|whispers?|hum|humming|growls?|roars?|clicks|tones)$/;
export const isSoundCue = (cue: string): boolean =>
  SOUND_RE.test(cue) && !isCreatureBearingCue(cue);

const PLACE_RE =
  /-(?:canopy|passes|marshes|woods|badlands|tundra|ruins|(?:road|path|pass|forest|jungle|mountain|peak|cliff|cave|cavern|tunnel|swamp|marsh|bog|desert|dune|plain|grassland|valley|river|lake|coast|coastline|shore|sewer)s?)$/;

function isOrdinaryPart(cue: string): boolean {
  return (
    ORDINARY_PART_RE.test(cue) &&
    !UNUSUAL_PART_RE.test(cue) &&
    !cue
      .split("-")
      .some(
        (word) =>
          NUMBER_WORDS.has(word) ||
          CREATURE_SPECIES_CUES.has(word) ||
          CREATURE_KIND_WORDS.has(word),
      )
  );
}

/** A cue about the look of a creature that does not define its kind. */
export const isAppearanceDetailCue = (cue: string): boolean =>
  isOrdinaryPart(cue) || CLOTHING_RE.test(cue);

/** A cue that describes a creature or where it lives without defining it. */
export const isMonsterDetailCue = (cue: string): boolean =>
  isAppearanceDetailCue(cue) ||
  NEARBY_RE.test(cue) ||
  PLACE_RE.test(cue) ||
  isSoundCue(cue);

/** Colour and general look, which vary between creatures of one kind. */
const LOOK_WORDS: ReadonlySet<string> = new Set(
  "black white grey gray brown red tawny golden silver pale dark amber russet cream gaunt lean ragged ghostly spectral".split(
    " ",
  ),
);

/** Nouns that say nothing about which animal it is. */
const GENERIC_NOUNS: ReadonlySet<string> = new Set([
  "predator",
  "hunter",
  "animal",
  "beast",
  "creature",
  "figures",
]);

/** One creature word in the singular, or undefined for any other word. */
function creatureNoun(word: string): string | undefined {
  const known = CREATURE_ALIASES.get(word) ?? word;
  return (
    creatureKindOf(word) ??
    (CREATURE_SPECIES_CUES.has(known) ? known : undefined)
  );
}

/** Stands in for a creature's own name in a group cue. */
const GROUP_NOUN = "figures";

/**
 * How many creatures a cue such as "three-human-sized-wraiths" shows.
 * Undefined for a body part count such as "three-heads-total".
 */
export function monsterGroupSize(cue: string): number | undefined {
  const words = cue.split("-");
  const count = NUMBER_WORDS.get(words[0]!) ?? 0;
  const last = words.at(-1)!;
  if (count < 2 || words.length < 2 || !last.endsWith("s")) return undefined;
  // "two-headed-dogs" counts heads, not dogs.
  if (/^(?:head|eye|arm|leg|limb|wing|tail|horn|neck|tusk)/.test(words[1]!)) {
    return undefined;
  }
  return last === GROUP_NOUN || creatureNoun(last) ? count : undefined;
}

/**
 * Keeps the count when a group cue ends in a name that must not be sent:
 * "three-gaunt-vexlings" becomes "three-gaunt-figures". Anything else is
 * undefined, so the whole cue is dropped.
 */
export function withoutGroupName(
  cue: string,
  isBlocked: (word: string) => boolean,
): string | undefined {
  const words = cue.split("-");
  if (!isBlocked(words.at(-1)!)) return undefined;
  const kept = [...words.filter((word) => !isBlocked(word)), GROUP_NOUN].join(
    "-",
  );
  return monsterGroupSize(kept) ? kept : undefined;
}

/**
 * The part of a cue that says which creature it is, without number, size or
 * look: "horse-sized-feline" and "giant-black-cat" are both "feline", and
 * "four-legged-predator" is "quadruped". Any other word is kept, so
 * "winged-cat" never equals "cat".
 */
export function monsterKind(cue: string): string {
  const grouped = monsterGroupSize(cue) !== undefined;
  const words = cue
    .replace(/^four-legged(?=-|$)/, "quadruped")
    .replace(/(?:^|-)[a-z]+-sized(?=-)/, "")
    .split("-")
    .slice(grouped ? 1 : 0)
    .filter(
      (word) => word && !CREATURE_SIZE_CUES.has(word) && !LOOK_WORDS.has(word),
    )
    .map((word) => creatureNoun(word) ?? word);
  if (words.length > 1 && GENERIC_NOUNS.has(words.at(-1)!)) words.pop();
  return words.join("-") || cue;
}

/** Whether a cue names an actual kind, unlike "four-legged-predator". */
export function namesKind(cue: string): boolean {
  const kind = monsterKind(cue);
  return kind !== "quadruped" && !GENERIC_NOUNS.has(kind);
}

/** Whether a cue names a kind from the shared list, such as "giant-black-cat". */
export const namesCommonKind = (cue: string): boolean =>
  creatureNoun(monsterKind(cue).split("-").at(-1)!) !== undefined;
