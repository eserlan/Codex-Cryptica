/**
 * Shared writing rules for generated adventures (#6081): prose a GM can run
 * at the table rather than a strategy brief.
 */

import { NPC_MOTIVATIONS } from "../public-adventure-constants";
import { defaultRng, pickRandomItems, type Rng } from "../random-utils";

/** Number of candidate villain drivers drawn per adventure (#6217). */
export const VILLAIN_DRIVER_COUNT = 3;

/** Draw three distinct candidate villain drivers from NPC_MOTIVATIONS (#6217). */
export function drawVillainDrivers(rng: Rng = defaultRng): string[] {
  return pickRandomItems(NPC_MOTIVATIONS, VILLAIN_DRIVER_COUNT, rng);
}

/**
 * Format drawn candidate villain drivers for Stage 1 and one-pass prompts (#6217).
 * Returns an empty string when no drivers were drawn.
 */
export function villainDriversLine(drivers: readonly string[]): string {
  if (drivers.length === 0) return "";
  return `Only when a person or faction leads the threat, consider these candidate villain drivers (pick one or blend them only when writing "villainMotive"; if the user's GIVEN SITUATION already gives the villain a reason, that reason wins and ignore these): ${drivers.join(", ")}. A villain need not be sympathetic — greedy, cruel and monstrous motives remain valid. For a non-person threat (a flood, beast or machine), leave "villainMotive" empty or omit it.`;
}

/** Most times one distinctive word may appear across a whole adventure. */
export const MAX_KEY_TERM_USES = 4;

/** What a threat's text must give the GM, so it can be run in the moment. */
export const THREAT_DETAIL_RULE =
  "at least one detail a GM can run: how many, what it looks like, or what it does first";

/** Read-aloud cold open: addressed to the players, nothing GM-only. */
export const COLD_OPEN_RULE =
  "read-aloud text for the players: second person ('you'), present tense, only what the players can see, hear and feel. No GM-only facts and no names the players have not met yet; those belong in 'initialSituation', the GM's note";

/** A clock the GM can run: counted, not vague. */
export const CLOCK_UNITS_RULE =
  "Give every clock or deadline a count or duration the GM can track, such as 'six hours', 'three stages' or 'before dawn'. Never just 'each stage' or 'soon'";

/**
 * Staged runs only: travel times come from the structure's link costs, which
 * code renders as the Routes table, so the prose never states its own.
 */
export const NO_TRAVEL_TIMES_RULE =
  "Do not say how long a journey between two places takes, in hours, days or any other unit; the routes and their travel times are added from the map";

/** Places are named like places; what they look like goes in the text. */
export const PLACE_NAME_RULE =
  'Give every place a proper name, such as "Saint Orlen\'s Shrine" or "Kettle Gate", never a description such as "Murdered Priest\'s Forest Shrine" or "Cracked Mountain Border Keep". Put the description in the text, and use the short name every time';

/** The hidden truth is told once; everything else points at it. */
export const ONE_HOME_RULE =
  'State the hidden truth in full once, in hiddenTruth. In the GM note, faction secrets, clues and NPC entries refer to it in a few words ("the forged prophecy") instead of retelling it';

/** A dilemma is told once, where it is set (#6149). */
export const DILEMMA_HOME_RULE =
  'State each dilemma in full once, in the "dilemma" of the place or person where it is set. Discoveries, beats, complications, the midpoint and the climax name it in a few words ("the heir\'s choice") instead of retelling both sides';

/** One name for the clock, and what each step does (#6149). */
export const CLOCK_NAME_RULE =
  "Give the clock one name that belongs to this premise, and use that name every time: no other word for it, and never the same word for something else. Say what each step does and what happens when it runs out. No step is something the opening already shows as done";

/** Whoever reacts at the midpoint can know what triggered it (#6149). */
export const OBSERVABLE_TURN_RULE =
  'Whoever reacts at the midpoint must have a way to know what set it off: they see it, someone tells them, or it happens in public. Never "when the party learns X, the villain acts"';

/** Pronouns do not drift between sections (#6149). */
export const PRONOUN_RULE =
  "Give each person one set of pronouns and keep it in every section";

