/**
 * "Take it, then bring it there" plots (#6284). When the objective has the
 * party take something and bring it somewhere else, the delivery is the
 * climax and the thing is taken at a place before it. Otherwise the taking
 * lands in the final scene, and neither the clock nor the midpoint allows for
 * what comes after it.
 */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { isPartyName } from "./adventure-staged-route-hints";

export interface Delivery {
  /** Who or what the party must take. */
  what: string;
  /** The place it must be brought to, where the climax happens. */
  to: string;
  /** The place it is taken from, when the situation's assets say. */
  from?: string;
}

const MAX_CHARS = 80;
const PLACEHOLDER = /^(?:none|n\/a|null|unknown)$/i;

/** The objective has the party get hold of it first, not only carry it. */
const TAKES =
  /\b(?:steal|take|seize|snatch|reclaim|capture|secure|obtain|find|locate|rescue|recover|retrieve|free)\b/i;

const usable = (value: unknown): string => {
  const s = text(value);
  return s.length <= MAX_CHARS && !PLACEHOLDER.test(s) ? s : "";
};

/**
 * The delivery the situation asks for. None when the party already has the
 * thing or only carries it, when it is already where it must go, when it is in
 * pieces at several places, or when "to" is a person.
 */
export function deliveryOf(
  situation: Record<string, unknown>,
): Delivery | undefined {
  const raw = asRecord(situation.delivery);
  const what = usable(raw.what);
  const to = usable(raw.to);
  if (!what || !to || !TAKES.test(text(situation.primaryObjective)))
    return undefined;
  const people = [
    situation.villain,
    ...asArray(situation.keyPeople).map((p) => asRecord(p).name),
  ].map(text);
  const isPerson = (name: string) => people.some((p) => p && sameName(p, name));
  if (isPerson(to)) return undefined;
  const assets = asArray(situation.assets).map(asRecord);
  const named = assets.filter((a) => sameName(text(a.name), what));
  const places = named.map((a) => text(a.place)).filter(Boolean);
  const from = places[0] ?? "";
  // Pieces of it, or a whole the party must first put together.
  if (places.some((p) => !sameName(p, from))) return undefined;
  if (assets.length > 0 && named.length === 0 && !isPerson(what))
    return undefined;
  if (named.some((a) => isPartyName(text(a.heldBy)))) return undefined;
  if (from && sameName(from, to)) return undefined;
  return { what, to, ...(from && !isPerson(from) ? { from } : {}) };
}
