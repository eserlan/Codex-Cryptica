/**
 * The shape menu (#6099): proven adventure structures, each able to build a
 * skeleton for any scale from a seeded random source. The same seed always
 * gives the same skeleton.
 */

import { type Rng, pickFrom } from "../random-utils";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
  type AdventureScaleProfile,
} from "./adventure-scale";
import { SHAPE_RULES } from "./adventure-shape-fingerprint";
import * as topology from "./adventure-shape-topologies";
import type { LinkSpec } from "./adventure-shape-topologies";
import {
  CLOCK_FIT,
  fitClockLength,
  balanceRoutes,
} from "./adventure-skeleton-quality";
import { easeLockedRoads } from "./adventure-locked-roads";
import { shortestRouteCost } from "./adventure-skeleton-graph";
import {
  SKELETON_SHAPE_IDS,
  type Skeleton,
  type SkeletonLink,
  type SkeletonNode,
  type SkeletonShapeId,
  minConclusionClues,
} from "./adventure-skeleton";

export { SKELETON_SHAPE_IDS, type SkeletonShapeId };

type Role = SkeletonNode["role"];

/** The fewest places a skeleton can have and still offer two ways in. */
const MIN_SHAPE_LOCATIONS = 3;

interface ShapeDef {
  label: string;
  description: string;
  suits: string;
  clockUnit: string;
  /** Role of a place between the entry (0) and the objective (n - 1). */
  middleRole: (index: number) => Role;
  /** The middle place with the most links is the hub. */
  hasHub?: boolean;
  /** The links; see adventure-shape-topologies.ts. */
  links: (n: number) => LinkSpec[];
  /** The place whose clue is the key to the shape's lock, if it has one. */
  keyAt?: (n: number) => number;
  conclusions: readonly string[];
  midpoint: { kind: "conclusion" | "action"; ref: string };
  objectiveNeeds: string;
}

const SHAPES: Record<SkeletonShapeId, ShapeDef> = {
  "clue-web": {
    label: "Clue web",
    description:
      "Places are linked by what the party learns. Every answer can be found in more than one place.",
    suits: "mysteries and investigations",
    clockUnit: "days",
    middleRole: () => "waypoint",
    hasHub: true,
    links: topology.clueWeb,
    conclusions: ["Who is behind it", "How it was done", "What they want next"],
    midpoint: { kind: "conclusion", ref: "k1" },
    objectiveNeeds: "the proof gathered from the clues",
  },
  "hub-and-spokes": {
    label: "Hub and spokes",
    description:
      "One busy place connects the others. The way to the objective is locked until the party finds the key.",
    suits: "cities, markets and settlements",
    clockUnit: "days",
    middleRole: () => "waypoint",
    hasHub: true,
    links: topology.hubAndSpokes,
    keyAt: (n) => (n >= 4 ? 2 : 1),
    conclusions: [
      "Who holds the power",
      "What they are hiding",
      "Who can be turned",
    ],
    midpoint: {
      kind: "action",
      ref: "The party takes a side in the hub's quarrel",
    },
    objectiveNeeds: "the key found in the wider city",
  },
  funnel: {
    label: "Funnel",
    description:
      "Wide choices at the start narrow towards one decisive place. The last approach is guarded.",
    suits: "pursuits, invasions and converging threats",
    clockUnit: "watches",
    middleRole: (i) => (i === 1 ? "approach" : "waypoint"),
    links: topology.funnel,
    conclusions: [
      "Where the enemy is heading",
      "What will stop them",
      "Who is on their side",
    ],
    midpoint: { kind: "action", ref: "The enemy changes course" },
    objectiveNeeds: "the way through the last approach",
  },
  loop: {
    label: "Loop",
    description:
      "Two ways round to the same place, so the party chooses between a short risky route and a long safe one.",
    suits: "journeys and overland trips",
    clockUnit: "days",
    middleRole: () => "waypoint",
    links: topology.loop,
    conclusions: [
      "What waits at the end",
      "Which route is safer",
      "Who else is travelling",
    ],
    midpoint: { kind: "action", ref: "The party commits to one route" },
    objectiveNeeds: "supplies and a safe way across",
  },
  race: {
    label: "Race",
    description:
      "A short fast route and a long safe one, with a rival moving along the other. Time is the enemy.",
    suits: "chases, deadlines and rivals",
    clockUnit: "hours",
    middleRole: (i) => (i === 1 ? "approach" : "waypoint"),
    links: topology.race,
    conclusions: [
      "Where the rival is now",
      "What they are after",
      "How to get ahead",
    ],
    midpoint: { kind: "action", ref: "The rival strikes first" },
    objectiveNeeds: "a lead over the rival",
  },
  siege: {
    label: "Siege or defence",
    description:
      "Several approaches lead to one place that must be held or broken. Each approach can fall or be sealed.",
    suits: "sieges, defences and last stands",
    clockUnit: "watches",
    middleRole: () => "approach",
    links: topology.siege,
    conclusions: [
      "Where the attack will come",
      "What the defences lack",
      "Who will break first",
    ],
    midpoint: { kind: "action", ref: "An approach falls" },
    objectiveNeeds: "the defences the party has prepared",
  },
  heist: {
    label: "Heist plan and twist",
    description:
      "A front way in that is locked and a back way that is long. The plan works until something goes wrong.",
    suits: "heists, infiltrations and thefts",
    clockUnit: "hours",
    middleRole: (i) => (i === 1 ? "gate" : "waypoint"),
    links: topology.heist,
    keyAt: (n) => (n >= 4 ? 2 : 0),
    conclusions: [
      "How the target is guarded",
      "Who is on the inside",
      "What the plan misses",
    ],
    midpoint: { kind: "action", ref: "The plan goes wrong" },
    objectiveNeeds: "a way past the guard and the lock",
  },
  "layered-descent": {
    label: "Layered descent",
    description:
      "Each level leads deeper, with shafts that skip a level. The deepest place holds what the party came for.",
    suits: "dungeons, ruins and deep places",
    clockUnit: "days",
    middleRole: () => "waypoint",
    links: topology.layered,
    conclusions: [
      "What lies at the bottom",
      "Why it was sealed",
      "What wakes as they descend",
    ],
    midpoint: { kind: "action", ref: "The way back is cut off" },
    objectiveNeeds: "the key to the deepest level",
  },
};

