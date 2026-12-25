/**
 * Whether the acts can be played in order (#6301). Complements the route
 * claims in `adventure-route-claims.ts`, which need one sentence naming both
 * places: here the turn is stopped from promising a way before the map exists,
 * and code picks the place of each act along a journey the map allows.
 */

import { type Skeleton, entryNode, locationNodes } from "./adventure-skeleton";
import {
  hasTravelTimes,
  quickestPath,
  storyLinks,
} from "./adventure-skeleton-graph";
import { timeForRoute } from "./adventure-skeleton-quality";

const OPENS_ROUTE =
  /\b(?:reveal|open|unlock|expose|uncover|unseal|clear|show)(?:s|ed|ing)?\b(?:\s+up)?\s+(?:(?:a|an|the|its|their|another|one)\s+)?(?:[\w'’-]+\s+){0,3}?(?:routes?|passages?|passageways?|tunnels?|shortcuts?|paths?|(?:stair|walk|path)ways?|bridges?|ways? (?:in|into|out|through|under|to the))\b(?!\s+(?:forward|to (?:peace|power|victory)))/i;

/** Soft problem: a turn that hands the party a way the later map may not have. */
export function turnRouteProblems(midpointTurn: string): string[] {
  const found = OPENS_ROUTE.exec(midpointTurn);
  return found
    ? [
        `"midpointTurn" opens a way between places ("${found[0]}"), but the map is fixed later and may not have it; make the turn change who holds power, what is known or what is at stake instead`,
      ]
    : [];
}

/**
 * The time it takes to visit the places in order, moving with the story and
 * never through the climax on the way. Undefined when a leg has no way, or
 * only one whose key the party has not been near.
 */
function travelTime(
  s: Skeleton,
  places: readonly string[],
): number | undefined {
  const map = { ...s, links: storyLinks(s) };
  const visited = new Set(places.slice(0, 1));
  let cost = 0;
  for (let i = 1; i < places.length; i++) {
    const [from, to] = [places[i - 1]!, places[i]!];
    const keys = new Set(
      s.clues.filter((c) => visited.has(c.at)).map((c) => c.id),
    );
    const leg = quickestPath(
      map,
      from,
      to,
      (l) =>
        (to === s.climax.at ||
          (l.from !== s.climax.at && l.to !== s.climax.at)) &&
        (!l.gatedBy || keys.has(l.gatedBy)),
    );
    if (!leg) return undefined;
    cost += leg.cost;
    for (const l of leg.links) visited.add(l.from).add(l.to);
  }
  return cost;
}

const MAX_JOURNEYS = 4;

/** Journeys that take no longer than `time`, fullest first. */
function journeysWithin(s: Skeleton, time: number): string[][] {
  const entry = entryNode(s);
  if (!entry || entry.id === s.climax.at) return [];
  const between = locationNodes(s)
    .map((n) => n.id)
    .filter((id) => id !== entry.id && id !== s.climax.at);
  const found: string[][] = [];
  const extend = (stops: string[]) => {
    const spent = travelTime(s, [entry.id, ...stops, s.climax.at]);
    const works = spent !== undefined && spent <= time;
    if (works && (!s.findAt || stops.includes(s.findAt))) found.push(stops);
    for (const id of between) if (!stops.includes(id)) extend([...stops, id]);
  };
  extend([]);
  const within = (part: string[], whole: string[]) => {
    let at = 0;
    for (const id of whole) if (id === part[at]) at++;
    return at === part.length;
  };
  return found
    .filter((j) => !found.some((o) => o.length > j.length && within(j, o)))
    .sort((a, b) => b.length - a.length)
    .slice(0, MAX_JOURNEYS)
    .map((stops) => [entry.id, ...stops, s.climax.at]);
}

/**
 * Orders in which the party can visit places and still reach the climax in
 * time, fullest first. A journey contained in a fuller one is left out. One
 * that spends the whole clock arrives as time runs out, so one long delay has
 * to fit too (#6341); a map with no such journey may use all of it.
 */
export function journeys(s: Skeleton): string[][] {
  if (!hasTravelTimes(s)) return journeysWithin(s, Infinity);
  const roomy = journeysWithin(s, timeForRoute(s));
  return roomy.length > 0 ? roomy : journeysWithin(s, s.clock.length);
}

/** The ways to keep `count` of the stops, in order. */
function choose(stops: readonly string[], count: number): string[][] {
  if (count === 0) return [[]];
  return stops.flatMap((stop, i) =>
    choose(stops.slice(i + 1), count - 1).map((rest) => [stop, ...rest]),
  );
}

/** Whether the places come in the order of the acts the plan gave them. */
function inActOrder(s: Skeleton, places: readonly string[]): boolean {
  const acts = places.map((id) => s.nodes.find((n) => n.id === id)!.act);
  return acts.every((act, i) => i === 0 || act >= acts[i - 1]!);
}

/** Every way to place the acts along a journey the party can make in time, best first. */
function actPlaceOptions(s: Skeleton, acts: number): string[][] {
  const middle = Math.max(0, acts - 2);
  const options = journeys(s).flatMap((journey) => {
    const [entry, ...rest] = journey;
    const climax = rest.pop()!;
    const counts = Array.from(
      { length: Math.min(middle, rest.length) + 1 },
      (_, n) => n,
    );
    return counts
      .flatMap((count) => choose(rest, count))
      .filter(
        (stops) =>
          (!s.findAt || middle === 0 || stops.includes(s.findAt)) &&
          travelTime(s, [entry!, ...stops, climax]) !== undefined,
      )
      .map((stops) => {
        // With fewer stops than acts, the last stop holds more than one.
        const last = stops.at(-1) ?? entry!;
        const spare = Array<string>(middle - stops.length).fill(last);
        return { stops, places: [entry!, ...stops, ...spare, climax] };
      });
  });
  const score = (o: (typeof options)[number]) =>
    o.stops.length * 2 + (inActOrder(s, o.places) ? 1 : 0);
  return options.sort((a, b) => score(b) - score(a)).map((o) => o.places);
}

/**
 * The place each act happens at (#6343): the opening place first, the climax
 * last, and as many different places as the acts allow in between, along one
 * journey the party can make in time, through the midpoint's place when it has
 * one (#6351). Leaving stops out keeps a journey possible only while it still
 * passes its keys, so each choice is travelled again. Undefined when the map
 * has no journey.
 */
export function planActPlaces(s: Skeleton, acts: number): string[] | undefined {
  const options = actPlaceOptions(s, acts);
  return (
    options.find((places) => places.slice(1, -1).includes(s.midpointAt!)) ??
    options[0]
  );
}

/** Whether everything that leads to the midpoint can be found by the time the party is there. */
function midpointIsLedTo(s: Skeleton, visited: readonly string[]): boolean {
  const leading = s.clues.filter((c) => c.foreshadowsMidpoint);
  return [...new Set(leading.map((c) => c.supports))].every((id) =>
    s.clues.some((c) => c.supports === id && visited.includes(c.at)),
  );
}

/**
 * The places that can host the midpoint turn: on the way between the opening
 * and the climax, in time, and after the clues that lead to it where the map
 * has such a place (#6351).
 */
export function midpointPlaces(s: Skeleton, acts: number): string[] {
  const timed = {
    ...s,
    clock: { ...s.clock, moves: "time" as const, local: false },
  };
  const { id: entry } = entryNode(s) ?? {};
  const visits = actPlaceOptions(timed, acts).flatMap((places) =>
    places
      .slice(1, -1)
      .map((at, i) => ({ at, visited: places.slice(0, i + 2) }))
      .filter(({ at }) => at !== entry),
  );
  const led = visits.filter((v) => midpointIsLedTo(s, v.visited));
  return [...new Set((led.length > 0 ? led : visits).map((v) => v.at))];
}

/** The act, counted from 1, that the midpoint turn is played in, and its place. */
export function midpointAct(
  s: Skeleton,
  acts: number,
): { act: number; at: string } | undefined {
  const places = planActPlaces(s, acts)?.slice(0, -1) ?? [];
  const index = s.midpointAt ? places.lastIndexOf(s.midpointAt) : -1;
  return index > 0 ? { act: index + 1, at: places[index]! } : undefined;
}
