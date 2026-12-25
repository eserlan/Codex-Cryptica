/**
 * Graph helpers for adventure skeletons (#6119). Links run forward (from → to)
 * unless a link is `twoWay`, which the party can also travel backwards. Every
 * reachability, route and lock check goes through `skeletonAdjacency`, so a
 * skeleton with no two-way links behaves exactly as it did before.
 */

import { countIndependentCrucibleRoutes } from "./adventure-route-independence";
import type {
  Skeleton,
  SkeletonLink,
  SkeletonNode,
} from "./adventure-skeleton";

export const locationNodes = (s: Skeleton): SkeletonNode[] =>
  s.nodes.filter((n) => n.kind === "location");

export const entryNode = (s: Skeleton): SkeletonNode | undefined =>
  locationNodes(s).find((n) => n.role === "entry");

export const hasValidCost = (link: SkeletonLink): boolean =>
  typeof link.cost === "number" && Number.isFinite(link.cost) && link.cost > 0;

/**
 * Directed adjacency over the skeleton's location nodes: the way the party can
 * travel. A one-way link adds from → to; a two-way link adds both directions.
 */
export function skeletonAdjacency(
  s: Skeleton,
  usable: (link: SkeletonLink) => boolean = () => true,
): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const n of locationNodes(s)) adj.set(n.id, new Set());
  for (const l of s.links) {
    if (!usable(l) || !adj.has(l.from) || !adj.has(l.to)) continue;
    adj.get(l.from)!.add(l.to);
    if (l.twoWay) adj.get(l.to)!.add(l.from);
  }
  return adj;
}

/**
 * Whether travel times mean anything. Costs are scaled to a deadline that runs
 * on as time passes. When events move the count, or the story has no deadline,
 * they are the plan's placeholders: 54 hours across one district, or 8 days
 * between two sites in one city (#6345). A deadline of days sets no times
 * inside one settlement either: 12 days along one city wall (#6360).
 */
export const hasTravelTimes = (s: Skeleton): boolean =>
  s.clock.moves === "time" && !s.clock.local;

/**
 * The links in the direction the story moves, for act order and for fitting
 * the deadline: a party that only goes forward must have time to call at every
 * place. A place with no way on to the climax, such as a side trip or a chain
 * of them, is left the way they came. So is the climax when nothing leads out
 * of it, since the goal may be to carry something from there. For where the
 * party can walk, use {@link travelLinks}.
 */
export function storyLinks(s: Skeleton): SkeletonLink[] {
  const { at } = s.climax;
  const adj = skeletonAdjacency(s);
  const hasWayOn = (id: string) =>
    id === at ? (adj.get(at)?.size ?? 0) > 0 : reachableFrom(adj, id).has(at);
  return s.links.map((l) =>
    l.twoWay || hasWayOn(l.to) ? l : { ...l, twoWay: true },
  );
}

/**
 * The links as the party travels them: a road taken one way can be walked back
 * (#6331). A plan's one-way links say which way the story moves and tell the
 * shapes apart; they are not drops or closed doors, and the prose never
 * explained why the party could not return. Each link keeps its position in
 * `s.links`.
 */
export function travelLinks(s: Skeleton): SkeletonLink[] {
  return s.links.map((l) => (l.twoWay ? l : { ...l, twoWay: true }));
}

