/**
 * Adventure skeleton: the structure of an adventure with no prose (#6099).
 *
 * A skeleton names the places, how far apart they are (in clock units), what
 * the party can learn and where, when the story turns and where it ends. Code
 * builds it (adventure-graph-builder.ts) and checks it with `validateSkeleton`
 * before any text is written.
 */

import { z } from "zod";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
  type AdventureScaleProfile,
} from "./adventure-scale";
import {
  blockedGatedLinks,
  entryNode,
  hasValidCost,
  independentRoutesIntoClimax,
  locationNodes,
  reachableFrom,
  skeletonAdjacency,
} from "./adventure-skeleton-graph";
import { shapeMismatchProblems } from "./adventure-shape-fingerprint";
import { qualityProblems } from "./adventure-skeleton-quality";

export {
  blockedGatedLinks,
  entryNode,
  hasValidCost,
  independentRoutesIntoClimax,
  locationNodes,
  reachableFrom,
  skeletonAdjacency,
};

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
      /** The party can travel the link both ways. Absent means one-way, from → to. */
      twoWay: z.boolean().optional(),
      /** A long way round: every route that uses it costs more than the quickest route without one. */
      long: z.boolean().optional(),
      /** A free direct road to the climax, locked after the shape was drawn (#6411). */
      closedShortcut: z.boolean().optional(),
    }),
  ),
  clock: z.object({
    unit: z.string().min(1),
    length: z.number().positive(),
    /** What moves the story's count: time passing, or events such as a broken promise. */
    moves: z.enum(["time", "events"]).optional(),
    /** What the party does or fails to do that moves an event-driven count one step. */
    movedBy: z.string().optional(),
    /** How many steps the story's count has, such as 3 for "three stages". */
    steps: z.number().int().positive().optional(),
    /** How long one unit lasts when it is not ordinary time: a bell, "about two hours". */
    unitLasts: z.string().optional(),
    /** Every place is in or around one settlement, too close for a deadline of days to set travel times. */
    local: z.boolean().optional(),
  }),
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
  climax: z.object({
    at: z.string().min(1),
    objectiveNeeds: z.string(),
    /** Why the objective can be completed nowhere else, as a clause after "because". */
    onlyHere: z.string().min(1).optional(),
  }),
  /** The place before the climax where the party finds who or what the objective asks for. */
  findAt: z.string().min(1).optional(),
  /** The place between the opening and the climax where the midpoint turn happens (#6351). */
  midpointAt: z.string().min(1).optional(),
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
  | "midpoint-foreshadow"
  | "shape-mismatch"
  | "clock-fit"
  | "act-order"
  | "dead-end"
  | "no-choice"
  | "objective-clues"
  | "role-position"
  | "long-way";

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

/** Faults after which the design checks would only add noise. */
const BLOCKING: ReadonlySet<SkeletonProblemCode> = new Set([
  "node-count",
  "clock",
  "unreachable-climax",
  "climax-not-objective",
  "uncosted-link",
]);

/** Every reason a skeleton is not usable, or an empty list when it is. */
export function validateSkeleton(
  skeleton: Skeleton,
  scale: AdventureScaleProfile | AdventureScaleId,
): SkeletonProblem[] {
  const structure = structureProblems(skeleton);
  if (structure.length > 0) return structure;
  const profile = resolveScale(scale);
  const base = [
    ...shapeProblems(skeleton, profile),
    ...reachabilityProblems(skeleton),
    ...clueProblems(skeleton, profile),
  ];
  if (base.some((p) => BLOCKING.has(p.code))) return base;
  return [
    ...base,
    ...shapeMismatchProblems(skeleton),
    ...qualityProblems(skeleton, minConclusionClues(profile)),
  ];
}
