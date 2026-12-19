/**
 * Adventure skeleton: the structure of an adventure with no prose (#6099).
 *
 * A skeleton names the places, how far apart they are (in clock units), what
 * the party can learn and where, when the story turns and where it ends. Code
 * checks it with `validateSkeleton` and fixes the repairable faults with
 * `repairSkeleton` (adventure-skeleton-repair.ts) before any text is written.
 */

import { z } from "zod";
import { countIndependentCrucibleRoutes } from "./adventure-route-independence";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
  type AdventureScaleProfile,
} from "./adventure-scale";

/** The shape menu's ids; a skeleton must declare one of them. */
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

export const SKELETON_ROLES = [
  "entry",
  "hub",
  "approach",
  "gate",
  "waypoint",
  "objective",
] as const;

export const SkeletonSchema = z.object({
  shape: z.enum(SKELETON_SHAPE_IDS),
  nodes: z.array(
    z.object({
      id: z.string().min(1),
      kind: z.enum(["location", "npc"]),
      role: z.enum(SKELETON_ROLES),
      purpose: z.string(),
      act: z.number().int().min(1).max(4),
    }),
  ),
  links: z.array(
    z.object({
      from: z.string().min(1),
      to: z.string().min(1),
      cost: z.number().positive().optional(),
      gatedBy: z.string().min(1).optional(),
    }),
  ),
  clock: z.object({ unit: z.string().min(1), length: z.number().positive() }),
  conclusions: z.array(
    z.object({ id: z.string().min(1), statement: z.string() }),
  ),
  clues: z.array(
    z.object({
      id: z.string().min(1),
      at: z.string().min(1),
      supports: z.string().min(1),
      foreshadowsMidpoint: z.boolean(),
    }),
  ),
  midpoint: z.object({
    trigger: z.object({
      // "arrival" is accepted so a model's reply parses and is then rejected
      // by `validateSkeleton` with a clear reason.
      kind: z.enum(["clue", "conclusion", "action", "arrival"]),
      ref: z.string().min(1),
    }),
  }),
  climax: z.object({ at: z.string().min(1), objectiveNeeds: z.string() }),
});

export type Skeleton = z.infer<typeof SkeletonSchema>;
export type SkeletonNode = Skeleton["nodes"][number];
export type SkeletonLink = Skeleton["links"][number];
export type SkeletonClue = Skeleton["clues"][number];

export type SkeletonProblemCode =
  | "structure"
  | "clock"
  | "node-count"
  | "act-out-of-scale"
  | "unreachable-climax"
  | "climax-not-objective"
  | "few-routes"
  | "key-behind-lock"
  | "complete-graph"
  | "uncosted-link"
  | "thin-conclusion"
  | "arrival-midpoint"
  | "midpoint-foreshadow";

export interface SkeletonProblem {
  code: SkeletonProblemCode;
  message: string;
}

const problem = (
  code: SkeletonProblemCode,
  message: string,
): SkeletonProblem => ({ code, message });

export const MIN_CONCLUSION_CLUES = 2;
/** A Campaign Arc leans on each conclusion harder, so it needs a third clue. */
export const CAMPAIGN_CONCLUSION_CLUES = 3;
export const MIN_MIDPOINT_FORESHADOWS = 2;

export const locationNodes = (s: Skeleton): SkeletonNode[] =>
  s.nodes.filter((n) => n.kind === "location");

export const entryNode = (s: Skeleton): SkeletonNode | undefined =>
  locationNodes(s).find((n) => n.role === "entry");

export const hasValidCost = (link: SkeletonLink): boolean =>
  typeof link.cost === "number" && Number.isFinite(link.cost) && link.cost > 0;

/**
 * Directed adjacency (from → to) over the skeleton's location nodes. Links
 * are the way forward, matching the scenario graph's leads_to edges.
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
  }
  return adj;
}

export function reachableFrom(
  adj: Map<string, Set<string>>,
  start: string,
): Set<string> {
  const seen = new Set<string>([start]);
  const queue = [start];
  while (queue.length > 0) {
    for (const next of adj.get(queue.shift()!) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** How many separate ways (capped at 2) lead from the entry into the climax. */
export function independentRoutesIntoClimax(s: Skeleton): number {
  const entry = entryNode(s);
  return entry
    ? countIndependentCrucibleRoutes(
        skeletonAdjacency(s),
        entry.id,
        s.climax.at,
        2,
      )
    : 0;
}