/** Everything reachable from `start`. A `stop` place is reached but not left. */
export function reachableFrom(
  adj: Map<string, Set<string>>,
  start: string,
  stop?: string,
): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const here = queue.shift()!;
    if (here === stop && here !== start) continue;
    for (const next of adj.get(here) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** How many separate ways (up to `cap`) lead from the entry into the climax. */
export function independentRoutesIntoClimax(s: Skeleton, cap = 2): number {
  const entry = entryNode(s);
  return entry
    ? countIndependentCrucibleRoutes(
        skeletonAdjacency(s),
        entry.id,
        s.climax.at,
        cap,
      )
    : 0;
}

/**
 * What the party can reach and which keys they can hold. Explores outwards: a
 * link locked by a clue opens once that clue's place is reachable. With
 * `beforeClimax`, the climax is a stop: nothing found there opens anything.
 */
export function reachWithKeys(
  s: Skeleton,
  beforeClimax = false,
): { reach: Set<string>; keys: Set<string> } {
  const entry = entryNode(s);
  const keys = new Set<string>();
  if (!entry) return { reach: new Set(), keys };
  const stop = beforeClimax ? s.climax.at : undefined;
  let reach = new Set<string>([entry.id]);
  let grew = true;
  while (grew) {
    grew = false;
    reach = reachableFrom(
      skeletonAdjacency(s, (l) => !l.gatedBy || keys.has(l.gatedBy)),
      entry.id,
      stop,
    );
    for (const c of s.clues) {
      if (reach.has(c.at) && c.at !== stop && !keys.has(c.id)) {
        keys.add(c.id);
        grew = true;
      }
    }
  }
  return { reach, keys };
}

/** Links whose key can only be found behind a lock. */
export function blockedGatedLinks(s: Skeleton): SkeletonLink[] {
  const { keys } = reachWithKeys(s);
  return entryNode(s)
    ? s.links.filter((l) => l.gatedBy && !keys.has(l.gatedBy))
    : [];
}

/** The cheapest link from one place to another, either way for a two-way link. */
export function cheapestLink(
  s: Skeleton,
  from: string,
  to: string,
): SkeletonLink | undefined {
  return s.links
    .filter(
      (l) =>
        (l.from === from && l.to === to) ||
        (l.twoWay && l.from === to && l.to === from),
    )
    .sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity))[0];
}

/**
 * The open road beside a locked one, between the same two places: another way
 * in, slower but not locked (#6355).
 */
export const wayPastLock = (
  s: Skeleton,
  lock: SkeletonLink,
): SkeletonLink | undefined =>
  lock.gatedBy
    ? s.links.find(
        (l) => !l.gatedBy && l.from === lock.from && l.to === lock.to,
      )
    : undefined;

/** Whether the road is the open one beside a locked road. */
export const isWayPastLock = (s: Skeleton, link: SkeletonLink): boolean =>
  !link.gatedBy &&
  s.links.some((l) => l.gatedBy && l.from === link.from && l.to === link.to);

/** Places with the fewest-hops distance from the entry, travelling as the party can. */
export function hopsFromEntry(s: Skeleton): Map<string, number> {
  const entry = entryNode(s);
  const hops = new Map<string, number>();
  if (!entry) return hops;
  hops.set(entry.id, 0);
  const adj = skeletonAdjacency(s);
  for (const queue = [entry.id]; queue.length > 0;) {
    const here = queue.shift()!;
    for (const next of adj.get(here) ?? []) {
      if (hops.has(next)) continue;
      hops.set(next, hops.get(here)! + 1);
      queue.push(next);
    }
  }
  return hops;
}

/** Who each place is linked to, ignoring direction, over the links `include` picks. */
export function undirectedNeighbours(
  s: Skeleton,
  include: (l: SkeletonLink) => boolean = () => true,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (a: string, b: string) =>
    out.set(a, (out.get(a) ?? new Set()).add(b));
  for (const l of s.links.filter(include)) {
    add(l.from, l.to);
    add(l.to, l.from);
  }
  return out;
}

/** The unvisited place with the lowest known cost. */
function nearest(
  best: ReadonlyMap<string, number>,
  done: ReadonlySet<string>,
): string | undefined {
  const open = [...best].filter(([id]) => !done.has(id));
  return open.sort((a, b) => a[1] - b[1])[0]?.[0];
}

/** Relax outgoing edges from `here` into `best` and `prev`. */
function relaxNeighbours(
  s: Skeleton,
  adj: ReadonlyMap<string, ReadonlySet<string>>,
  here: string,
  best: Map<string, number>,
  prev: Map<string, string>,
): void {
  const base = best.get(here)!;
  for (const next of adj.get(here) ?? []) {
    const link = cheapestLink(s, here, next);
    const cost = base + (link ? link.cost! : 0);
    const known = best.get(next);
    if (known === undefined || cost < known) {
      best.set(next, cost);
      prev.set(next, here);
    }
  }
}

