/**
 * A locked road the party can do without (#6353). Someone who can open it may
 * refuse, or the party may choose not to ask, so a party turned away at the
 * lock must still have time to go round. Otherwise that choice is a hidden
 * defeat, however the prose words it.
 */

import {
  entryNode,
  quickestPath,
  shortestRouteCost,
  travelLinks,
} from "./adventure-skeleton-graph";
import { clockRoom, longWayProblems } from "./adventure-skeleton-quality";
import type { Skeleton, SkeletonLink } from "./adventure-skeleton";

const isOpen = (l: SkeletonLink): boolean => !l.gatedBy;

/** The quickest way through the stops by open roads, the climax only at the end. */
function openTrip(s: Skeleton, stops: readonly string[]): number {
  const walked = { ...s, links: travelLinks(s) };
  const { at } = s.climax;
  let cost = 0;
  for (let i = 1; i < stops.length; i++) {
    const to = stops[i]!;
    const leg = quickestPath(
      walked,
      stops[i - 1]!,
      to,
      (l) => isOpen(l) && (to === at || (l.from !== at && l.to !== at)),
    );
    cost += leg?.cost ?? Infinity;
  }
  return cost;
}

/**
 * How long it takes to walk up to a locked road, be turned away and reach the
 * climax by open roads, with the objective's target fetched before or after.
 */
export function turnedAwayCost(s: Skeleton, lock: SkeletonLink): number {
  const entry = entryNode(s);
  if (!entry) return Infinity;
  const { at } = s.climax;
  if (!s.findAt) return openTrip(s, [entry.id, lock.from, at]);
  return Math.min(
    openTrip(s, [entry.id, s.findAt, lock.from, at]),
    openTrip(s, [entry.id, lock.from, s.findAt, at]),
  );
}

/**
 * Time missing for a party turned away at each lock, in all. It must arrive
 * before the clock runs out, not as it does. A lock with no open way round at
 * all is left out: no travel time can mend that.
 */
function timeMissing(s: Skeleton, step: number): number {
  return s.links
    .filter((l) => !isOpen(l))
    .map((l) => turnedAwayCost(s, l) - (s.clock.length - step))
    .filter((over) => over > 0 && Number.isFinite(over))
    .reduce((sum, over) => sum + over, 0);
}

/** Whether a party turned away at any locked road can still arrive in time. */
export const locksCanBeRefused = (s: Skeleton): boolean =>
  s.links
    .filter((l) => !isOpen(l))
    .every((l) => turnedAwayCost(s, l) < s.clock.length);

const openRouteCost = (s: Skeleton): number =>
  shortestRouteCost({ ...s, links: s.links.filter(isOpen) }) ?? Infinity;

/** The new costs keep what the fitted map already promised. */
function keepsPromises(before: Skeleton, after: Skeleton): boolean {
  const direct = shortestRouteCost(before)!;
  return (
    shortestRouteCost(after) === direct &&
    // A lock on the quickest way in stays worth opening.
    (openRouteCost(before) <= direct || openRouteCost(after) > direct) &&
    longWayProblems(after).length <= longWayProblems(before).length &&
    clockRoom(after) >= clockRoom(before)
  );
}

/** Every map one step away: a road made shorter, or its time moved onto a locked road. */
function nudges(s: Skeleton, step: number): Skeleton[] {
  const withCosts = (change: (l: SkeletonLink) => number): Skeleton => ({
    ...s,
    links: s.links.map((l) => ({ ...l, cost: l.cost! + change(l) })),
  });
  const locks = s.links.filter((l) => !isOpen(l));
  return s.links
    .filter((l) => isOpen(l) && l.cost! - step >= step)
    .flatMap((road) => [
      withCosts((l) => (l === road ? -step : 0)),
      ...locks.map((lock) =>
        withCosts((l) => (l === road ? -step : l === lock ? step : 0)),
      ),
    ]);
}

/**
 * Travel costs that leave time to be turned away at a locked road, as far as
 * the map allows. The quickest route keeps its cost, so the deadline is as
 * tight as before: its time moves from the approach, which a party turned away
 * walks twice, onto the locked road.
 */
export function easeLockedRoads(s: Skeleton, step = 0.5): Skeleton {
  if (shortestRouteCost(s) === undefined) return s;
  let out = s;
  for (let missing = timeMissing(out, step); missing > 0;) {
    const next = nudges(out, step)
      .filter((n) => keepsPromises(out, n))
      .map((n) => ({ n, missing: timeMissing(n, step) }))
      .sort((a, b) => a.missing - b.missing)[0];
    if (!next || next.missing >= missing) break;
    out = next.n;
    missing = next.missing;
  }
  return out;
}