export function isCompleteGraph(s: Skeleton): boolean {
  const n = locationNodes(s).length;
  const pairs = new Set(s.links.map((l) => [l.from, l.to].sort().join("|")));
  return n >= 4 && pairs.size >= (n * (n - 1)) / 2;
}

/** Clues each conclusion needs, at different places, for a scale. */
export const minConclusionClues = (
  scale: AdventureScaleProfile | AdventureScaleId,
): number =>
  resolveScale(scale).id === "campaign-arc"
    ? CAMPAIGN_CONCLUSION_CLUES
    : MIN_CONCLUSION_CLUES;

/** Distinct places a conclusion's clues are found at. */
export const cluePlaces = (clues: readonly SkeletonClue[]): Set<string> =>
  new Set(clues.map((c) => c.at));

export function resolveScale(
  scale: AdventureScaleProfile | AdventureScaleId,
): AdventureScaleProfile {
  return typeof scale === "string" ? ADVENTURE_SCALE_PROFILES[scale] : scale;
}

function linkStructure(s: Skeleton): string[] {
  const locs = new Set(locationNodes(s).map((n) => n.id));
  const clueIds = new Set(s.clues.map((c) => c.id));
  return s.links.flatMap((l) => {
    const out: string[] = [];
    if (!locs.has(l.from) || !locs.has(l.to) || l.from === l.to) {
      out.push(`link ${l.from} to ${l.to} does not join two different places`);
    }
    if (l.gatedBy && !clueIds.has(l.gatedBy)) {
      out.push(
        `link ${l.from} to ${l.to} is locked by unknown clue ${l.gatedBy}`,
      );
    }
    return out;
  });
}

function clueStructure(s: Skeleton): string[] {
  // Clues are found at places; a person can carry one in prose, but the
  // skeleton pins each clue to a location so "different places" holds.
  const ids = new Set(locationNodes(s).map((n) => n.id));
  const conclusionIds = new Set(s.conclusions.map((c) => c.id));
  return s.clues.flatMap((c) => [
    ...(ids.has(c.at) ? [] : [`clue ${c.id} is at unknown place ${c.at}`]),
    ...(conclusionIds.has(c.supports)
      ? []
      : [`clue ${c.id} supports unknown conclusion ${c.supports}`]),
  ]);
}

function midpointStructure(s: Skeleton): string[] {
  const { kind, ref } = s.midpoint.trigger;
  const known =
    kind === "clue"
      ? s.clues.some((c) => c.id === ref)
      : kind === "conclusion"
        ? s.conclusions.some((c) => c.id === ref)
        : true;
  return known ? [] : [`the midpoint names unknown ${kind} ${ref}`];
}

function structureProblems(s: Skeleton): SkeletonProblem[] {
  const out: string[] = [];
  if (new Set(s.nodes.map((n) => n.id)).size !== s.nodes.length) {
    out.push("node ids must be unique");
  }
  if (locationNodes(s).filter((n) => n.role === "entry").length !== 1) {
    out.push("there must be exactly one entry place");
  }
  if (s.nodes.filter((n) => n.role === "objective").length !== 1) {
    out.push("there must be exactly one objective place");
  }
  if (s.nodes.some((n) => n.role === "objective" && n.kind !== "location")) {
    out.push("the objective must be a place, not a person");
  }
  if (s.conclusions.length === 0) out.push("there are no conclusions");
  if (new Set(s.clues.map((c) => c.id)).size !== s.clues.length) {
    out.push("clue ids must be unique");
  }
  if (new Set(s.conclusions.map((c) => c.id)).size !== s.conclusions.length) {
    out.push("conclusion ids must be unique");
  }
  out.push(...linkStructure(s), ...clueStructure(s), ...midpointStructure(s));
  return out.map((m) => problem("structure", m));
}

function reachabilityProblems(s: Skeleton): SkeletonProblem[] {
  const entry = entryNode(s);
  if (!entry) return [];
  const climax = s.climax.at;
  const out: SkeletonProblem[] = [];
  if (!reachableFrom(skeletonAdjacency(s), entry.id).has(climax)) {
    return [
      problem(
        "unreachable-climax",
        "the climax cannot be reached from the entry",
      ),
    ];
  }
  if (independentRoutesIntoClimax(s) < 2) {
    out.push(
      problem(
        "few-routes",
        "the climax needs at least two independent ways in",
      ),
    );
  }
  out.push(...lockProblems(s));
  return out;
}

/**
 * Links whose key can only be found behind a lock. Explores outwards: a link
 * locked by a clue opens once that clue's place is reachable.
 */