/** Shortest-path cost and predecessor maps from the entry, treating locks as open. */
function shortestRouteState(
  s: Skeleton,
): { best: Map<string, number>; prev: Map<string, string> } | undefined {
  const entry = entryNode(s);
  if (!entry || !s.links.every(hasValidCost)) return undefined;
  const adj = skeletonAdjacency(s);
  const best = new Map<string, number>([[entry.id, 0]]);
  const prev = new Map<string, string>();
  const done = new Set<string>();
  for (let here = nearest(best, done); here; here = nearest(best, done)) {
    done.add(here);
    relaxNeighbours(s, adj, here, best, prev);
  }
  return { best, prev };
}

/**
 * Cost of the cheapest route from the entry to the climax, treating locks as
 * open (the party is expected to find the key first). Undefined when there is
 * no route or a link has no cost.
 */
export function shortestRouteCost(s: Skeleton): number | undefined {
  return shortestRouteState(s)?.best.get(s.climax.at);
}

export interface QuickestPath {
  cost: number;
  /** The links travelled, in order. */
  links: SkeletonLink[];
}

/** The quickest way between two places, over the links `usable` allows. */
export function quickestPath(
  s: Skeleton,
  from: string,
  to: string,
  usable: (l: SkeletonLink) => boolean = () => true,
): QuickestPath | undefined {
  const best = new Map<string, QuickestPath>([[from, { cost: 0, links: [] }]]);
  const links = s.links.filter((l) => usable(l) && hasValidCost(l));
  const relax = (a: string, b: string, l: SkeletonLink) => {
    const here = best.get(a);
    const cost = here ? here.cost + l.cost! : Infinity;
    if (!here || cost >= (best.get(b)?.cost ?? Infinity)) return false;
    best.set(b, { cost, links: [...here.links, l] });
    return true;
  };
  for (let grew = true; grew;) {
    grew = false;
    for (const l of links) {
      if (relax(l.from, l.to, l)) grew = true;
      if (l.twoWay && relax(l.to, l.from, l)) grew = true;
    }
  }
  return best.get(to);
}

function inboundApproach(
  l: SkeletonLink,
  climaxAt: string,
): string | undefined {
  if (l.to === climaxAt && l.from !== climaxAt) return l.from;
  if (l.twoWay && l.from === climaxAt && l.to !== climaxAt) return l.to;
  return undefined;
}

/**
 * Distinct location ids that link directly into the climax (in link encounter
 * order), plus whichever one sits on the fastest route when valid costs and a
 * reachable route exist.
 */
export function climaxApproaches(s: Skeleton): {
  ids: string[];
  fastest?: string;
} {
  const locIds = new Set(locationNodes(s).map((n) => n.id));
  const seen = new Set<string>();
  for (const l of s.links) {
    if (!locIds.has(l.from) || !locIds.has(l.to)) continue;
    const id = inboundApproach(l, s.climax.at);
    if (id) seen.add(id);
  }
  const entry = entryNode(s);
  const state =
    entry && entry.id !== s.climax.at ? shortestRouteState(s) : undefined;
  const fastest = state?.best.has(s.climax.at)
    ? state.prev.get(s.climax.at)
    : undefined;
  return {
    ids: [...seen],
    ...(fastest && seen.has(fastest) ? { fastest } : {}),
  };
}

export type RouteClaimIssue =
  | "missing-route"
  | "unreachable-goal"
  | "over-clock"
  | "slower-than-unopposed";

export interface RouteClaimOptions {
  /** Require a single direct link from `fromId` to `toId` (e.g. a revealed shortcut). */
  direct?: boolean;
  /** Flag when an already open unopposed route from `fromId` to the climax is strictly faster. */
  worthTaking?: boolean;
}

export interface RouteClaimCheck {
  ok: boolean;
  issues: RouteClaimIssue[];
  thereCost?: number;
  claimCost?: number;
  onwardCost?: number;
  totalCost?: number;
  unopposedCost?: number;
}

const isDirectLink = (l: SkeletonLink, fromId: string, toId: string): boolean =>
  (l.from === fromId && l.to === toId) ||
  (Boolean(l.twoWay) && l.from === toId && l.to === fromId);

const nonClimaxFilter =
  (fromId: string, climax: string) =>
  (l: SkeletonLink): boolean =>
    fromId === climax
      ? l.from !== climax
      : l.from !== climax && l.to !== climax;

const claimFilterFor = (fromId: string, toId: string, climax: string) =>
  toId === climax ? () => true : nonClimaxFilter(fromId, climax);

