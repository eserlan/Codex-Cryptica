/**
 * Design checks for a skeleton's graph (#6119): beyond "valid", is it a good
 * adventure? Clock fit, acts in order, no purposeless dead ends, a real
 * choice, clues the objective needs, and roles that match their position.
 * Called by `validateSkeleton` once the basic checks pass.
 */

import {
  type QuickestPath,
  cheapestLink,
  entryNode,
  hasValidCost,
  locationNodes,
  quickestPath,
  reachWithKeys,
  reachableFrom,
  shortestRouteCost,
  skeletonAdjacency,
  storyLinks,
  undirectedNeighbours,
} from "./adventure-skeleton-graph";
import type {
  Skeleton,
  SkeletonLink,
  SkeletonProblem,
  SkeletonProblemCode,
} from "./adventure-skeleton";

/**
 * How much of the clock the shortest route may use. Under 30% there is no
 * pressure; over 80% there is no slack to explore, make a choice or recover.
 * A repaired clock aims for the middle, 55%.
 */
export const CLOCK_FIT = { min: 0.3, max: 0.8, target: 0.55 } as const;

const problem = (
  code: SkeletonProblemCode,
  message: string,
): SkeletonProblem => ({ code, message });

/** A clock length that puts a route of this cost at the target share. */
export const fitClockLength = (routeCost: number): number =>
  Math.max(1, Math.ceil(routeCost / CLOCK_FIT.target));

export function clockFitProblems(s: Skeleton): SkeletonProblem[] {
  const route = shortestRouteCost(s);
  if (route === undefined || !(s.clock.length > 0)) return [];
  const share = route / s.clock.length;
  if (share >= CLOCK_FIT.min && share <= CLOCK_FIT.max) return [];
  const pct = Math.round(share * 100);
  return [
    problem(
      "clock-fit",
      `the shortest route takes ${route} of the ${s.clock.length} ${s.clock.unit} on the clock (${pct}%); it should take between ${CLOCK_FIT.min * 100}% and ${CLOCK_FIT.max * 100}%`,
    ),
  ];
}

/** The quickest route without a long way round, or the quickest there is. */
function directCost(s: Skeleton): number | undefined {
  const entry = entryNode(s)?.id;
  if (!entry || s.links.some((l) => !hasValidCost(l))) return undefined;
  const { at } = s.climax;
  return (
    quickestPath(s, entry, at, (l) => !l.long) ?? quickestPath(s, entry, at)
  )?.cost;
}

/** Cost of the quickest route to the climax that uses this link. */
function costThrough(s: Skeleton, link: SkeletonLink): number {
  const entry = entryNode(s)!.id;
  const along = (from: string, to: string) => {
    const there = quickestPath(s, entry, from)?.cost ?? Infinity;
    const onward = quickestPath(s, to, s.climax.at)?.cost ?? Infinity;
    return there + link.cost! + onward;
  };
  const out = along(link.from, link.to);
  return link.twoWay ? Math.min(out, along(link.to, link.from)) : out;
}

/** Long ways round that are as quick as the quickest route without one. */
function quickLongWays(s: Skeleton, direct: number): SkeletonLink[] {
  return s.links.filter((l) => l.long && costThrough(s, l) <= direct);
}

const withCost = (s: Skeleton, link: SkeletonLink, cost: number): Skeleton => ({
  ...s,
  links: s.links.map((l) => (l === link ? { ...l, cost } : l)),
});

/**
 * Routes a party must have time for: one that never opens a lock, and one that
 * calls at each place on its way to the climax, side trips included (#6281).
 * A place out of reach has no point, least of all the one where the
 * objective's target is found. The way to a place never crosses the climax.
 * `s` holds the links {@link asTravelled}, so side trips have a way back.
 */
