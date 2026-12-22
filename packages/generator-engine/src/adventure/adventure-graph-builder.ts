/**
 * Varied adventure plans built in code (#6147). The model used to design the
 * plan and code checked and repaired it; here code builds a plan that is
 * valid by construction and varies the things that made every plan alike:
 * how many ways lead into the climax and how many side trips there are. The
 * model only fills it in.
 *
 * A plan starts from one of the shape templates (adventure-shapes.ts), then
 * takes extra routes into the climax and side trips. Each addition is kept
 * only if the plan still passes every check, the declared shape included,
 * so a shape that cannot take one simply goes without. Every choice comes
 * from the seeded random source: the same seed gives the same plan.
 */

import { pickRandomItems, type Rng } from "../random-utils";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
} from "./adventure-scale";
import {
  buildSkeleton,
  fitCostsToClock,
  pickSkeletonShape,
  shapeLocationRange,
} from "./adventure-shapes";
import {
  type Skeleton,
  type SkeletonLink,
  type SkeletonShapeId,
  validateSkeleton,
} from "./adventure-skeleton";
import { independentRoutesIntoClimax } from "./adventure-skeleton-graph";
import { sideTrips } from "./adventure-skeleton-quality";

/** A seeded shuffle of all the items. */
const shuffled = <T>(items: readonly T[], rng: Rng): T[] =>
  pickRandomItems(items, items.length, rng);

/** The most separate routes into the climax a plan asks for. */
const MAX_ROUTES = 4;

/** The most side trips a plan has at each scale; a one-shot has no room. */
const MAX_SIDE_TRIPS: Record<AdventureScaleId, number> = {
  "one-shot": 0,
  "short-arc": 1,
  "campaign-arc": 2,
};

export const SIDE_TRIP_PURPOSE =
  "A side trip off the routes to the objective: optional, but it holds a clue or a reward worth the detour.";

export interface VariedSkeletonOptions {
  /** The shape to build; picked by the seed when left out. */
  shape?: SkeletonShapeId;
  /** Separate routes into the climax to aim for, 2 to 4. */
  routesIntoClimax?: number;
  /** Side trips to aim for, up to the scale's limit and its place budget. */
  sideTrips?: number;
  /** The fewest places the plan has, within the scale's range. */
  minPlaces?: number;
  /** The places to aim for, side trips included; drawn from the seed when left out. */
  places?: number;
}

/** The first candidate, in seeded order, that still passes every check. */
function firstValid(
  candidates: readonly Skeleton[],
  scaleId: AdventureScaleId,
  rng: Rng,
): Skeleton | undefined {
  return shuffled(candidates, rng).find(
    (c) => validateSkeleton(c, scaleId).length === 0,
  );
}

const maxCost = (s: Skeleton) =>
  Math.max(1, ...s.links.map((l) => l.cost ?? 1));

/** One more separate route into the climax, from a place not yet linked to it. */
function withExtraRoute(
  s: Skeleton,
  scaleId: AdventureScaleId,
  rng: Rng,
): Skeleton | undefined {
  const climax = s.climax.at;
  const routes = independentRoutesIntoClimax(s, MAX_ROUTES);
  const linked = new Set(
    s.links.flatMap((l) =>
      l.to === climax || l.from === climax ? [l.from, l.to] : [],
    ),
  );
  const entry = s.nodes.find((n) => n.role === "entry")!.id;
  const fromEntry = new Set(
    s.links.flatMap((l) =>
      l.from === entry ? [l.to] : l.twoWay && l.to === entry ? [l.from] : [],
    ),
  );
  const cost = maxCost(s);
  const candidates = s.nodes
    .filter((n) => n.id !== climax && !linked.has(n.id))
    .flatMap((n): Skeleton[] => {
      // A long way round, so it is a real alternative rather than a shortcut.
      const into: SkeletonLink = {
        from: n.id,
        to: climax,
        cost,
        long: true,
      };
      // A separate route also needs its own way out of the entry, so offer
      // the pair as well when the entry does not already lead there.
      const out: SkeletonLink = { from: entry, to: n.id, cost, long: true };
      const pairs =
        n.id === entry || fromEntry.has(n.id)
          ? [[into]]
          : [[into], [out, into]];
      return pairs.map((extra) =>
        fitCostsToClock({ ...s, links: [...s.links, ...extra] }),
      );
    })
    .filter((c) => independentRoutesIntoClimax(c, MAX_ROUTES) > routes);
  return firstValid(candidates, scaleId, rng);
}

