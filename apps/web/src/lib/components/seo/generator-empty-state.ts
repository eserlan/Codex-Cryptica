/**
 * Generator-specific copy for the output pane's first render, before anything
 * has been generated. Keyed by canonical slug so it resolves synchronously
 * during SSR. The icon comes from the generator catalogue, never a second list.
 * Each line describes what the tool documents it produces, not sample data.
 */
import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";

export type GeneratorEmptyState = {
  heading: string;
  description: string;
  icon: string;
};

type EmptyCopy = { heading: string; description: string };

export const GENERATOR_EMPTY_COPY: Record<string, EmptyCopy> = {
  "dnd-npc": {
    heading: "Give the party someone worth talking to",
    description:
      "Create a fantasy NPC with a personality, a secret, a faction tie and a reason to get involved.",
  },
  npc: {
    heading: "Who will your players meet next?",
    description:
      "Prepare a quick Table Card or a detailed character dossier with motives, relationships and secrets to bring into play.",
  },
  personality: {
    heading: "Know how your character will react",
    description:
      "Find what drives them, where their virtues become flaws, how they speak and what they do under pressure.",
  },
  "origin-generator": {
    heading: "Every hero has unfinished business",
    description:
      "Create the event that made a hero, what the public believes and a consequence that follows them into play.",
  },
  "bbeg-generator": {
    heading: "Give your players a villain worth opposing",
    description:
      "Develop an antagonist with a goal, lieutenants, an escalating plan and weaknesses the party can discover and exploit.",
  },
  names: {
    heading: "Find a name that belongs in your world",
    description:
      "Roll names for characters, places, factions or items, or generate a shortlist with notes on their style and meaning.",
  },
  "fantasy-names": {
    heading: "Find names that sound like your world",
    description:
      "Roll fantasy names in a chosen cultural style, pin your favourites or generate names with notes for a more consistent setting.",
  },
  faction: {
    heading: "Give your world competing powers",
    description:
      "Build an organisation with an agenda, resources, representatives and rivals the party can bargain with, oppose or depend on.",
  },
  "faction-roster": {
    heading: "Meet the people behind the faction",
    description:
      "Turn an organisation into three to six named members with duties, personal motives, loyalties and connections to one another.",
  },
  "secret-society": {
    heading: "What happens behind closed doors?",
    description:
      "Create a hidden order with beliefs, rituals, a public face and a secret the party has a reason to uncover.",
  },
  business: {
    heading: "Build a business the party can deal with",
    description:
      "Create an enterprise with owners or staff, suppliers, rivals and a pressure that could disrupt trade or put the party's livelihood at risk.",
  },
  "dark-fantasy-faction": {
    heading: "Who holds power when the world is cruel?",
    description:
      "Create a fallen order, cursed house or desperate institution with resources people need, a troubling agenda and a conflict the party can influence.",
  },
  "urban-fantasy-faction": {
    heading: "Who controls the city behind the city?",
    description:
      "Build a supernatural faction with a foothold in everyday institutions, hidden operations, rivals and people the party can approach.",
  },
  "vampire-clan": {
    heading: "Who rules the night?",
    description:
      "Create a vampire clan with feeding habits, weaknesses, a public face and dark ambitions that draw the party into its affairs.",
  },
  "nomad-clan": {
    heading: "Who owns the road ahead?",
    description:
      "Build a cyberpunk convoy with territory, road codes, clan tensions and enemies that give the crew a reason to ride or negotiate.",
  },
  "pantheon-generator": {
    heading: "Shape the gods that shape your world",
    description:
      "Build a pantheon of distinct deities with alliances, rivalries and divine conflicts that matter to their mortal followers.",
  },
  "god-generator": {
    heading: "Give mortals a power to believe in",
    description:
      "Create a deity or spirit with domains, symbols, worshippers, rituals and taboos that shape everyday choices.",
  },
  holiday: {
    heading: "Give your calendar days worth remembering",
    description:
      "Create a festival, memorial or calendar of observances with origins, traditions and tensions the party can encounter.",
  },
  constellation: {
    heading: "What stories do people read in the stars?",
    description:
      "Create a star pattern with an origin myth, seasonal visibility, practical uses and a cultural meaning that can become an adventure hook.",
  },
  "language-generator": {
    heading: "Give your world a language of its own",
    description:
      "Build a fictional language profile with sounds, naming rules, example names and a glossary for greetings, signs and clues.",
  },
  "magic-system": {
    heading: "Decide what magic means in your world",
    description:
      "Design a hard, soft or hybrid magic tradition with a source, capabilities, failure behaviour and consequences for the society using it.",
  },
  settlement: {
    heading: "Create a place your players can return to",
    description:
      "Build a town, district or outpost with daily life, named places, inhabitants and a tension that gives the party something to do.",
  },
  tavern: {
    heading: "What is waiting inside the tavern?",
    description:
      "Create an inn with a memorable owner, regular patrons, rumours and hidden trouble that can turn a quiet drink into an adventure.",
  },
  "social-hub": {
    heading: "Give the party a place to meet and regroup",
    description:
      "Create a bar, cantina or other gathering place with an operator, regulars, rumours and a problem beneath its everyday life.",
  },
  "dungeon-generator": {
    heading: "What lies beyond the entrance?",
    description:
      "Build a delve with connected sectors, rival occupants, threats and secrets, with opportunities to explore, negotiate or bypass danger.",
  },
  "point-crawl": {
    heading: "Give the journey more than one route",
    description:
      "Connect locations through branching paths, risky crossings, hidden shortcuts and locked routes to create meaningful travel choices.",
  },
  "ship-generator": {
    heading: "Give your crew a vessel with a story",
    description:
      "Create a ship with a role, crew, mission, current problem and secret that can shape its next voyage.",
  },
  kingdom: {
    heading: "Build a kingdom worth exploring",
    description:
      "Create a fantasy realm with a ruler, geography, competing factions and a conflict that reaches the places your party visits.",
  },
  nation: {
    heading: "Who really holds power in this nation?",
    description:
      "Build a state with a government, rival power blocs, a centre of authority and a crisis that gives the party political choices.",
  },
  world: {
    heading: "Give your crew a world to land on",
    description:
      "Create a planet, moon or artificial world with a distinctive environment, society, notable locations and conflicts to explore.",
  },
  "star-system": {
    heading: "Your next star system starts here",
    description:
      "Create interconnected worlds, competing factions, trade routes and conflicts ready for your sci-fi campaign.",
  },
  "alien-race": {
    heading: "Imagine a species that isn't just human",
    description:
      "Build an alien species whose biology, senses and homeworld shape its culture, technology and encounters with outsiders.",
  },
  creature: {
    heading: "What signs will the party notice first?",
    description:
      "Create a creature with an ecological role, telltale signs, behaviour, tactics and weaknesses the party can learn to use.",
  },
  "adventure-generator": {
    heading: "Give your players a situation they can change",
    description:
      "Develop an adventure concept with locations, opposition, clues, time pressure and outcomes that depend on the party's choices.",
  },
  "one-shot-adventure-generator": {
    heading: "Prepare a complete adventure for one session",
    description:
      "Build a timed one-shot with scenes, NPCs, clues, alternative endings and a GM cheat sheet to help you run it tonight.",
  },
  quest: {
    heading: "Give the party a reason to get involved",
    description:
      "Create a quest hook with a location, key NPC, threat, hidden complication and reward to build your next session around.",
  },
  "mystery-investigation": {
    heading: "Create a mystery your players can actually solve",
    description:
      "Build a case with a fixed truth, suspects, testable clues, independent leads and pressure that moves the investigation forward.",
  },
  heist: {
    heading: "Give the crew a score worth planning",
    description:
      "Create a prize with a catch, casing intel, layered security, an escalating alarm and getaway options that change as the plan goes wrong.",
  },
  "council-vote": {
    heading: "The vote is coming. Who can be persuaded?",
    description:
      "Create a council of named voters with different agendas, alliances and demands, plus a deadline and voting rule for the party to work around.",
  },
  rumour: {
    heading: "What are people whispering about?",
    description:
      "Prepare six local rumours with sources, concrete leads and GM-only truths the party can investigate or misunderstand.",
  },
  "news-sheet-generator": {
    heading: "Let the world speak through its headlines",
    description:
      "Create an in-world news sheet with articles, rumours, classifieds and propaganda, plus GM-only truths and adventure hooks.",
  },
  encounter: {
    heading: "Make the next encounter a situation, not a stat block",
    description:
      "Create a scene with participants, an environment, alternative approaches, a complication and consequences for the party's choices.",
  },
  puzzle: {
    heading: "Give the whole party something to solve",
    description:
      "Create an obstacle with layered clues, alternative approaches and consequences that keep the adventure moving.",
  },
  "plot-twist-generator": {
    heading: "Change what the party thinks it knows",
    description:
      "Develop a twist that respects established facts, offers fair foreshadowing and creates new choices instead of forcing an outcome.",
  },
  "villain-scheme-generator": {
    heading: "What happens if the heroes do nothing?",
    description:
      "Build a superhero villain's scheme with an objective, resources, discoverable stages and consequences the heroes can try to prevent.",
  },
  "comic-book-event-generator": {
    heading: "Give your heroes a crisis that changes their world",
    description:
      "Create a crossover-scale superhero event with escalating threats, opportunities to intervene and lasting consequences.",
  },
  "magic-item": {
    heading: "Give the party a treasure with a history",
    description:
      "Create a lasting magical weapon, ring or other possession with a distinctive appearance, magical property and lore.",
  },
  "minor-magic-item": {
    heading: "Give the party one more way to solve a problem",
    description:
      "Create a limited-use charm, potion or disposable tool with a useful effect, an activation rule and a quirk.",
  },
  "artifact-generator": {
    heading: "Create a relic worth an entire adventure",
    description:
      "Design an artefact with tiered powers, a meaningful cost, factions pursuing it and conditions for its destruction.",
  },
  item: {
    heading: "Make the next piece of loot memorable",
    description:
      "Draft a weapon, piece of equipment or curio with a distinctive appearance, property and history to fit your campaign.",
  },
  tome: {
    heading: "What knowledge should have stayed buried?",
    description:
      "Create a forbidden book, grimoire or research log with readable excerpts, hidden truths, a custodian and risks of study.",
  },
};