function routesToFit(s: Skeleton): QuickestPath[] {
  const entry = entryNode(s);
  if (!entry) return [];
  const { at } = s.climax;
  const calls = locationNodes(s)
    .filter((n) => n !== entry && n.id !== at)
    .map((n) => {
      const there = quickestPath(
        s,
        entry.id,
        n.id,
        (l) => l.from !== at && l.to !== at,
      );
      const onward = quickestPath(s, n.id, at);
      return there && onward
        ? {
            cost: there.cost + onward.cost,
            links: [...there.links, ...onward.links],
          }
        : undefined;
    });
  return [quickestPath(s, entry.id, at, (l) => !l.gatedBy), ...calls].filter(
    (r) => r !== undefined,
  );
}

const asTravelled = (s: Skeleton): Skeleton => ({
  ...s,
  links: storyLinks(s),
});

/** The time a long delay spends, given what the fastest route leaves to spare. */
export function longDelay(slack: number): number {
  const step = slack < 1 ? 0.25 : 0.5;
  return Math.max(step, Math.round(slack / 4 / step) * step);
}

/**
 * The time a route may take and still leave room for one long delay (#6271).
 * A route that uses the whole clock reaches the climax as time runs out.
 */
export function timeForRoute(s: Skeleton): number {
  const slack = s.clock.length - (shortestRouteCost(s) ?? 0);
  return s.clock.length - (slack > 0 ? longDelay(slack) : 0);
}

const routesFitIn = (s: Skeleton, time: number): boolean =>
  routesToFit(asTravelled(s)).every((r) => r.cost <= time);

/**
 * How well the routes a party must have time for fit the clock: 2 with room
 * for a long delay, 1 with none to spare, 0 when one takes longer.
 */
export function clockRoom(s: Skeleton): 0 | 1 | 2 {
  if (routesFitIn(s, timeForRoute(s))) return 2;
  return routesFitIn(s, s.clock.length) ? 1 : 0;
}

/**
 * Shorten the longest long way round by one step, while it stays slower than
 * the quickest route. A place on a loop is reached by going back when its way
 * on is too long, and then no link of that route is the one to shorten (#6341).
 */
function shortenLongWay(
  s: Skeleton,
  walked: Skeleton,
  direct: number,
  step: number,
): Skeleton | undefined {
  const own = s.links
    .filter(
      (l, i) =>
        l.long &&
        l.cost! - step >= step &&
        costThrough(walked, walked.links[i]!) - direct - step >= step,
    )
    .sort((a, b) => b.cost! - a.cost!)[0];
  return own && withCost(s, own, own.cost! - step);
}

/** Shorten one link of a route that takes longer than `time`, without making a new quickest route. */
function shortenOverrun(
  s: Skeleton,
  direct: number,
  step: number,
  time: number,
): Skeleton | undefined {
  const walked = asTravelled(s);
  let late = false;
  for (const route of routesToFit(walked)) {
    const over = route.cost - time;
    if (over <= 0) continue;
    late = true;
    const longest = [...route.links].sort((a, b) => b.cost! - a.cost!);
    for (const link of longest) {
      const spare = costThrough(walked, link) - direct - (link.long ? step : 0);
      // A side trip uses the same link there and back.
      const uses = route.links.filter((l) => l === link).length;
      const cut = Math.min(
        Math.ceil(over / uses / step) * step,
        link.cost! - step,
        spare,
      );
      if (cut >= step) {
        const own = s.links[walked.links.indexOf(link)]!;
        return withCost(s, own, link.cost! - cut);
      }
    }
  }
  return late ? shortenLongWay(s, walked, direct, step) : undefined;
}

/**
 * Travel costs that keep the plan's promises: every long way round is slower
 * than the quickest route without one, and the party has time to call at any
 * place, side trips included, with one long delay, where the clock allows it.
 * The quickest route keeps its cost, and so does the clock's fit.
 */
