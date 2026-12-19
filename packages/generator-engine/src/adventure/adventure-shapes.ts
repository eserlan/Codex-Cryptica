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
import {
  type Skeleton,
  type SkeletonNode,
  minConclusionClues,
} from "./adventure-skeleton";

export const SKELETON_SHAPE_IDS = [
  "clue-web",
  "hub-and-spokes",
  "funnel",
  "loop",
  "race",
  "siege",
  "heist",
  "layered-descent",
] as const;

export type SkeletonShapeId = (typeof SKELETON_SHAPE_IDS)[number];
type Role = SkeletonNode["role"];
type Edge = readonly [number, number];

/** The fewest places a skeleton can have and still offer two ways in. */
const MIN_SHAPE_LOCATIONS = 3;

interface ShapeDef {
  label: string;
  description: string;
  suits: string;
  clockUnit: string;
  /** Role of a place between the entry (0) and the objective (n - 1). */
  middleRole: (index: number) => Role;
  /** Links as index pairs, lower index first; 0 is the entry, n - 1 the objective. */
  edges: (n: number) => Edge[];
  /** The one link that needs a key, if the shape has a lock. */
  lock?: (n: number) => Edge;
  conclusions: readonly string[];
  midpoint: { kind: "conclusion" | "action"; ref: string };
  objectiveNeeds: string;
}

const triangle = (): Edge[] => [
  [0, 1],
  [1, 2],
  [0, 2],
];

/**
 * Two lanes from the entry to the objective. `first` is how many places the
 * first lane has before the objective; the rest are in the second lane.
 */
function lanes(n: number, first: number): Edge[] {
  const edges: Edge[] = [];
  let prev = 0;
  for (let i = 1; i <= first; i++) edges.push([prev, (prev = i)]);
  edges.push([prev, n - 1]);
  prev = 0;
  for (let i = first + 1; i <= n - 2; i++) edges.push([prev, (prev = i)]);
  edges.push([prev, n - 1]);
  return edges;
}

const balancedLanes = (n: number) => lanes(n, Math.ceil((n - 1) / 2) - 1);

const hubAndSpokes = (n: number): Edge[] => {
  if (n === 3) return triangle();
  const edges: Edge[] = [[0, 1]];
  for (let i = 2; i < n; i++) edges.push([1, i]);
  return [...edges, [0, n - 2], [n - 2, n - 1]];
};

const funnel = (n: number): Edge[] => {
  if (n === 3) return triangle();
  const edges: Edge[] = [
    [0, 1],
    [0, 2],
  ];
  for (let i = 3; i <= n - 2; i++) edges.push([i - 2, i]);
  return [...edges, [n - 3, n - 1], [n - 2, n - 1]];
};

const siege = (n: number): Edge[] =>
  n === 3
    ? triangle()
    : Array.from({ length: n - 2 }, (_, i): Edge[] => [
        [0, i + 1],
        [i + 1, n - 1],
      ]).flat();

const layered = (n: number): Edge[] =>
  Array.from({ length: n - 1 }, (_, i): Edge[] =>
    i + 2 < n
      ? [
          [i, i + 1],
          [i, i + 2],
        ]
      : [[i, i + 1]],
  ).flat();

const SHAPES: Record<SkeletonShapeId, ShapeDef> = {
  "clue-web": {
    label: "Clue web",
    description:
      "Places are linked by what the party learns. Every answer can be found in more than one place.",
    suits: "mysteries and investigations",
    clockUnit: "days",
    middleRole: (i) => (i === 1 ? "hub" : "waypoint"),
    edges: (n) => (n === 3 ? triangle() : [...balancedLanes(n), [1, n - 2]]),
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
    middleRole: (i) => (i === 1 ? "hub" : "waypoint"),
    edges: hubAndSpokes,
    lock: (n) => [1, n - 1],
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
    edges: funnel,
    lock: (n) => [n - 2, n - 1],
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
    edges: balancedLanes,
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
    edges: (n) => lanes(n, Math.min(1, n - 2)),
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
    edges: siege,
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
    edges: balancedLanes,
    lock: (n) => [Math.ceil((n - 1) / 2) - 1, n - 1],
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
    edges: layered,
    lock: (n) => [n - 3, n - 1],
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
}

export const SKELETON_SHAPES: readonly SkeletonShapeInfo[] =
  SKELETON_SHAPE_IDS.map((id) => ({
    id,
    label: SHAPES[id].label,
    description: SHAPES[id].description,
    suits: SHAPES[id].suits,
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

function buildNodes(
  def: ShapeDef,
  n: number,
  scale: AdventureScaleProfile,
): SkeletonNode[] {
  const acts = scale.acts;
  return Array.from({ length: n }, (_, i) => {
    const role: Role =
      i === 0 ? "entry" : i === n - 1 ? "objective" : def.middleRole(i);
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
  const nodes = buildNodes(def, n, scale);
  const conclusions = def.conclusions
    .slice(0, CONCLUSIONS_PER_SCALE[scaleId])
    .map((statement, i) => ({ id: `k${i + 1}`, statement }));
  const clues = buildClues({ nodes, conclusions }, minConclusionClues(scaleId));
  const key = clues.find((c) => c.at === nodeId(1))?.id;
  const lock = def.lock?.(n);
  const links = def.edges(n).map(([a, b]) => ({
    from: nodeId(a),
    to: nodeId(b),
    cost: 1 + Math.floor(rng() * 3),
    ...(lock && key && lock[0] === a && lock[1] === b ? { gatedBy: key } : {}),
  }));
  const base = CLOCK_BASE[scaleId];
  return {
    shape: shapeId,
    nodes,
    links,
    clock: {
      unit: def.clockUnit,
      length: base + Math.floor((rng() * base) / 2),
    },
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
}

/** Sample a shape with the seeded random source, then build its skeleton. */
export function buildRandomSkeleton(
  scaleId: AdventureScaleId,
  rng: Rng,
  options: { locations?: number } = {},
): Skeleton {
  return buildSkeleton(pickSkeletonShape(rng), scaleId, rng, options);
}