/** The villain opposes the party's objective, not just their presence (#6211). */
export const VILLAIN_OPPOSITION_RULE =
  "When the threat is led by a person or faction, give the villain something specific to lose if the party succeeds. If both need the same act, state how the villain's version differs (who controls it, who pays, and what happens afterwards)";

/** Give the villain a motive before opening/objective, carried as a move, clue and optional climax option (#6217). */
export const VILLAIN_MOTIVE_RULE =
  'When the threat is a person or faction, establish a one-sentence GM-only "villainMotive" in their own terms before writing the opening and objective, letting it drive a specific villain tactic/move, one reworded existing clue (no extra discoveries), and an optional climax option (bargain, doubt or follower split) where it fits; greedy, cruel and monstrous motives remain valid, never add a motive section or read-aloud reveal, and leave it empty or omitted for a flood, beast or machine';

/** The midpoint trigger must not already be happening in the opening (#6233). */
export const MIDPOINT_NOT_YET_RULE =
  'The midpoint trigger must be something that has not happened, and is not happening, in "coldOpen" or "initialSituation". If the opening already shows that action or state, pick a later trigger';

/** An NPC's active tactic must not give away the midpoint or hidden truth (#6233). */
export const TACTIC_NO_SPOILER_RULE =
  'An NPC\'s "tactic" must not state "hiddenTruth" or what causes "midpointTurn". Put that knowledge in "secret"; the "tactic" may only hint at it or act around it';

/** A character's secret gives their personal stake, not a copy of a clue (#6274). */
export const SECRET_NOT_CLUE_RULE =
  'Write each NPC\'s "secret" in the third person, as a note to the GM about what that person did, wants or fears ("Sold the map and fears being found out", never "I sold the map"). Never write it as a neutral fact that copies a clue word for word';

/** The party has a reason to set off a midpoint that is their own act (#6243). */
export const MIDPOINT_REASON_RULE =
  "When the midpoint is something the party does, give them a reason to do it: a gain they can see beforehand, such as proof someone needs, an ally won or a person saved. It must still be worth doing if they are warned of the risk";

/** The climax still has something to win (#6309). */
export const MIDPOINT_NOT_GOAL_RULE =
  "The midpoint may bring the party closer to the primary objective but never completes it, and never does in public what the final scene asks for again: if the objective is two leaders agreeing on terms, they do not both agree at the midpoint. Something the objective needs is still missing afterwards, and the text says what";

/** Following a clue is never what gets the party punished (#6310). */
export const CLUE_NO_FALSE_SAFETY_RULE =
  "A clue, secret or leverage may warn what the midpoint act sets off, but never says that the act is safe or that it prevents the very thing it causes. If the signal starts a stampede, no clue says the signal calms the herd";

/** An event-driven clock has a cause the GM can see (#6311). */
export const CLOCK_MOVER_RULE =
  'If events and not time move the clock, name what moves it one step: something the party does or fails to do, such as a broken promise or a failed rescue. A step is not its own cause ("each rider who arrives adds one"). Riders, ships or anything else on its way runs on time';

/** Any route opened or used by a turn, beat or clue must fit the map and clock (#6301). */
export const TURN_ROUTE_RULE =
  "Any route a midpoint turn, act or clue opens or sends the party along must exist on the map, leave time to reach the climax before the clock runs out, and never offer a hidden or gated detour slower than an already open way to the goal";

/** The opening happens where the party starts, never where it ends (#6327). */
export const OPENING_PLACE_RULE =
  "The cold open happens at the place where the party starts, never at the place where the objective is completed, unless the GIVEN SITUATION starts them there. The final place may be seen from afar or be where they are heading";

/** The midpoint needs no place the map lacks (#6327). */
export const TURN_PLACE_RULE =
  'The midpoint turn never depends on a place that is not a key location, named or not ("crossing the old causeway"). Say what the party does and what changes, or set it at a key location';

/** The midpoint never uses what the party has yet to take (#6334). */
export const TAKEN_FIRST_RULE =
  "When the party must take something and bring it elsewhere, the midpoint happens before they take it or at the moment they do. Before that it may use proof of the thing, such as a drawing or a witness, but never the thing itself or a piece of it that someone else holds";

