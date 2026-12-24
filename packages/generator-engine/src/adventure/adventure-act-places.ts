/**
 * Each act happens at a place code picked (#6343), so playing the acts in
 * order always fits the map and the clock. Stage 3 only writes what happens
 * there; the check and the fill-in below hold it to that.
 */

import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { planActPlaces } from "./adventure-journey";
import type { Skeleton } from "./adventure-skeleton";
import { beatPlace } from "./adventure-skippable-places";
import type { SlotNames } from "./adventure-structure-slots";

type Json = Record<string, unknown>;

/** The name of each act's place, in act order; empty when the map has no journey. */
export function actPlaceNames(
  s: Skeleton,
  names: SlotNames,
  acts: number,
): string[] {
  return (planActPlaces(s, acts) ?? []).map((id) => names.get(id) ?? id);
}

/**
 * Where an act may happen. When the next act shares its place, it may stay at
 * the previous one instead: the party still moves on in time, and a turn that
 * needs something at the opening place does not send them back for it.
 */
function placesFor(places: readonly string[], act: number): string[] {
  const own = places[act];
  if (!own) return [];
  const before = places[act - 1];
  return before && before !== own && places[act + 1] === own
    ? [own, before]
    : [own];
}

const quoted = (names: readonly string[]) =>
  names.map((name) => `"${name}"`).join(" or ");

/** Stage 3 line: where each act happens. */
export function actPlacesLine(places: readonly string[]): string {
  if (places.length === 0) return "";
  const list = places
    .map((_, i) => `act ${i + 1} at ${quoted(placesFor(places, i))}`)
    .join(", ");
  return `- The place of each act is fixed, so that the acts can be played in order before time runs out: ${list}. Name that place in the beat's "trigger", let the scene happen there, and move no act elsewhere. If the midpoint turn is one of these scenes, it happens at that act's place.\n`;
}

/**
 * Whether the scene happens at `place`. "At the palace, after leaving the
 * vault" is set at the palace, but "From the mill, they reach the inn" is at the inn.
 */
function isSetAt(trigger: string, place: string, first?: string): boolean {
  if (first === place) return true;
  const opensAtFirst =
    first !== undefined &&
    /^(?:at|in|inside|outside|near)\s+(?:the\s+)?$/i.test(
      trigger.slice(0, trigger.toLowerCase().indexOf(first.toLowerCase())),
    );
  return !opensAtFirst && trigger.toLowerCase().includes(place.toLowerCase());
}

/** Soft problems: an act set at another place than its own. */
export function actPlaceProblems(
  consequences: Json,
  places: readonly string[],
  names: SlotNames,
): string[] {
  return asArray(consequences.escalationBeats).flatMap((raw, i) => {
    const allowed = placesFor(places, i);
    const trigger = text(asRecord(raw).trigger);
    const other = beatPlace(trigger, [...names.values()]);
    return other &&
      allowed.length > 0 &&
      !allowed.some((place) => isSetAt(trigger, place, other))
      ? [
          `escalationBeats[${i}] is set at "${other}", but that act happens at ${quoted(allowed)}; rewrite the scene to happen there and name it in "trigger"`,
        ]
      : [];
  });
}

/** Final-check hint naming acts still set elsewhere after the retry, or empty. */
export function actPlaceHint(
  consequences: Json,
  places: readonly string[],
  names: SlotNames,
): string {
  const problems = actPlaceProblems(consequences, places, names);
  return problems.length > 0
    ? ` These acts cannot be played in order on the fixed map: ${problems.join(" | ")}. Treat them as continuity failures and rewrite the "trigger" and "consequence" of each.`
    : "";
}

/** The acts with their place added to each trigger that names none. */
export function withActPlaces(
  consequences: Json,
  places: readonly string[],
  names: SlotNames,
): Json {
  if (places.length === 0) return consequences;
  const escalationBeats = asArray(consequences.escalationBeats).map(
    (raw, i) => {
      const beat = asRecord(raw);
      const trigger = text(beat.trigger);
      const place = places[i];
      return place && trigger && !beatPlace(trigger, [...names.values()])
        ? { ...beat, trigger: `At ${place}: ${trigger}` }
        : raw;
    },
  );
  return { ...consequences, escalationBeats };
}