function routeClaimIssues(
  walked: Skeleton,
  entry: SkeletonNode | undefined,
  fromId: string,
  toId: string,
  direct: boolean,
): RouteClaimIssue[] {
  const climax = walked.climax.at;
  const issues: RouteClaimIssue[] = [];
  const hasClaim = direct
    ? walked.links.some((l) => isDirectLink(l, fromId, toId))
    : reachableFrom(
        skeletonAdjacency(walked, claimFilterFor(fromId, toId, climax)),
        fromId,
      ).has(toId);
  if (!hasClaim) issues.push("missing-route");

  const canReachFrom =
    Boolean(entry) &&
    reachableFrom(
      skeletonAdjacency(walked, nonClimaxFilter(fromId, climax)),
      entry!.id,
    ).has(fromId);
  const canReachClimax = reachableFrom(skeletonAdjacency(walked), toId).has(
    climax,
  );
  if (!canReachFrom || !canReachClimax) issues.push("unreachable-goal");
  return issues;
}

function resolveClaimPath(
  walked: Skeleton,
  fromId: string,
  toId: string,
  direct: boolean,
): QuickestPath | undefined {
  if (!direct) {
    return quickestPath(
      walked,
      fromId,
      toId,
      claimFilterFor(fromId, toId, walked.climax.at),
    );
  }
  const best = walked.links
    .filter((l) => isDirectLink(l, fromId, toId))
    .sort((a, b) => a.cost! - b.cost!)[0];
  return best ? { cost: best.cost!, links: [best] } : undefined;
}

function findUnopposedBypassCost(
  walked: Skeleton,
  fromId: string,
  toId: string,
  claimedLinks: ReadonlySet<SkeletonLink>,
): number | undefined {
  const climax = walked.climax.at;
  return quickestPath(
    walked,
    fromId,
    climax,
    (l) =>
      !l.gatedBy &&
      !claimedLinks.has(l) &&
      (toId === climax || (l.from !== toId && l.to !== toId)),
  )?.cost;
}

/**
 * Evaluate whether a prose claim of a route from `fromId` to `toId` is valid
 * on the skeleton's travelled graph, fits inside the clock, and is not slower
 * than an already open unopposed way to the climax (#6301).
 */
export function evaluateRouteClaim(
  s: Skeleton,
  fromId: string,
  toId: string,
  options: RouteClaimOptions = {},
): RouteClaimCheck {
  const locIds = new Set(locationNodes(s).map((n) => n.id));
  if (!locIds.has(fromId) || !locIds.has(toId) || fromId === toId) {
    return { ok: false, issues: ["missing-route"] };
  }

  const walked: Skeleton = { ...s, links: travelLinks(s) };
  const entry = entryNode(s);
  const direct = Boolean(options.direct);
  const issues = routeClaimIssues(walked, entry, fromId, toId, direct);
  if (!entry || !walked.links.every(hasValidCost) || !hasTravelTimes(s)) {
    return { ok: issues.length === 0, issues };
  }

  const climax = s.climax.at;
  const therePath = quickestPath(
    walked,
    entry.id,
    fromId,
    nonClimaxFilter(fromId, climax),
  );
  const claimPath = resolveClaimPath(walked, fromId, toId, direct);
  const onwardPath = quickestPath(walked, toId, climax);
  if (!therePath || !claimPath || !onwardPath) {
    return { ok: issues.length === 0, issues };
  }

  const totalCost = therePath.cost + claimPath.cost + onwardPath.cost;
  if (s.clock.length > 0 && totalCost >= s.clock.length) {
    issues.push("over-clock");
  }

  let unopposedCost: number | undefined;
  if (options.worthTaking) {
    const bypass = findUnopposedBypassCost(
      walked,
      fromId,
      toId,
      new Set(claimPath.links),
    );
    if (bypass !== undefined && bypass < claimPath.cost + onwardPath.cost) {
      issues.push("slower-than-unopposed");
      unopposedCost = bypass;
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    thereCost: therePath.cost,
    claimCost: claimPath.cost,
    onwardCost: onwardPath.cost,
    totalCost,
    ...(unopposedCost !== undefined ? { unopposedCost } : {}),
  };
}