/** One more side trip: a new place off the routes that holds an extra clue. */
function withSideTrip(
  s: Skeleton,
  scaleId: AdventureScaleId,
  rng: Rng,
): Skeleton | undefined {
  const before = sideTrips(s).length;
  const id = `n${s.nodes.length + 1}`;
  const cost = Math.max(1, Math.round(maxCost(s) / 2));
  const supports = s.conclusions[s.clues.length % s.conclusions.length]!.id;
  const clue = {
    id: `c${s.clues.length + 1}`,
    at: id,
    supports,
    foreshadowsMidpoint: false,
  };
  const objective = s.nodes.at(-1)!;
  const candidates = s.nodes
    .filter((n) => n.id !== s.climax.at)
    .flatMap((anchor) =>
      // Two-way where the shape allows it, else a one-way dead end.
      [true, false].map((twoWay): Skeleton => {
        const node = {
          id,
          kind: "location" as const,
          role: "waypoint" as const,
          purpose: SIDE_TRIP_PURPOSE,
          act: anchor.act,
        };
        const link: SkeletonLink = {
          from: anchor.id,
          to: id,
          cost,
          ...(twoWay ? { twoWay: true } : {}),
        };
        return {
          ...s,
          // The objective stays last.
          nodes: [...s.nodes.slice(0, -1), node, objective],
          links: [...s.links, link],
          clues: [...s.clues, clue],
        };
      }),
    )
    .filter((c) => sideTrips(c).length > before);
  return firstValid(candidates, scaleId, rng);
}

/**
 * A plan for the scale with seeded variety in its shape, its routes into the
 * climax and its side trips. Always passes `validateSkeleton`.
 */
export function buildVariedSkeleton(
  scaleId: AdventureScaleId,
  rng: Rng,
  options: VariedSkeletonOptions = {},
): Skeleton {
  const range = shapeLocationRange(ADVENTURE_SCALE_PROFILES[scaleId]);
  const shape = options.shape ?? pickSkeletonShape(rng);
  // The places the caller needs come first; side trips get what is left.
  const floor = Math.min(
    range.max,
    Math.max(range.min, options.minPlaces ?? 0),
  );
  // The size is drawn evenly across the scale's range, side trips included,
  // so plans of one scale differ in size (#6147).
  const total = Math.min(
    range.max,
    Math.max(
      floor,
      options.places ?? floor + Math.floor(rng() * (range.max - floor + 1)),
    ),
  );
  const maxSide = Math.min(MAX_SIDE_TRIPS[scaleId], total - range.min);
  const wantSide = Math.min(
    maxSide,
    options.sideTrips ?? Math.floor(rng() * (maxSide + 1)),
  );
  const wantRoutes = Math.min(
    MAX_ROUTES,
    options.routesIntoClimax ?? 2 + Math.floor(rng() * (MAX_ROUTES - 1)),
  );
  const locations = total - wantSide;
  let plan = buildSkeleton(shape, scaleId, rng, { locations });
  while (independentRoutesIntoClimax(plan, MAX_ROUTES) < wantRoutes) {
    const next = withExtraRoute(plan, scaleId, rng);
    if (!next) break;
    plan = next;
  }
  for (let i = 0; i < wantSide; i++) {
    const next = withSideTrip(plan, scaleId, rng);
    // A side trip the shape cannot take: rebuild with its place in the base,
    // so the plan still has the size that was drawn.
    if (!next) {
      return buildVariedSkeleton(scaleId, rng, {
        ...options,
        shape,
        places: total,
        sideTrips: i,
        routesIntoClimax: wantRoutes,
      });
    }
    plan = next;
  }
  return plan;
}