export function balanceRoutes(
  s: Skeleton,
  step = 1,
  leaveRoom = true,
): Skeleton {
  const direct = directCost(s);
  if (direct === undefined) return s;
  let out = s;
  for (let link; (link = quickLongWays(out, direct)[0]);) {
    const short = direct - costThrough(out, link) + step;
    out = withCost(out, link, link.cost! + short);
  }
  // The clock itself first, so asking for room never costs a route its fit.
  const { length } = s.clock;
  const limits = leaveRoom ? [length, timeForRoute(out)] : [length];
  for (const time of limits) {
    for (let next; (next = shortenOverrun(out, direct, step, time));) {
      out = next;
    }
  }
  return out;
}

export function longWayProblems(s: Skeleton): SkeletonProblem[] {
  const direct = directCost(s);
  return direct !== undefined && quickLongWays(s, direct).length > 0
    ? [
        problem(
          "long-way",
          "a way marked as the long way round is as quick as the quickest route without it",
        ),
      ]
    : [];
}

export function actOrderProblems(s: Skeleton): SkeletonProblem[] {
  const act = new Map(s.nodes.map((n) => [n.id, n.act]));
  return s.links
    .filter((l) => !l.twoWay && act.get(l.to)! < act.get(l.from)!)
    .map((l) =>
      problem(
        "act-order",
        `the one-way link ${l.from} to ${l.to} goes back from act ${act.get(l.from)} to act ${act.get(l.to)}`,
      ),
    );
}

/** Whether `from` can reach the climax without passing through `avoid`. */
function reachesClimax(s: Skeleton, from: string, avoid?: string): boolean {
  const adj = skeletonAdjacency(s);
  if (avoid) adj.set(avoid, new Set());
  return reachableFrom(adj, from).has(s.climax.at);
}

/** Places on at least one route from the entry to the climax that visits no place twice. */
function onSomeRoute(
  adj: Map<string, Set<string>>,
  from: string,
  climax: string,
): Set<string> {
  const on = new Set<string>();
  const walk = (at: string, path: string[]) => {
    if (at === climax) {
      for (const p of path) on.add(p);
      return;
    }
    for (const next of adj.get(at) ?? []) {
      if (!path.includes(next)) walk(next, [...path, next]);
    }
  };
  walk(from, [from]);
  return on;
}

/**
 * Side trips (#6147): places the party can reach that lie on no route from
 * the entry to the climax, so going there is a detour for whatever it holds.
 * A two-way spoke counts even though the party can walk back from it, and so
 * does a one-way dead end that holds a clue.
 */
export function sideTrips(s: Skeleton): string[] {
  const entry = entryNode(s);
  if (!entry) return [];
  const adj = skeletonAdjacency(s);
  const fromEntry = reachableFrom(adj, entry.id);
  const routes = onSomeRoute(adj, entry.id, s.climax.at);
  return locationNodes(s)
    .filter(
      (n) =>
        n.id !== s.climax.at &&
        n.id !== entry.id &&
        fromEntry.has(n.id) &&
        !routes.has(n.id),
    )
    .map((n) => n.id);
}

export function deadEndProblems(s: Skeleton): SkeletonProblem[] {
  const entry = entryNode(s);
  if (!entry) return [];
  const adj = skeletonAdjacency(s);
  const fromEntry = reachableFrom(adj, entry.id);
  const holdsClue = new Set(s.clues.map((c) => c.at));
  return locationNodes(s).flatMap((n) => {
    if (n.id === s.climax.at || n.id === entry.id) return [];
    if (!fromEntry.has(n.id)) {
      return [problem("dead-end", `${n.id} cannot be reached from the entry`)];
    }
    // A place holding a clue may be a dead end: the reward is the clue.
    return reachesClimax(s, n.id) || holdsClue.has(n.id)
      ? []
      : [
          problem(
            "dead-end",
            `${n.id} leads nowhere: there is no way on from it to the climax, and it holds no clue`,
          ),
        ];
  });
}