/** Travel is fitted to the whole deadline, so the turn cannot spend part of it (#6334). */
export const TURN_KEEPS_CLOCK_RULE =
  'When the clock runs on time, the midpoint turn never takes a step off it ("every crown sags another stage at once"). Make things worse another way: who holds power, who is hurt or what is lost';

/** An old problem says why it comes to a head now (#6243). */
export const WHY_NOW_RULE =
  "Say in one short sentence why this comes to a head now and not a year ago: what someone recently did or found out or, when no person is behind the threat, what changed in the world. If anyone could have ended it earlier, say what stopped them";

/** The mystery the adventure opens with has an answer (#6336). */
export const MYSTERY_ANSWERED_RULE =
  "The hidden truth explains the strange thing the adventure opens with, in full. If two villages have each buried the same living woman, it says who dug the graves, why they carry her name and what lies in them";

/** A choice the players can weigh (#6336). */
export const CHOICE_MEANING_RULE =
  'If the ending is a choice between sides, say in plain words what happens to each side under each option: who lives, who is lost, who pays. Never leave it at words such as "released", "sealed" or "spared" without saying whether that is good or bad for them, and use each such word the same way every time';

/** The threat works one way, and winning prevents what losing causes. */
export const ENDINGS_RULE =
  "Settle how the threat works before writing the rest: what brings the disaster closer and what holds it off, the same way round in every section. If the party completes the primary objective, the disaster that comes when time runs out does not happen; success may cost something else, but never that. What the party must do never brings on the disaster they are racing to prevent";

/** No option in the final choice is a hidden defeat (#6341). */
export const EVERY_OPTION_WORKS_RULE =
  "In the final choice, every option can still achieve the primary objective, each at its own cost. If saving one thing is what makes success possible, giving it up is not an option but a defeat, so choose a different cost for it";

/** What the party must do on the way is the same everywhere it is told (#6341). */
export const KEY_STEP_RULE =
  "Something the party must make, get or do on the way happens at one place, the same in every section, and what it takes is found at that place or carried there by someone named. If the objective says the party can manage without it, the outcomes say what success looks like without it";

/** Every group that must agree has someone the party can talk to (#6336). */
export const EVERY_SIDE_SPEAKS_RULE =
  "If groups must agree, each has one named person who can give its answer and whom the party can persuade. The villain is never a group's only voice";

/** The ending hangs on someone the GM can play (#6411). */
export const NAMED_DECIDER_RULE =
  'If the objective needs somebody to do something, such as apologise, confess, forgive or volunteer, it names that person and never says "a villager" or "someone". Say what they did, to whom, and why they hold back';

/** The party can find out who or what the objective needs (#6348). */
export const GOAL_LEARNED_RULE =
  "If the party must reach someone or something at the final place, they can find out on the way who or what it is, why it is needed and where it is. A discovery or someone they meet earlier tells them; the GM's note and the objective do not count";

/** Whoever the final scene needs has a reason to be there (#6348). */
export const COMES_TO_FINALE_RULE =
  "If the final scene needs someone who is on the move or starts elsewhere, say what brings them there: they follow the party, answer a signal or are led there. If the midpoint sends them another way, say what the party can do to draw them to the final scene";

/** A beat set somewhere the party can skip still works (#6243). */
export const SKIPPED_PLACE_RULE =
  "If a beat is set at a place the party can go around, say what happens if they never go there";

/** A betrayal only lands if the party knew the traitor (#6247). */
export const ALLY_FIRST_RULE =
  "The party first meets the villain in the final scene, so never call the villain the party's ally or friend, unless the GIVEN SITUATION makes them one. If anyone else turns on the party, show that person helping them first";

/** Someone who changes sides was offered something for it (#6247). */
export const TURNCOAT_PRICE_RULE =
  "If someone works against people who trust them, say what they were promised or threatened with, and by whom. It must answer the fear or want that drives them";

/** Never echo internal schema or craft labels in player-facing or GM prose. */
export const NO_META_TERMS_RULE =
  'Write only in-world consequences and action: never use planning or schema terms such as "midpoint turn", "hidden truth", "cold open", "escalation beat", or "climax crucible" (or camelCase field names like "midpointTurn" or "hiddenTruth") inside descriptions, leverage, tactics, clues, beats, or outcomes';

