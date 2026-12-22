/**
 * Design checks for a skeleton's graph (#6119): beyond "valid", is it a good
 * adventure? Clock fit, acts in order, no purposeless dead ends, a real
 * choice, clues the objective needs, and roles that match their position.
 * Called by `validateSkeleton` once the basic checks pass.
 */

import {
  cheapestLink,
  entryNode,
  locationNodes,
  reachWithKeys,
  reachableFrom,
  shortestRouteCost,
  skeletonAdjacency,
  undirectedNeighbours,
} from "./adventure-skeleton-graph";
import type {
  Skeleton,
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

/** Smaller than any travel cost step, so a tie counts as too short. */
const TIE = 1e-6;

/** Whether some route that uses a long way round is as quick as the quickest route without one. */
function longWayIsQuick(s: Skeleton): boolean {
  if (!s.links.some((l) => l.long)) return false;
  const direct = shortestRouteCost({
    ...s,
    links: s.links.filter((l) => !l.long),
  });
  const any = shortestRouteCost({
    ...s,
    links: s.links.map((l) =>
      l.long && l.cost ? { ...l, cost: l.cost - TIE } : l,
    ),
  });
  return direct !== undefined && any !== undefined && any < direct;
}

const changeLongCosts = (s: Skeleton, by: number): Skeleton => ({
  ...s,
  links: s.links.map((l) =>
    l.long && l.cost && l.cost + by > 0 ? { ...l, cost: l.cost + by } : l,
  ),
});

/** Whether a party that never finds a key runs out of time on the way round. */
function wayRoundMissesClock(s: Skeleton): boolean {
  const open = shortestRouteCost({
    ...s,
    links: s.links.filter((l) => !l.gatedBy),
  });
  return open !== undefined && open > s.clock.length;
}

/**
 * Raise the cost of the long ways round until each is slower than the quickest
 * route without one, then lower them again as far as that allows while the way
 * round a lock would run out the clock.
 */
export function fitLongWays(s: Skeleton, step = 1): Skeleton {
  let out = s;
  while (longWayIsQuick(out)) out = changeLongCosts(out, step);
  const longCost = (x: Skeleton) =>
    x.links.reduce((sum, l) => sum + (l.long ? (l.cost ?? 0) : 0), 0);
  while (wayRoundMissesClock(out)) {
    const shorter = changeLongCosts(out, -step);
    if (longCost(shorter) >= longCost(out) || longWayIsQuick(shorter)) break;
    out = shorter;
  }
  return out;
}

const longWayProblems = (s: Skeleton): SkeletonProblem[] =>
  longWayIsQuick(s)
    ? [
        problem(
          "long-way",
          "a way marked as the long way round is as quick as the quickest route without it",
        ),
      ]
    : [];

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