const ROLE_PURPOSE: Record<Role, string> = {
  entry: "Where the party starts and first learns what is wrong.",
  hub: "A busy place that connects the others.",
  approach: "One of several ways towards the objective.",
  gate: "A place that guards the way on.",
  waypoint: "A stop on the way that holds a clue.",
  objective: "Where the adventure is decided.",
};

/** Clock length in its unit, before a seeded extra, for each scale. */
const CLOCK_BASE: Record<AdventureScaleId, number> = {
  "one-shot": 6,
  "short-arc": 12,
  "campaign-arc": 24,
};

const CONCLUSIONS_PER_SCALE: Record<AdventureScaleId, number> = {
  "one-shot": 2,
  "short-arc": 2,
  "campaign-arc": 3,
};

export interface SkeletonShapeInfo {
  id: SkeletonShapeId;
  label: string;
  description: string;
  suits: string;
  /** What the links must look like, in plain words. */
  requires: string;
}

export const SKELETON_SHAPES: readonly SkeletonShapeInfo[] =
  SKELETON_SHAPE_IDS.map((id) => ({
    id,
    label: SHAPES[id].label,
    description: SHAPES[id].description,
    suits: SHAPES[id].suits,
    requires: SHAPE_RULES[id].needs,
  }));

/** How many places a shape may have at a scale (the scale's range, never fewer than 3). */
export function shapeLocationRange(scale: AdventureScaleProfile): {
  min: number;
  max: number;
} {
  const { min, max } = scale.keyLocations;
  return { min: Math.max(MIN_SHAPE_LOCATIONS, min), max };
}

/** Pick a shape from the menu using the seeded random source. */
export function pickSkeletonShape(rng: Rng): SkeletonShapeId {
  return pickFrom(SKELETON_SHAPE_IDS, rng);
}

const nodeId = (index: number) => `n${index + 1}`;

/** The middle place with the most links (the first, on a tie). */
function hubIndex(links: readonly LinkSpec[], n: number): number {
  const degree = (i: number) =>
    new Set(
      links.flatMap((l) =>
        l.from === i ? [l.to] : l.to === i ? [l.from] : [],
      ),
    ).size;
  let best = 1;
  for (let i = 2; i <= n - 2; i++) if (degree(i) > degree(best)) best = i;
  return best;
}

function buildNodes(
  def: ShapeDef,
  n: number,
  scale: AdventureScaleProfile,
  links: readonly LinkSpec[],
): SkeletonNode[] {
  const acts = scale.acts;
  const hub = def.hasHub ? hubIndex(links, n) : -1;
  return Array.from({ length: n }, (_, i) => {
    const role: Role =
      i === 0
        ? "entry"
        : i === n - 1
          ? "objective"
          : i === hub
            ? "hub"
            : def.middleRole(i);
    return {
      id: nodeId(i),
      kind: "location" as const,
      role,
      purpose: ROLE_PURPOSE[role],
      act:
        i === n - 1 ? acts.at(-1)! : acts[Math.floor((i * acts.length) / n)]!,
    };
  });
}

