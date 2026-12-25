/** Common names for kinds of creature. They are never a person's name, and two
 * phrases naming the same kind describe the same creature. */
const KIND_NAMES =
  "wraith spirit ghoul spectre specter revenant wight banshee shade phantom poltergeist lich mummy vampire ghast hag witch harpy siren gargoyle goblin ogre treant dryad nymph satyr centaur minotaur griffin manticore basilisk unicorn kraken imp elemental sprite fairy werewolf feline canine equine avian simian cat dog hound horse bird ape lion tiger panther fox deer stag elk goat ram bull ox owl raven crow eagle hawk toad frog crab squid octopus beetle wasp moth centipede eel shark otter badger weasel hare rabbit mouse hyena jackal crocodile turtle tortoise whale seal walrus elephant camel moose bison monkey gorilla vulture heron swan goose mantis ant bee slug snail leech jellyfish lobster salamander".split(
    " ",
  );

const SYNONYMS: Readonly<Record<string, string>> = {
  cat: "feline",
  dog: "canine",
  hound: "canine",
  horse: "equine",
  bird: "avian",
  ape: "simian",
  specter: "spectre",
};

const IRREGULAR_PLURALS: Readonly<Record<string, string>> = {
  harpy: "harpies",
  mummy: "mummies",
  fairy: "fairies",
  witch: "witches",
  lich: "liches",
  fox: "foxes",
  ox: "oxen",
  werewolf: "werewolves",
  octopus: "octopuses",
  mouse: "mice",
  goose: "geese",
  mantis: "mantises",
};

const KIND_BY_WORD: ReadonlyMap<string, string> = new Map(
  KIND_NAMES.flatMap((name) => {
    const kind = SYNONYMS[name] ?? name;
    return [
      [name, kind],
      [IRREGULAR_PLURALS[name] ?? `${name}s`, kind],
    ] as const;
  }),
);

export const CREATURE_KIND_WORDS: ReadonlySet<string> = new Set(
  KIND_BY_WORD.keys(),
);

/** "cats" and "feline" are both "feline"; undefined for any other word. */
export const creatureKindOf = (word: string): string | undefined =>
  KIND_BY_WORD.get(word);
