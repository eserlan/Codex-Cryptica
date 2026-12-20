/**
 * Deterministic repair of an adventure skeleton (#6099). Fixes the faults that
 * have one obvious fix, reports every change in plain words, and refuses the
 * rest so the caller can ask the model again.
 */

import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
  type AdventureScaleProfile,
} from "./adventure-scale";
import {
  type Skeleton,
  type SkeletonClue,
  type SkeletonProblem,
  type SkeletonProblemCode,
  blockedGatedLinks,
  entryNode,
  foreshadowEnough,
  hasValidCost,
  independentRoutesIntoClimax,
  isCompleteGraph,
  locationNodes,
  minConclusionClues,
  validateSkeleton,
} from "./adventure-skeleton";
import {
  CLOCK_FIT,
  fitClockLength,
  placesBeforeClimax,
} from "./adventure-skeleton-quality";
import { hopsFromEntry, shortestRouteCost } from "./adventure-skeleton-graph";
import {
  matchingShapes,
  shapeFingerprint,
} from "./adventure-shape-fingerprint";

export interface SkeletonRepairResult {
  ok: boolean;
  /** The repaired skeleton, or an untouched copy of the input when `ok` is false. */
  skeleton: Skeleton;
  /** What was changed, in plain words. Empty when nothing needed fixing. */
  changes: string[];
  /** Why repair was refused. Empty when `ok`. */
  problems: SkeletonProblem[];
}

const MAX_PASSES = 6;

/** Faults with no single obvious fix: the caller must ask for a new skeleton. */
const UNREPAIRABLE: ReadonlySet<SkeletonProblemCode> = new Set([
  "structure",
  "clock",
  "node-count",
  "unreachable-climax",
  "climax-not-objective",
  // Design faults with no one obvious fix (#6119): ask for a new skeleton.
  "dead-end",
  "no-choice",
  "role-position",
]);

type Fixer = (
  s: Skeleton,
  changes: string[],
  profile: AdventureScaleProfile,
) => void;

/** A cost for a link that has none: about an eighth of the clock. */
const defaultCost = (s: Skeleton) =>
  Math.max(1, Math.round(s.clock.length / 8));

function fixUncostedLinks(s: Skeleton, changes: string[]): void {
  const cost = defaultCost(s);
  for (const l of s.links) {
    if (hasValidCost(l)) continue;
    l.cost = cost;
    changes.push(
      `Gave the link ${l.from} to ${l.to} a cost of ${cost} ${s.clock.unit}.`,
    );
  }
}

function fixFewRoutes(s: Skeleton, changes: string[]): void {
  const entry = entryNode(s);
  if (!entry) return;
  const climax = s.climax.at;
  const linked = new Set(
    s.links.flatMap((l) => (l.to === climax ? [l.from] : [])),
  );
  const candidates = locationNodes(s)
    .filter((n) => n.id !== climax && !linked.has(n.id))
    .sort((a, b) => Number(a.id === entry.id) - Number(b.id === entry.id));
  for (const node of candidates) {
    const link = { from: node.id, to: climax, cost: defaultCost(s) };
    const trial: Skeleton = { ...s, links: [...s.links, link] };
    if (isCompleteGraph(trial) || independentRoutesIntoClimax(trial) < 2) {
      continue;
    }
    s.links.push(link);
    changes.push(
      `Added a second way into the climax: a link from ${node.id} to ${climax} costing ${link.cost} ${s.clock.unit}.`,
    );
    return;
  }
}

function fixCompleteGraph(s: Skeleton, changes: string[]): void {
  const order = s.links
    .map((l, i) => ({ l, i }))
    .sort((a, b) => (b.l.cost ?? 0) - (a.l.cost ?? 0) || a.i - b.i);
  for (const { l, i } of order) {
    if (l.gatedBy) continue;
    const trial: Skeleton = { ...s, links: s.links.filter((_, j) => j !== i) };
    if (independentRoutesIntoClimax(trial) < 2) continue;
    s.links.splice(i, 1);
    changes.push(
      `Removed the link ${l.from} to ${l.to} so not every place links to every other.`,
    );
    return;
  }
}

/** Places to put a clue, best first: not the climax, then the climax. */
const cluePlacesInOrder = (s: Skeleton): string[] =>
  locationNodes(s)
    .sort((a, b) => Number(a.id === s.climax.at) - Number(b.id === s.climax.at))
    .map((n) => n.id);

