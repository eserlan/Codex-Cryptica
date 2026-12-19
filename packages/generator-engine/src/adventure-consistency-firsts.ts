/**
 * A beat that calls something "first" must not describe what the cold open
 * has already shown (#6099): "the first eruption" after an opening that
 * already erupted reads as a contradiction at the table.
 */

import { asArray, asRecord } from "./llm-response-utils";
import { trimmedText as text } from "./adventure-name";

type Json = Record<string, unknown>;

export interface FirstClaimClash {
  /** The phrase as written, such as "first eruption". */
  phrase: string;
  /** Where the phrase is, such as "midpointTurn". */
  field: string;
}

const FIRST_PHRASE = /\bfirst\s+(?:[a-z'-]+\s+)??([a-z]{6,})/gi;
const STEM = 5;

function beatFields(situation: Json, consequences: Json) {
  const beats = asArray(consequences.escalationBeats).map(asRecord);
  return [
    { field: "midpointTurn", value: text(situation.midpointTurn) },
    ...beats.flatMap((b, i) => [
      { field: `escalationBeats[${i}].trigger`, value: text(b.trigger) },
      {
        field: `escalationBeats[${i}].consequence`,
        value: text(b.consequence),
      },
    ]),
  ];
}

/** "First X" in a beat where the cold open already mentions X (by its first letters). */
export function firstClaimClashes(
  situation: Json,
  consequences: Json,
): FirstClaimClash[] {
  const opening = text(situation.coldOpen).toLowerCase();
  if (!opening) return [];
  const found: FirstClaimClash[] = [];
  for (const { field, value } of beatFields(situation, consequences)) {
    for (const m of value.matchAll(FIRST_PHRASE)) {
      const word = m[1]!.toLowerCase();
      if (opening.includes(word.slice(0, STEM))) {
        found.push({ phrase: m[0].toLowerCase(), field });
      }
    }
  }
  return found;
}

/** Task-text hint naming the clashes, or an empty string. */
export function firstClaimHint(situation: Json, consequences: Json): string {
  const clashes = firstClaimClashes(situation, consequences);
  if (clashes.length === 0) return "";
  const list = clashes.map((c) => `"${c.phrase}" in ${c.field}`).join(", ");
  return ` These beats say "first" about something the cold open already shows: ${list}. Treat that as a continuity failure and rewrite the beat so it is not the first.`;
}
