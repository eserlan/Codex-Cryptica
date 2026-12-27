/**
 * The ending needs nobody the acts leave out (#6460). Code picks a place for
 * each act so that the acts fit the clock (#6343). Someone who lives anywhere
 * else can help in the ending, but if it needs them, the party has to make a
 * trip that no act tells and the clock does not count.
 */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { namesPerson } from "./adventure-key-people";

type Json = Record<string, unknown>;

interface FarPerson {
  name: string;
  at: string;
}

/** The cast members whose place no act visits; empty when the acts have no fixed places. */
function farPeople(cast: Json, actPlaces: readonly string[]): FarPerson[] {
  if (actPlaces.length === 0) return [];
  return asArray(cast.npcs)
    .map(asRecord)
    .map((n) => ({ name: text(n.name), at: text(n.operatesAt) }))
    .filter(
      ({ name, at }) =>
        name && at && !actPlaces.some((place) => sameName(place, at)),
    );
}

/** Stage 3 line: who may help in the ending but is never needed for it. */
export function farHelpLine(cast: Json, actPlaces: readonly string[]): string {
  const people = farPeople(cast, actPlaces).map(
    ({ name, at }) => `"${name}" at "${at}"`,
  );
  return people.length > 0
    ? `- No act goes to where these people are, and the time to spare does not count a trip to them: ${people.join(", ")}. A party that visits them gets an advantage in the final scene, but the last act and climaxSetPieces never need them: whatever must be done or explained there is done by the party or by someone an act has already met.\n`
    : "";
}

const NEEDED =
  /\b(?:must|needs?|needed|requires?|required|has to|have to|cannot|can['’]t|only (?:if|when|with)|depends? on|all come together)\b/i;
/** Said of the person themselves: "Kito can explain the rules". */
const OPTIONAL =
  /\b(?:can|could|may|might|if|unless|even without|not needed|instead)\b/i;

/** Whether a sentence makes the ending hang on the person. */
function needs(sentence: string, name: string): boolean {
  // "Kito, if he came, or Myung": anyone named in a choice can be done without.
  if (!NEEDED.test(sentence) || /\bor\b/i.test(sentence)) return false;
  return sentence
    .split(/[,;:]\s+/)
    .some((clause) => namesPerson(clause, name) && !OPTIONAL.test(clause));
}

/** The sentences that say what the ending takes: the last act and the final scene. */
function endingSentences(consequences: Json): string[] {
  const last = asRecord(asArray(consequences.escalationBeats).at(-1));
  const scenes = asArray(consequences.climaxSetPieces).map(asRecord);
  return [
    text(last.trigger),
    text(last.consequence),
    ...scenes.flatMap((c) => [text(c.situation), text(c.dynamicElements)]),
  ].flatMap((prose) => prose.split(/(?<=[.!?;])\s+/));
}

/** Soft problems: the ending needs someone whose place no act visits. */
export function farHelpProblems(
  consequences: Json,
  cast: Json,
  actPlaces: readonly string[],
): string[] {
  const sentences = endingSentences(consequences);
  return farPeople(cast, actPlaces)
    .filter(({ name }) => sentences.some((s) => needs(s, name)))
    .map(
      ({ name, at }) =>
        `the ending needs "${name}", but no act goes to "${at}", where they are, and there may be no time to; in the last act and climaxSetPieces, let the party or someone an act has already met do that part, and let "${name}" only make it easier for a party that did visit them`,
    );
}

/** Final-check hint when that is still so after the retry, or empty. */
export function farHelpHint(
  ...args: Parameters<typeof farHelpProblems>
): string {
  const problems = farHelpProblems(...args);
  return problems.length > 0
    ? ` A party that plays the acts in order cannot finish: ${problems.join(" | ")}. Treat this as a resolution failure and revise those fields.`
    : "";
}