/** Clues per conclusion, spread so each conclusion rests on different places. */
function buildClues(s: Pick<Skeleton, "nodes" | "conclusions">, per: number) {
  const places = s.nodes.slice(0, -1);
  // Wider steps spread two clues; three need a step small enough to stay distinct.
  const step =
    per <= 2
      ? Math.ceil(places.length / per)
      : Math.max(1, Math.floor(places.length / per));
  return s.conclusions.flatMap((k, ki) =>
    Array.from({ length: per }, (_, j) => ({
      id: `c${ki * per + j + 1}`,
      at: places[(ki + j * step) % places.length]!.id,
      supports: k.id,
      // The first clue of the first two conclusions are at different places.
      foreshadowsMidpoint: j === 0 && ki < 2,
    })),
  );
}

/**
 * Build a skeleton for a shape at a scale. Costs, clock length and the number
 * of places come from the seeded random source; pass `locations` to fix the
 * number of places.
 */
export function buildSkeleton(
  shapeId: SkeletonShapeId,
  scaleId: AdventureScaleId,
  rng: Rng,
  options: { locations?: number } = {},
): Skeleton {
  const def = SHAPES[shapeId];
  const scale = ADVENTURE_SCALE_PROFILES[scaleId];
  const range = shapeLocationRange(scale);
  const n =
    options.locations ??
    range.min + Math.floor(rng() * (range.max - range.min + 1));
  const specs = def.links(n);
  const nodes = buildNodes(def, n, scale, specs);
  const conclusions = def.conclusions
    .slice(0, CONCLUSIONS_PER_SCALE[scaleId])
    .map((statement, i) => ({ id: `k${i + 1}`, statement }));
  const clues = buildClues({ nodes, conclusions }, minConclusionClues(scaleId));
  const key = clues.find((c) => c.at === nodeId(def.keyAt?.(n) ?? 1))?.id;
  const base = CLOCK_BASE[scaleId];
  const clockLength = base + Math.floor((rng() * base) / 2);
  const links: SkeletonLink[] = specs.map((l) => ({
    from: nodeId(l.from),
    to: nodeId(l.to),
    cost: (1 + Math.floor(rng() * 3)) * (l.long ? 2 : 1),
    ...(l.twoWay ? { twoWay: true } : {}),
    ...(l.long ? { long: true } : {}),
    ...(l.locked && key ? { gatedBy: key } : {}),
  }));
  const skeleton: Skeleton = {
    shape: shapeId,
    nodes,
    links,
    clock: { unit: def.clockUnit, length: clockLength },
    conclusions,
    clues,
    midpoint: {
      trigger:
        def.midpoint.kind === "conclusion"
          ? { kind: "conclusion", ref: conclusions[0]!.id }
          : { kind: "action", ref: def.midpoint.ref },
    },
    climax: { at: nodeId(n - 1), objectiveNeeds: def.objectiveNeeds },
  };
  return fitCostsToClock(skeleton);
}

/**
 * Scale the costs so the shortest route takes about {@link CLOCK_FIT.target}
 * of the clock, then lengthen the clock if rounding left it outside the band.
 * Long ways round are lengthened first, since that can change the shortest route;
 * whole-number scaling then keeps them long, and they are fitted to the clock last.
 */
export function fitCostsToClock(costed: Skeleton): Skeleton {
  const s = balanceRoutes(costed);
  const route = shortestRouteCost(s);
  if (!route) return s;
  const factor = Math.max(
    1,
    Math.round((s.clock.length * CLOCK_FIT.target) / route),
  );
  const links = s.links.map((l) => ({ ...l, cost: l.cost! * factor }));
  const scaled = shortestRouteCost({ ...s, links })!;
  const share = scaled / s.clock.length;
  const inBand = share >= CLOCK_FIT.min && share <= CLOCK_FIT.max;
  return balanceRoutes({
    ...s,
    links,
    clock: {
      ...s.clock,
      length: inBand ? s.clock.length : fitClockLength(scaled),
    },
  });
}

/** Sample a shape with the seeded random source, then build its skeleton. */
export function buildRandomSkeleton(
  scaleId: AdventureScaleId,
  rng: Rng,
  options: { locations?: number } = {},
): Skeleton {
  return easeLockedRoads(
    buildSkeleton(pickSkeletonShape(rng), scaleId, rng, options),
  );
}