/** People in one cast should not sound alike at the table (#6273). */
export const DISTINCT_CAST_NAMES_RULE =
  "Give every person in the cast a distinct sound at the table: do not give two people the same first name, names that share a first syllable or opening (such as Tomas and Tomasca, Wilem and Willa, or Ysabet and Ysella), names that differ by one letter (such as Venn and Fenn), or one person's name stem inside the start of another's given name or surname (such as Vey in Veyra or Sol in Sola). Shared surnames for a family are fine";

export const ADVENTURE_WRITING_RULES = `GM-READY WRITING:
   - Write what happens at the table: who does what, what breaks, what the players see and hear. Do not lean on abstract nouns such as legitimacy, unity, alliance, standing, credibility, stability or balance; if one matters, show what it looks like in play.
   - Prefer short declarative sentences. No chains of clauses joined by semicolons or "while". Say what happens, not what "can" happen.
   - Vary your vocabulary: use no distinctive word (for example a key noun such as "resonance" or "breach") more than ${MAX_KEY_TERM_USES} times in the whole adventure.
   - Give every threat ${THREAT_DETAIL_RULE}.
   - ${CLOCK_UNITS_RULE}.
   - Do not give a person a name that restates their role (no "Millward" for a miller, no "Smith" for a smith).
   - ${PLACE_NAME_RULE}.
   - ${ONE_HOME_RULE}.
   - ${DILEMMA_HOME_RULE}.
   - ${CLOCK_NAME_RULE}. ${CLOCK_MOVER_RULE}.
   - ${OBSERVABLE_TURN_RULE}.
   - ${PRONOUN_RULE}.
   - ${VILLAIN_OPPOSITION_RULE}.
   - ${VILLAIN_MOTIVE_RULE}.
   - ${MIDPOINT_NOT_YET_RULE}.
   - ${TACTIC_NO_SPOILER_RULE}.
   - ${SECRET_NOT_CLUE_RULE}.
   - ${MIDPOINT_REASON_RULE}.
   - ${MIDPOINT_NOT_GOAL_RULE}.
   - ${CLUE_NO_FALSE_SAFETY_RULE}.
   - ${TURN_ROUTE_RULE}.
   - ${OPENING_PLACE_RULE}.
   - ${TURN_PLACE_RULE}.
   - ${TAKEN_FIRST_RULE}.
   - ${TURN_KEEPS_CLOCK_RULE}.
   - ${WHY_NOW_RULE}.
   - ${MYSTERY_ANSWERED_RULE}.
   - ${CHOICE_MEANING_RULE}.
   - ${ENDINGS_RULE}.
   - ${EVERY_SIDE_SPEAKS_RULE}.
   - ${NAMED_DECIDER_RULE}.
   - ${EVERY_OPTION_WORKS_RULE}.
   - ${KEY_STEP_RULE}.
   - ${GOAL_LEARNED_RULE}.
   - ${COMES_TO_FINALE_RULE}.
   - ${SKIPPED_PLACE_RULE}.
   - ${ALLY_FIRST_RULE}.
   - ${TURNCOAT_PRICE_RULE}.
   - ${DISTINCT_CAST_NAMES_RULE}.
   - ${NO_META_TERMS_RULE}.`;

/** Common words long enough to count but never worth flagging. */
const UNREMARKABLE = new Set(
  `about above across after again against along among around before behind below beneath beside between beyond could during every first their there these those though through under until where which while whose within without would should other another still never always party players player character characters adventure happen`.split(
    " ",
  ),
);