/** What a party weighs when it picks between two ways on. */
function optionKey(s: Skeleton, from: string, to: string): string {
  const link = cheapestLink(s, from, to);
  const clues = s.clues
    .filter((c) => c.at === to)
    .map((c) => c.id)
    .sort();
  return [link?.cost ?? "", link?.gatedBy ?? "", clues.join("+")].join("|");
}

/** Places with two ways on towards the climax that differ in cost, lock or clues. */
export function choicePoints(s: Skeleton): string[] {
  const adj = skeletonAdjacency(s);
  return locationNodes(s)
    .filter((n) => {
      const ways = [...(adj.get(n.id) ?? [])].filter(
        (to) => to === s.climax.at || reachesClimax(s, to, n.id),
      );
      return new Set(ways.map((to) => optionKey(s, n.id, to))).size >= 2;
    })
    .map((n) => n.id);
}

export function noChoiceProblems(s: Skeleton): SkeletonProblem[] {
  return choicePoints(s).length > 0
    ? []
    : [
        problem(
          "no-choice",
          "no place gives the party a real choice: at least one place needs two ways on that differ in cost, lock or clues",
        ),
      ];
}

/** Places the party can reach, with keys held, before the climax. */
export const placesBeforeClimax = (s: Skeleton): Set<string> => {
  const { reach } = reachWithKeys(s, true);
  reach.delete(s.climax.at);
  return reach;
};

export function objectiveClueProblems(
  s: Skeleton,
  need: number,
): SkeletonProblem[] {
  const open = placesBeforeClimax(s);
  return s.conclusions.flatMap((k) => {
    const places = new Set(
      s.clues
        .filter((c) => c.supports === k.id && open.has(c.at))
        .map((c) => c.at),
    );
    return places.size >= need
      ? []
      : [
          problem(
            "objective-clues",
            `conclusion ${k.id} has clues at only ${places.size} place${places.size === 1 ? "" : "s"} the party can reach before the climax, but ${need} are needed to bring ${s.climax.objectiveNeeds || "what the objective needs"}`,
          ),
        ];
  });
}

function entryAndObjectiveProblems(s: Skeleton): SkeletonProblem[] {
  const entry = entryNode(s);
  const out: SkeletonProblem[] = [];
  if (entry && s.links.some((l) => !l.twoWay && l.to === entry.id)) {
    out.push(
      problem(
        "role-position",
        `the entry ${entry.id} has a one-way link leading into it`,
      ),
    );
  }
  if (s.links.some((l) => !l.twoWay && l.from === s.climax.at)) {
    out.push(
      problem(
        "role-position",
        `the objective ${s.climax.at} has a one-way link leading out of it`,
      ),
    );
  }
  return out;
}

function hubAndGateProblems(s: Skeleton): SkeletonProblem[] {
  const degree = undirectedNeighbours(s);
  const top = Math.max(0, ...[...degree.values()].map((v) => v.size));
  const locked = new Set(
    s.links.flatMap((l) => (l.gatedBy ? [l.from, l.to] : [])),
  );
  return locationNodes(s).flatMap((n) => [
    ...(n.role === "hub" && (degree.get(n.id)?.size ?? 0) < top
      ? [
          problem(
            "role-position",
            `the hub ${n.id} should link to at least as many places as any other place`,
          ),
        ]
      : []),
    ...(n.role === "gate" && !locked.has(n.id)
      ? [
          problem(
            "role-position",
            `the gate ${n.id} should sit next to a locked link`,
          ),
        ]
      : []),
  ]);
}

export const rolePositionProblems = (s: Skeleton): SkeletonProblem[] => [
  ...entryAndObjectiveProblems(s),
  ...hubAndGateProblems(s),
];

export const qualityProblems = (
  s: Skeleton,
  need: number,
): SkeletonProblem[] => [
  ...clockFitProblems(s),
  ...longWayProblems(s),
  ...actOrderProblems(s),
  ...deadEndProblems(s),
  ...noChoiceProblems(s),
  ...objectiveClueProblems(s, need),
  ...rolePositionProblems(s),
];