function fixThinConclusions(
  s: Skeleton,
  changes: string[],
  profile: AdventureScaleProfile,
): void {
  const need = minConclusionClues(profile);
  for (const k of s.conclusions) {
    const clues = s.clues.filter((c) => c.supports === k.id);
    const used = new Set(clues.map((c) => c.at));
    if (clues.length >= need && used.size >= need) continue;
    const target = cluePlacesInOrder(s).find((id) => !used.has(id));
    if (!target) continue;
    const moving = clues.length >= need ? clues[clues.length - 1] : undefined;
    if (moving) {
      changes.push(
        `Moved clue ${moving.id} from ${moving.at} to ${target} so conclusion ${k.id} rests on different places.`,
      );
      moving.at = target;
      continue;
    }
    const id = nextClueId(s);
    s.clues.push({
      id,
      at: target,
      supports: k.id,
      foreshadowsMidpoint: false,
    });
    changes.push(
      `Added clue ${id} at ${target} so conclusion ${k.id} has ${need} clues at different places.`,
    );
  }
}

function nextClueId(s: Skeleton): string {
  const taken = new Set(s.clues.map((c) => c.id));
  let n = s.clues.length + 1;
  while (taken.has(`c${n}`)) n++;
  return `c${n}`;
}

function fixForeshadowing(s: Skeleton, changes: string[]): void {
  while (!foreshadowEnough(s)) {
    const marked = s.clues.filter((c) => c.foreshadowsMidpoint);
    const places = new Set(marked.map((c) => c.at));
    const supports = new Set(marked.map((c) => c.supports));
    const open = s.clues.filter((c) => !c.foreshadowsMidpoint);
    // Best first: a new place and a new conclusion, then either.
    const clue =
      open.find((c) => !places.has(c.at) && !supports.has(c.supports)) ??
      open.find((c) => !places.has(c.at)) ??
      open.find((c) => !supports.has(c.supports));
    if (!clue) return;
    clue.foreshadowsMidpoint = true;
    changes.push(
      `Marked clue ${clue.id} at ${clue.at} as foreshadowing the midpoint.`,
    );
  }
}

function fixArrivalMidpoint(s: Skeleton, changes: string[]): void {
  const clue: SkeletonClue | undefined =
    s.clues.find((c) => c.foreshadowsMidpoint) ?? s.clues[0];
  if (!clue) return;
  s.midpoint.trigger = { kind: "clue", ref: clue.id };
  changes.push(
    `Made the midpoint fire when the party finds clue ${clue.id}, not when they arrive.`,
  );
}

/** Move a key found only behind its own lock to the entry, where it can be found first. */
function fixKeyBehindLock(s: Skeleton, changes: string[]): void {
  const entry = entryNode(s);
  if (!entry) return;
  const stuck = new Set(blockedGatedLinks(s).map((l) => l.gatedBy));
  for (const clue of s.clues) {
    if (!stuck.has(clue.id)) continue;
    changes.push(
      `Moved key clue ${clue.id} from ${clue.at} to the entry ${entry.id} so it is not behind its own lock.`,
    );
    clue.at = entry.id;
  }
}

/** Moves nodes in acts this scale does not have into its last act. */
function fixActsOutOfScale(
  s: Skeleton,
  changes: string[],
  profile: AdventureScaleProfile,
): void {
  const lastAct = Math.max(...profile.acts) as Skeleton["nodes"][number]["act"];
  for (const n of s.nodes) {
    if ((profile.acts as readonly number[]).includes(n.act)) continue;
    changes.push(`Moved ${n.id} from act ${n.act} to act ${lastAct}.`);
    n.act = lastAct;
  }
}

/**
 * Costs scaled so the shortest route takes about half the clock, or
 * undefined when rounding would make two different costs equal (and so blur
 * a choice between routes) or still miss the band.
 */
function scaledCosts(s: Skeleton, route: number): number[] | undefined {
  if (!s.links.every(hasValidCost)) return undefined;
  const factor = (s.clock.length * CLOCK_FIT.target) / route;
  const costs = s.links.map((l) => Math.max(1, Math.round(l.cost! * factor)));
  const distinct = new Set(s.links.map((l) => l.cost)).size;
  if (new Set(costs).size < distinct) return undefined;
  const trial = shortestRouteCost({
    ...s,
    links: s.links.map((l, i) => ({ ...l, cost: costs[i] })),
  });
  if (trial === undefined) return undefined;
  const share = trial / s.clock.length;
  return share >= CLOCK_FIT.min && share <= CLOCK_FIT.max ? costs : undefined;
}

/**
 * The clock is what the story promises ("before the sixth bell"), so fit the
 * travel costs to it first; resize the clock only when the costs cannot fit.
 */