const WORD = /[A-Za-z][A-Za-z'’-]*/g;

/** Every string in a value, depth first. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === "object") {
    for (const v of Object.values(value)) strings(v, out);
  }
  return out;
}

/** Lower-case form a term is counted under: possessive and plural "s" dropped. */
function termKey(word: string): string {
  const w = word.toLowerCase().replace(/['’]s$/, "");
  if (w.length <= 5) return w;
  if (/(?:ch|sh|x|ss|z)es$/.test(w)) return w.slice(0, -2);
  return w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
}

export interface OverusedTerm {
  term: string;
  count: number;
}

/**
 * Words used more than `max` times across the adventure's text, most used
 * first. Only lower-case uses count, so names (always capitalised) are never
 * flagged; words under five letters and common connectives are ignored.
 */
export function overusedTerms(
  value: unknown,
  max = MAX_KEY_TERM_USES,
  limit = 8,
): OverusedTerm[] {
  const counts = new Map<string, number>();
  for (const text of strings(value)) {
    for (const word of text.match(WORD) ?? []) {
      if (word[0] !== word[0]!.toLowerCase()) continue;
      const key = termKey(word);
      if (key.length < 5 || UNREMARKABLE.has(key)) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts]
    .filter(([, count]) => count > max)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}

function wordPairs(phrase: string): string[] {
  const words = phrase.split(" ");
  return words.slice(1).map((word, i) => `${words[i]} ${word}`);
}

/** Words in a phrase that counts as a repeated fact. */
const PHRASE_WORDS = 4;

export interface RepeatedPhrase {
  phrase: string;
  /** How many separate fields state it. */
  fields: number;
}

/**
 * Four-word phrases stated in at least `minFields` separate fields, most
 * widespread first (#6080): a sign that one fact has no single home. Each
 * string in the value is one field; phrases made only of common words are
 * ignored, and a phrase inside a longer listed one is not listed again.
 */
export function repeatedPhrases(
  value: unknown,
  minFields = 3,
  limit = 5,
): RepeatedPhrase[] {
  const seen = new Map<string, number>();
  for (const text of strings(value)) {
    const words = (text.match(WORD) ?? []).map((w) =>
      w.toLowerCase().replace(/['’]s$/, ""),
    );
    const inField = new Set<string>();
    for (let i = 0; i + PHRASE_WORDS <= words.length; i += 1) {
      const slice = words.slice(i, i + PHRASE_WORDS);
      const content = slice.filter(
        (w) => w.length >= 5 && !UNREMARKABLE.has(termKey(w)),
      );
      if (content.length >= 2) inField.add(slice.join(" "));
    }
    for (const phrase of inField) seen.set(phrase, (seen.get(phrase) ?? 0) + 1);
  }
  const listed: RepeatedPhrase[] = [];
  const listedPairs = new Set<string>();
  const ranked = [...seen]
    .filter(([, fields]) => fields >= minFields)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [phrase, fields] of ranked) {
    // Windows of one longer repeat share word pairs: list the repeat once.
    const pairs = wordPairs(phrase);
    if (pairs.some((pair) => listedPairs.has(pair))) continue;
    pairs.forEach((pair) => listedPairs.add(pair));
    listed.push({ phrase, fields });
    if (listed.length >= limit) break;
  }
  return listed;
}

/** Words that start a description, not a name: condition, state or age. */
const DESCRIPTIVE_OPENER =
  /^(?:murdered|cracked|occupied|abandoned|ruined|burning|burnt|broken|haunted|forgotten|sunken|fallen|shattered|besieged|cursed|collapsed|drowned|forsaken|crumbling|flooded|blasted|scorched|star-scorched)$/i;
const CONNECTIVES = new Set(["of", "the", "and", "in", "on", "at", "de", "la"]);
/** Most words a place name may have before it reads as a description. */
export const MAX_PLACE_NAME_WORDS = 4;

/** True when a place name reads as a description, not a proper name. */
export function isDescriptivePlaceName(name: string): boolean {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  if (DESCRIPTIVE_OPENER.test(words[0]!)) return true;
  return (
    words.filter((w) => !CONNECTIVES.has(w.toLowerCase())).length >
    MAX_PLACE_NAME_WORDS
  );
}

/** One soft problem naming the places that read as descriptions, or none. */
export function descriptivePlaceProblems(
  names: readonly string[],
  keep: readonly string[] = [],
): string[] {
  const kept = new Set(keep.map((k) => k.trim().toLowerCase()));
  const flagged = names.filter(
    (n) => isDescriptivePlaceName(n) && !kept.has(n.trim().toLowerCase()),
  );
  return flagged.length === 0
    ? []
    : [
        `place names ${flagged.map((n) => `"${n}"`).join(", ")} read as descriptions; give each a proper name (such as "Saint Orlen's Shrine" or "Kettle Gate") and move the description into its text`,
      ];
}
