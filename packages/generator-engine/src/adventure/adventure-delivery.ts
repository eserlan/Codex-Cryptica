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

const TAKES =
  /\b(?:steal|take|seize|snatch|reclaim|capture|secure|obtain|find|locate|rescue|recover|retrieve|free)\b/i;
/** From here on the party already carries it, or is stopping someone else. */
const CARRIES =
  /\b(?:deliver|bring|carry|return|escort|prevent|stop|keep|protect|defend|guard)\b/i;

/**
 * Whether the objective starts with the party getting hold of the thing. A
 * later verb is about something else: "Deliver the charter and secure the
 * Queen's consent", "Stop the raiders before they take the key".
 */
const partyTakes = (objective: string): boolean =>
  TAKES.test(objective.split(CARRIES)[0]!);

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
  if (!what || !to || !partyTakes(text(situation.primaryObjective)))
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
