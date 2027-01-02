/**
 * Each act happens at a place code picked (#6343), so playing the acts in
 * order always fits the map and the clock. Stage 3 only writes what happens
 * there; the check and the fill-in below hold it to that.
 */

import { escapeRegExp } from "../alien-race-prose-checks";
import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { midpointAct, planActPlaces } from "./adventure-journey";
import { withoutRepeatedActLabel } from "./adventure-scale";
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

const NEEDS_AT_HAND =
  "What an act needs to go ahead, such as an object, a clue or whatever wins someone over, is found at that act's place or an earlier act's, never only at a later place or one no act visits";

/** Stage 2 line, by slot id: the acts' places, so nothing an act needs lies ahead of it (#6345). */
export function castActsLine(s: Skeleton, acts: number): string {
  const places = planActPlaces(s, acts) ?? [];
  const turn = midpointAct(s, acts);
  const turnLine = turn
    ? ` The midpoint turn happens at ${turn.at}: whoever it needs is there, or comes with the party from an earlier act.`
    : "";
  return places.length > 0
    ? `- The acts happen at these places, in this order: ${[...new Set(places)].join(", ")}. The party may also visit the others.${turnLine} ${NEEDS_AT_HAND}.\n`
    : "";
}

/** The fact the acts and the final check share: which act the midpoint turn is, and where. */
export function midpointFact(
  s: Skeleton,
  names: SlotNames,
  acts: number,
): string | undefined {
  const turn = midpointAct(s, acts);
  return (
    turn &&
    `The midpoint turn is act ${turn.act}, at "${names.get(turn.at) ?? turn.at}". It is played out in that act, with everyone it needs there, and not before, after or elsewhere.`
  );
}

/** Stage 3 line: where each act happens. */
export function actPlacesLine(places: readonly string[]): string {
  if (places.length === 0) return "";
  const list = places
    .map((_, i) => `act ${i + 1} at ${quoted(placesFor(places, i))}`)
    .join(", ");
  return `- The place of each act is fixed, so that the acts can be played in order before time runs out: ${list}. Name that place in the beat's "trigger", let the scene happen there, and move no act elsewhere. If the midpoint turn is one of these scenes, it happens at that act's place. ${NEEDS_AT_HAND}.\n`;
}

/** Stage 3 line: who of the cast is at each act's place, so no act needs somebody who is not (#6350). */
export function actPeopleLine(cast: Json, places: readonly string[]): string {
  if (places.length === 0) return "";
  const npcs = asArray(cast.npcs).map(asRecord);
  const list = [...new Set(places)].map((place) => {
    const here = npcs
      .filter((n) => text(n.name) && sameName(text(n.operatesAt), place))
      .map((n) => `"${text(n.name)}"`);
    return `at "${place}": ${here.join(", ") || "nobody from the cast"}`;
  });
  return `- Who is at each act's place: ${list.join("; ")}. Whoever an act needs to speak, agree, decide or hand something over is named and is there, or the act says in one sentence that they came with the party or what brought them. Never let an act depend on unnamed delegates, elders or envoys.\n`;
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

/** The text without "If they never go to ..." about the place where the party starts. */
function withoutOpeningSkip(consequence: string, opening: string): string {
  const skip = new RegExp(
    `\\s*\\bIf they never go to (?:the )?${escapeRegExp(opening)}\\b[^.!?]*[.!?]`,
    "gi",
  );
  return consequence.replace(skip, "").trim();
}

/** The act labelled once; a trigger that was only its title says where the act is instead. */
function labelledOnce(written: Json, place: string | undefined): Json {
  const beat = withoutRepeatedActLabel(written);
  return place && text(written.trigger) && !text(beat.trigger)
    ? { ...beat, trigger: `At ${place}.` }
    : beat;
}

/**
 * The acts with their place added to each trigger that names none, and no
 * word on skipping the place where the party already is (#6345).
 */
export function withActPlaces(
  consequences: Json,
  places: readonly string[],
  names: SlotNames,
): Json {
  if (places.length === 0) return consequences;
  const escalationBeats = asArray(consequences.escalationBeats).map(
    (raw, i) => {
      const beat = labelledOnce(asRecord(raw), places[i]);
      const trigger = text(beat.trigger);
      const consequence = text(beat.consequence);
      const place = places[i];
      const kept = withoutOpeningSkip(consequence, places[0]!);
      return {
        ...beat,
        ...(place && trigger && !beatPlace(trigger, [...names.values()])
          ? { trigger: `At ${place}: ${trigger}` }
          : {}),
        ...(kept && kept !== consequence ? { consequence: kept } : {}),
      };
    },
  );
  return { ...consequences, escalationBeats };
}