export const RANDOM_EMPTY_STATE: GeneratorEmptyState = {
  heading: "Not sure what your world needs next?",
  description:
    "Let Surprise Me choose a generator and its inputs, then explore an unexpected idea for your campaign.",
  icon: "icon-[lucide--dices]",
};

/** For genuine non-catalogue consumers (tools that embed the generator layout). */
export const FALLBACK_EMPTY_STATE: GeneratorEmptyState = {
  heading: "Your next idea starts here",
  description:
    "Choose your options and generate a draft to develop for your campaign.",
  icon: "icon-[lucide--sparkles]",
};

const ICON_BY_SLUG = new Map<string, string>(
  GENERATOR_CATALOGUE.map((entry) => [entry.slug, entry.icon]),
);

/** Resolves the empty state for a canonical slug; unknown slugs get the neutral fallback. */
export function resolveGeneratorEmptyState(
  slug: string | undefined,
): GeneratorEmptyState {
  if (slug === "random") return RANDOM_EMPTY_STATE;
  const copy = slug ? GENERATOR_EMPTY_COPY[slug] : undefined;
  const icon = slug ? ICON_BY_SLUG.get(slug) : undefined;
  if (!copy || !icon) return FALLBACK_EMPTY_STATE;
  return { ...copy, icon };
}
