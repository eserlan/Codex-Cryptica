/**
 * Places the party can go around (#6247). Code owns the links, so it knows
 * which places a route to the climax can leave out. Stage 3 is given their
 * names, and an act beat set at one must say what happens on a skip.
 */

import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { type Skeleton, locationNodes } from "./adventure-skeleton";
import { reachWithKeys } from "./adventure-skeleton-graph";
import type { SlotNames } from "./adventure-structure-slots";
import { SKIPPED_PLACE_RULE } from "./adventure-writing-rules";

/** Whether the climax can still be reached, keys included, if the party never goes to `id`. */
function canSkip(s: Skeleton, id: string): boolean {
  const without: Skeleton = {
    ...s,
    links: s.links.filter((l) => l.from !== id && l.to !== id),
    clues: s.clues.filter((c) => c.at !== id),
  };
  return reachWithKeys(without, true).reach.has(s.climax.at);
}

/** Slot ids of the places some route to the climax leaves out. */
export function skippablePlaces(s: Skeleton): string[] {
  return locationNodes(s)
    .filter(
      (n) => n.role !== "entry" && n.id !== s.climax.at && canSkip(s, n.id),
    )
    .map((n) => n.id);
}

const skippableNames = (s: Skeleton, names: SlotNames): string[] =>
  skippablePlaces(s).flatMap((id) => names.get(id) ?? []);

/** Stage 3 line naming the places the party can go around; empty when there are none. */
export function skippablePlacesLine(s: Skeleton, names: SlotNames): string {
  const places = skippableNames(s, names);
  return places.length
    ? `- The party can go around each of these places on the way to the climax: ${places.map((n) => `"${n}"`).join(", ")}. ${SKIPPED_PLACE_RULE}: end that beat's "consequence" with one short sentence starting "If they never go to", then the place's name. Add no such sentence to a beat set anywhere else, such as the opening or the climax.\n`
    : "";
}

const SKIPPED =
  /\b(?:if|when|unless)\b[^.!?]*\b(?:never|skip(?:s|ped)?|bypass(?:es|ed)?|avoids?|stays? away|go(?:es)? around|(?:do|does) not (?:go|come|visit|reach|stop)|(?:don|doesn)['’]t (?:go|come|visit|reach|stop))\b/i;

/** The place a beat is set at: the first one its trigger names. */
export function beatPlace(
  trigger: string,
  places: readonly string[],
): string | undefined {
  const at = (name: string) =>
    trigger.toLowerCase().indexOf(name.toLowerCase());
  return places
    .filter((name) => at(name) >= 0)
    .sort((a, b) => at(a) - at(b) || b.length - a.length)[0];
}

/** Soft problems: act beats set at a place the party can go around, with no word on a skip. */
export function skippedBeatProblems(
  consequences: Record<string, unknown>,
  s: Skeleton,
  names: SlotNames,
): string[] {
  const skippable = new Set(skippableNames(s, names));
  const all = locationNodes(s).flatMap((n) => names.get(n.id) ?? []);
  return asArray(consequences.escalationBeats).flatMap((raw, i) => {
    const beat = asRecord(raw);
    const trigger = text(beat.trigger);
    const place = beatPlace(trigger, all);
    return place &&
      skippable.has(place) &&
      !SKIPPED.test(`${trigger} ${text(beat.consequence)}`)
      ? [
          `escalationBeats[${i}] is set at "${place}", which the party can go around; end its "consequence" with a short sentence starting "If they never go to ${place}," that says what happens then`,
        ]
      : [];
  });
}