export function blockedGatedLinks(s: Skeleton): SkeletonLink[] {
  const entry = entryNode(s);
  if (!entry) return [];
  const keys = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    const reach = reachableFrom(
      skeletonAdjacency(s, (l) => !l.gatedBy || keys.has(l.gatedBy)),
      entry.id,
    );
    for (const c of s.clues) {
      if (reach.has(c.at) && !keys.has(c.id)) {
        keys.add(c.id);
        grew = true;
      }
    }
  }
  return s.links.filter((l) => l.gatedBy && !keys.has(l.gatedBy));
}

function lockProblems(s: Skeleton): SkeletonProblem[] {
  return blockedGatedLinks(s).map((l) =>
    problem(
      "key-behind-lock",
      `the key to the link ${l.from} to ${l.to} (clue ${l.gatedBy}) can only be found behind that lock`,
    ),
  );
}

/**
 * Enough clues foreshadow the midpoint: at different places, and for different
 * conclusions, so the page can show two separate discoveries leading to it.
 */
export function foreshadowEnough(s: Skeleton): boolean {
  const clues = s.clues.filter((c) => c.foreshadowsMidpoint);
  return (
    cluePlaces(clues).size >= MIN_MIDPOINT_FORESHADOWS &&
    new Set(clues.map((c) => c.supports)).size >=
      Math.min(MIN_MIDPOINT_FORESHADOWS, s.conclusions.length)
  );
}

function clueProblems(
  s: Skeleton,
  profile: AdventureScaleProfile,
): SkeletonProblem[] {
  const out: SkeletonProblem[] = [];
  const need = minConclusionClues(profile);
  for (const k of s.conclusions) {
    const clues = s.clues.filter((c) => c.supports === k.id);
    if (clues.length < need || cluePlaces(clues).size < need) {
      out.push(
        problem(
          "thin-conclusion",
          `conclusion ${k.id} needs at least ${need} clues at different places`,
        ),
      );
    }
  }
  if (!foreshadowEnough(s)) {
    out.push(
      problem(
        "midpoint-foreshadow",
        `at least ${MIN_MIDPOINT_FORESHADOWS} clues at different places, supporting different conclusions, must foreshadow the midpoint`,
      ),
    );
  }
  if (s.midpoint.trigger.kind === "arrival") {
    out.push(
      problem(
        "arrival-midpoint",
        "the midpoint must be set off by a discovery or an action, not by arriving somewhere",
      ),
    );
  }
  return out;
}

function costProblems(s: Skeleton): SkeletonProblem[] {
  return s.links
    .filter((l) => !hasValidCost(l))
    .map((l) =>
      problem(
        "uncosted-link",
        `the link ${l.from} to ${l.to} has no cost in ${s.clock.unit}`,
      ),
    );
}

function shapeProblems(
  s: Skeleton,
  profile: AdventureScaleProfile,
): SkeletonProblem[] {
  const out: SkeletonProblem[] = [];
  const count = locationNodes(s).length;
  const { min, max } = profile.keyLocations;
  if (count < min || count > max) {
    out.push(
      problem(
        "node-count",
        `${count} places is outside ${min}-${max} for this scale`,
      ),
    );
  }
  const lastAct = Math.max(...profile.acts);
  for (const n of s.nodes.filter(
    (n) => !(profile.acts as readonly number[]).includes(n.act),
  )) {
    out.push(
      problem(
        "act-out-of-scale",
        `${n.id} is in act ${n.act}, but this scale ends at act ${lastAct}`,
      ),
    );
  }
  if (!s.clock.unit.trim() || !(s.clock.length > 0)) {
    out.push(problem("clock", "the clock needs a unit and a positive length"));
  }
  if (s.nodes.find((n) => n.role === "objective")?.id !== s.climax.at) {
    out.push(
      problem(
        "climax-not-objective",
        "the climax must be at the objective place",
      ),
    );
  }
  if (isCompleteGraph(s)) {
    out.push(
      problem("complete-graph", "every place links to every other place"),
    );
  }
  return [...out, ...costProblems(s)];
}

/** Every reason a skeleton is not usable, or an empty list when it is. */
export function validateSkeleton(
  skeleton: Skeleton,
  scale: AdventureScaleProfile | AdventureScaleId,
): SkeletonProblem[] {
  const structure = structureProblems(skeleton);
  if (structure.length > 0) return structure;
  const profile = resolveScale(scale);
  return [
    ...shapeProblems(skeleton, profile),
    ...reachabilityProblems(skeleton),
    ...clueProblems(skeleton, profile),
  ];
}
