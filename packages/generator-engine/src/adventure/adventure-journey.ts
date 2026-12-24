/**
 * Whether the acts can be played in order (#6301). Complements the route
 * claims in `adventure-route-claims.ts`, which need one sentence naming both
 * places: here the turn is stopped from promising a way before the map exists,
 * and the act beats, taken together, have to follow a journey the map allows.
 */

import { trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";
import { type Skeleton, entryNode, locationNodes } from "./adventure-skeleton";
import {
  quickestPath,
  storyLinks,
  travelLinks,
} from "./adventure-skeleton-graph";
import { timeForRoute } from "./adventure-skeleton-quality";
import type { SlotNames } from "./adventure-structure-slots";
import { beatPlace } from "./adventure-skippable-places";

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

interface Trip {
  /** Undefined when the map has no way for one of the legs. */
  cost?: number;
  /** The leg that cannot be travelled. */
  broken?: [from: string, to: string];
}

/**
 * Travel the places in order, never passing through the climax on the way.
 * `keysMatter` plans a journey, which moves with the story; without it the
 * party may also walk back the way they came (#6331).
 */
function travel(
  s: Skeleton,
  places: readonly string[],
  keysMatter: boolean,
): Trip {
  const map = { ...s, links: keysMatter ? storyLinks(s) : travelLinks(s) };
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
        (!keysMatter || !l.gatedBy || keys.has(l.gatedBy)),
    );
    if (!leg) return { broken: [from, to] };
    cost += leg.cost;
    for (const l of leg.links) visited.add(l.from).add(l.to);
  }
  return { cost };
}

const untimed = (s: Skeleton) => s.clock.moves === "events";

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
    const trip = travel(s, [entry.id, ...stops, s.climax.at], true);
    const works = trip.cost !== undefined && trip.cost <= time;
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

interface JourneyPlan {
  time: number;
  journeys: string[][];
}

/**
 * A journey that spends the whole clock arrives as time runs out, so one long
 * delay has to fit too (#6341). A map with no such journey may use all of it.
 */
function planJourneys(s: Skeleton): JourneyPlan {
  if (untimed(s)) {
    return { time: Infinity, journeys: journeysWithin(s, Infinity) };
  }
  const time = timeForRoute(s);
  const roomy = journeysWithin(s, time);
  return roomy.length > 0
    ? { time, journeys: roomy }
    : { time: s.clock.length, journeys: journeysWithin(s, s.clock.length) };
}

/**
 * Orders in which the party can visit places and still reach the climax in
 * time, fullest first. A journey contained in a fuller one is left out.
 */
export const journeys = (s: Skeleton): string[][] => planJourneys(s).journeys;

/** Stage 3 line: the journeys the act beats can follow. Empty when none fits. */
export function journeysLine(s: Skeleton, names: SlotNames): string {
  const lines = journeys(s).map((j) =>
    j.map((id) => `"${names.get(id) ?? id}"`).join(" → "),
  );
  return lines.length
    ? `- Set the escalation beats along one journey the party can make in time, in this order. Still write one beat per act, even when there are more stops: leave stops out, or let two beats share one. ${lines.join("; or ")}.\n`
    : "";
}

/** Soft problem: act beats in an order the party cannot travel, or not in time. */
export function beatJourneyProblems(
  consequences: Record<string, unknown>,
  s: Skeleton,
  names: SlotNames,
): string[] {
  const entry = entryNode(s);
  if (!entry) return [];
  const ids = new Map(
    locationNodes(s).flatMap((n) => {
      const name = names.get(n.id);
      return name ? [[name, n.id] as const] : [];
    }),
  );
  const stops = asArray(consequences.escalationBeats)
    .map((b) => beatPlace(text(asRecord(b).trigger), [...ids.keys()]))
    .flatMap((name) => (name ? [ids.get(name)!] : []));
  const places = [entry.id, ...stops, s.climax.at].filter(
    (id, i, all) => id !== all[i - 1],
  );
  const trip = travel(s, places, false);
  const name = (id: string) => `"${names.get(id) ?? id}"`;
  const plan = planJourneys(s);
  const fix = plan.journeys[0];
  const instead = fix
    ? `; set them along ${fix.map(name).join(" → ")}, leaving out stops if needed`
    : "";
  if (trip.broken) {
    const [from, to] = trip.broken;
    return [
      `escalationBeats go from ${name(from)} to ${name(to)}, but the party cannot travel that way before the climax${instead}`,
    ];
  }
  if (trip.cost! <= plan.time) return [];
  const late =
    trip.cost! <= s.clock.length ? " and leaves no room for a delay" : "";
  return [
    `escalationBeats visit ${places.map(name).join(" → ")}, which takes ${trip.cost} of only ${s.clock.length} ${s.clock.unit}${late}${instead}`,
  ];
}