function fixClockFit(s: Skeleton, changes: string[]): void {
  const route = shortestRouteCost(s);
  if (route === undefined) return;
  const costs = scaledCosts(s, route);
  if (costs) {
    s.links.forEach((l, i) => {
      l.cost = costs[i];
    });
    changes.push(
      `Scaled the travel costs so the shortest route (was ${route}) uses about half of the ${s.clock.length} ${s.clock.unit} on the clock.`,
    );
    return;
  }
  const length = fitClockLength(route);
  changes.push(
    `Changed the clock from ${s.clock.length} to ${length} ${s.clock.unit} so the shortest route (${route}) uses about half of it.`,
  );
  s.clock.length = length;
}

/** Acts from how far each place is from the entry, so they never go back along a route. */
function fixActOrder(
  s: Skeleton,
  changes: string[],
  profile: AdventureScaleProfile,
): void {
  const hops = hopsFromEntry(s);
  const acts = [...profile.acts].sort((a, b) => a - b);
  const deepest = Math.max(0, ...hops.values());
  const actAt = (hop: number) =>
    acts[
      Math.min(acts.length - 1, Math.floor((hop * acts.length) / (deepest + 1)))
    ]!;
  for (const n of s.nodes) {
    const hop = hops.get(n.id);
    const act =
      n.id === s.climax.at
        ? acts.at(-1)!
        : hop === undefined
          ? n.act
          : actAt(hop);
    if (act === n.act) continue;
    changes.push(
      `Moved ${n.id} from act ${n.act} to act ${act} so acts never go back along a one-way link.`,
    );
    n.act = act;
  }
}

/** Move a clue the party cannot reach before the climax to a place they can. */
function fixObjectiveClues(
  s: Skeleton,
  changes: string[],
  profile: AdventureScaleProfile,
): void {
  const need = minConclusionClues(profile);
  const open = placesBeforeClimax(s);
  for (const k of s.conclusions) {
    const clues = s.clues.filter((c) => c.supports === k.id);
    const used = new Set(clues.filter((c) => open.has(c.at)).map((c) => c.at));
    if (used.size >= need) continue;
    const stranded = clues.filter((c) => !open.has(c.at));
    for (const clue of stranded) {
      const target = [...open].find((id) => !used.has(id));
      if (!target || used.size >= need) break;
      changes.push(
        `Moved clue ${clue.id} from ${clue.at} to ${target} so conclusion ${k.id} can be worked out before the climax.`,
      );
      clue.at = target;
      used.add(target);
    }
  }
}

/**
 * The links are fine but name the wrong shape: when they match exactly one
 * other shape, use that name. Links that match no shape, or several, are left
 * alone, so validation still refuses them and the model is asked again.
 */
function fixShapeLabel(s: Skeleton, changes: string[]): void {
  const matches = matchingShapes(shapeFingerprint(s), locationNodes(s).length);
  if (matches.length !== 1 || matches[0] === s.shape) return;
  changes.push(
    `Renamed the shape from ${s.shape} to ${matches[0]}, which is what its links make.`,
  );
  s.shape = matches[0]!;
}

const FIXERS: Partial<Record<SkeletonProblemCode, Fixer>> = {
  "act-out-of-scale": fixActsOutOfScale,
  "uncosted-link": fixUncostedLinks,
  "few-routes": fixFewRoutes,
  "complete-graph": fixCompleteGraph,
  "thin-conclusion": fixThinConclusions,
  "midpoint-foreshadow": fixForeshadowing,
  "arrival-midpoint": fixArrivalMidpoint,
  "key-behind-lock": fixKeyBehindLock,
  "clock-fit": fixClockFit,
  "act-order": fixActOrder,
  "objective-clues": fixObjectiveClues,
  "shape-mismatch": fixShapeLabel,
};

/**
 * Repair what can be repaired without guessing. Never changes its input.
 * Faults with no single obvious fix (an unreachable climax, a wrong number
 * of places, a bad clock) are refused and returned as `problems`.
 */
export function repairSkeleton(
  input: Skeleton,
  scale: AdventureScaleProfile | AdventureScaleId,
): SkeletonRepairResult {
  const original = structuredClone(input);
  const work = structuredClone(input);
  const changes: string[] = [];
  const profile =
    typeof scale === "string" ? ADVENTURE_SCALE_PROFILES[scale] : scale;
  let problems = validateSkeleton(work, profile);
  for (let pass = 0; pass < MAX_PASSES && problems.length > 0; pass++) {
    if (problems.some((p) => UNREPAIRABLE.has(p.code))) break;
    const before = changes.length;
    for (const code of new Set(problems.map((p) => p.code))) {
      FIXERS[code]?.(work, changes, profile);
    }
    if (changes.length === before) break;
    problems = validateSkeleton(work, profile);
  }
  return problems.length === 0
    ? { ok: true, skeleton: work, changes, problems: [] }
    : { ok: false, skeleton: original, changes: [], problems };
}
