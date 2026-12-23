/**
 * The whole adventure graph, built in code (#6147 PR 1): the places and links
 * of a varied skeleton (adventure-graph-builder.ts), plus the factions and
 * people around them. Code decides who stands where, who belongs to whom and
 * who holds which clue, and checks it as a graph, so the model only names and
 * describes what is already placed. Every choice comes from the seeded
 * random source: the same seed gives the same plan.
 */

import { pickRandomItems, type Rng } from "../random-utils";
import { buildVariedSkeleton } from "./adventure-graph-builder";
import type { Delivery } from "./adventure-delivery";
import {
  ADVENTURE_SCALE_PROFILES,
  type AdventureScaleId,
} from "./adventure-scale";
import {
  type Skeleton,
  type SkeletonShapeId,
  validateSkeleton,
} from "./adventure-skeleton";
import {
  entryNode,
  locationNodes,
  reachWithKeys,
} from "./adventure-skeleton-graph";

/** A seeded shuffle of all the items. */
const shuffled = <T>(items: readonly T[], rng: Rng): T[] =>
  pickRandomItems(items, items.length, rng);

/** What a faction wants from the party: help, a race, or their defeat. */
export const FACTION_STANCES = ["threat", "patron", "rival"] as const;
export type FactionStance = (typeof FACTION_STANCES)[number];

export const NPC_ROLES = ["antagonist", "ally", "rival", "informant"] as const;
export type NpcRole = (typeof NPC_ROLES)[number];

export interface PlanFaction {
  id: string;
  stance: FactionStance;
  /** Places the faction has a stake in: at least two. */
  stakes: string[];
  /** Who they are and what they want, worded for the premise by the model. */
  brief?: string;
}

export interface PlanNpc {
  id: string;
  faction: string;
  role: NpcRole;
  /** The place the party meets them. */
  home: string;
  /** A clue found at their home that they are the source of. */
  holds?: string;
  /** Set on someone the objective hangs on: to be kept safe, or won over. */
  part?: "protect" | "persuade";
  /** Their name, when the situation gives one: the villain and the key people. */
  name?: string;
}

export interface AdventurePlan {
  skeleton: Skeleton;
  factions: PlanFaction[];
  npcs: PlanNpc[];
  /** What the party must take before the climax and bring to it (#6284). */
  delivery?: Delivery;
}

export interface PlanProblem {
  code:
    | "skeleton"
    | "faction-count"
    | "faction-stakes"
    | "faction-without-npc"
    | "threat"
    | "npc-count"
    | "npc-ref"
    | "npc-unreachable"
    | "clue-holder";
  message: string;
}

/** Factions per scale: a threat and a patron, plus a rival where there is room. */
const FACTIONS: Record<AdventureScaleId, { min: number; max: number }> = {
  "one-shot": { min: 2, max: 2 },
  "short-arc": { min: 2, max: 3 },
  "campaign-arc": { min: 3, max: 3 },
};

export interface AdventurePlanOptions {
  /** The shape to build; picked by the seed when left out. */
  shape?: SkeletonShapeId;
  /** The fewest places: the situation's asset places need them. */
  minPlaces?: number;
  /** Places to aim for, side trips included; drawn from the seed when left out. */
  places?: number;
  /** People to place; drawn from the scale's range when left out. */
  npcs?: number;
}

const between = (rng: Rng, min: number, max: number) =>
  min + Math.floor(rng() * (max - min + 1));

/** The threat holds the climax, the patron the entry, a rival what is between. */
function buildFactions(s: Skeleton, count: number, rng: Rng): PlanFaction[] {
  const climax = s.climax.at;
  const entry = entryNode(s)!.id;
  const middle = shuffled(
    locationNodes(s)
      .map((n) => n.id)
      .filter((id) => id !== climax && id !== entry),
    rng,
  );
  // Three places at the least, so a middle place is there unless the plan
  // is a bare triangle; then the entry stands in.
  const pick = (i: number) => middle[i % Math.max(1, middle.length)] ?? entry;
  const factions: PlanFaction[] = [
    { id: "f1", stance: "threat", stakes: [climax, pick(0)] },
    { id: "f2", stance: "patron", stakes: [entry, pick(1)] },
  ];
  if (count > 2) {
    const a = pick(2);
    const b = middle.find((id) => id !== a) ?? entry;
    factions.push({ id: "f3", stance: "rival", stakes: [a, b] });
  }
  return factions.map((f) => ({ ...f, stakes: [...new Set(f.stakes)] }));
}

/**
 * People: the threat's antagonist at the climax, one for every other
 * faction, then informants at the places with clues, each the source of
 * one clue found there.
 */
function buildNpcs(
  s: Skeleton,
  factions: readonly PlanFaction[],
  count: number,
  rng: Rng,
): PlanNpc[] {
  const climax = s.climax.at;
  const entry = entryNode(s)!.id;
  const npcs: PlanNpc[] = [];
  const add = (npc: Omit<PlanNpc, "id">) =>
    npcs.push({ id: `p${npcs.length + 1}`, ...npc });
  for (const f of factions) {
    if (f.stance === "threat") {
      add({ faction: f.id, role: "antagonist", home: climax });
    } else if (f.stance === "patron") {
      add({ faction: f.id, role: "ally", home: entry });
    } else {
      add({ faction: f.id, role: "rival", home: f.stakes[0]! });
    }
  }
  // Clues before the climax, in seeded order, each held by at most one person.
  const open = shuffled(
    s.clues.filter((c) => c.at !== climax),
    rng,
  );
  while (npcs.length < count) {
    const clue = open.shift();
    const home =
      clue?.at ??
      shuffled(
        locationNodes(s).filter((n) => n.id !== climax),
        rng,
      )[0]!.id;
    const faction = factions[Math.floor(rng() * factions.length)]!.id;
    add({
      faction,
      role: "informant",
      home,
      ...(clue ? { holds: clue.id } : {}),
    });
  }
  return npcs;
}

/**
 * A whole adventure graph for the scale: places, links, clues, factions and
 * people. Always passes `validateAdventurePlan`.
 */
export function buildAdventurePlan(
  scaleId: AdventureScaleId,
  rng: Rng,
  options: AdventurePlanOptions = {},
): AdventurePlan {
  const profile = ADVENTURE_SCALE_PROFILES[scaleId];
  const skeleton = buildVariedSkeleton(scaleId, rng, {
    shape: options.shape,
    minPlaces: options.minPlaces,
    places: options.places,
  });
  const { min, max } = FACTIONS[scaleId];
  const factions = buildFactions(skeleton, between(rng, min, max), rng);
  // At least one person per faction, within the scale's range.
  const npcCount = Math.max(
    factions.length,
    Math.min(
      profile.npcs.max,
      options.npcs ?? between(rng, profile.npcs.min, profile.npcs.max),
    ),
  );
  return {
    skeleton,
    factions,
    npcs: buildNpcs(skeleton, factions, npcCount, rng),
  };
}

const problem = (code: PlanProblem["code"], message: string): PlanProblem => ({
  code,
  message,
});

function oneFactionProblems(
  f: PlanFaction,
  npcs: readonly PlanNpc[],
  places: Set<string>,
): PlanProblem[] {
  const out: PlanProblem[] = [];
  const stakes = new Set(f.stakes.filter((id) => places.has(id)));
  if (stakes.size < 2 || stakes.size !== f.stakes.length) {
    out.push(
      problem(
        "faction-stakes",
        `faction ${f.id} needs a stake in at least two different places, all of them places in the plan`,
      ),
    );
  }
  if (!npcs.some((p) => p.faction === f.id)) {
    out.push(
      problem("faction-without-npc", `faction ${f.id} has nobody in it`),
    );
  }
  return out;
}

function factionProblems(
  plan: AdventurePlan,
  scaleId: AdventureScaleId,
  places: Set<string>,
): PlanProblem[] {
  const { factions, npcs } = plan;
  const { min, max } = FACTIONS[scaleId];
  const out: PlanProblem[] = [];
  if (factions.length < min || factions.length > max) {
    out.push(
      problem(
        "faction-count",
        `there are ${factions.length} factions; this scale needs ${min} to ${max}`,
      ),
    );
  }
  const threats = factions.filter((f) => f.stance === "threat");
  if (threats.length !== 1) {
    out.push(problem("threat", "there must be exactly one threat faction"));
  }
  for (const f of factions) out.push(...oneFactionProblems(f, npcs, places));
  for (const f of threats) {
    if (!npcs.some((p) => p.faction === f.id && p.role === "antagonist")) {
      out.push(
        problem("threat", `the threat faction ${f.id} has no antagonist`),
      );
    }
  }
  return out;
}

interface NpcContext {
  s: Skeleton;
  places: Set<string>;
  factionIds: Set<string>;
  reach: Set<string>;
  /** Clues already held, filled in as people are checked. */
  held: Set<string>;
}

function oneNpcProblems(p: PlanNpc, ctx: NpcContext): PlanProblem[] {
  const { s } = ctx;
  if (!ctx.places.has(p.home) || !ctx.factionIds.has(p.faction)) {
    return [
      problem(
        "npc-ref",
        `${p.id} must live at a place in the plan and belong to a faction in it`,
      ),
    ];
  }
  const out: PlanProblem[] = [];
  // Everyone but the antagonist must be met before the climax, and not at it,
  // except the person whose decision the climax turns on.
  const metBefore = ctx.reach.has(p.home) && p.home !== s.climax.at;
  const waitsAtClimax =
    p.role === "antagonist" ||
    (p.part === "persuade" && p.home === s.climax.at);
  if (!waitsAtClimax && !metBefore) {
    out.push(
      problem(
        "npc-unreachable",
        `${p.id} lives at ${p.home}, which the party cannot reach before the climax`,
      ),
    );
  }
  return [...out, ...holderProblems(p, ctx)];
}

/** A held clue is found at the holder's home, and has no other holder. */
function holderProblems(p: PlanNpc, ctx: NpcContext): PlanProblem[] {
  if (p.holds === undefined) return [];
  const clue = ctx.s.clues.find((c) => c.id === p.holds);
  const ok = !!clue && clue.at === p.home && !ctx.held.has(clue.id);
  ctx.held.add(p.holds);
  return ok
    ? []
    : [
        problem(
          "clue-holder",
          `${p.id} can only hold a clue found at their home, and no clue has two holders`,
        ),
      ];
}

function npcProblems(
  plan: AdventurePlan,
  scaleId: AdventureScaleId,
  places: Set<string>,
): PlanProblem[] {
  const { skeleton: s, factions, npcs } = plan;
  const { min, max } = ADVENTURE_SCALE_PROFILES[scaleId].npcs;
  const out: PlanProblem[] = [];
  if (npcs.length < min || npcs.length > max) {
    out.push(
      problem(
        "npc-count",
        `there are ${npcs.length} people; this scale needs ${min} to ${max}`,
      ),
    );
  }
  const ctx: NpcContext = {
    s,
    places,
    factionIds: new Set(factions.map((f) => f.id)),
    reach: reachWithKeys(s, true).reach,
    held: new Set<string>(),
  };
  for (const p of npcs) out.push(...oneNpcProblems(p, ctx));
  return out;
}

/** Everything wrong with the plan as a graph; empty when it is sound. */
export function validateAdventurePlan(
  plan: AdventurePlan,
  scaleId: AdventureScaleId,
): PlanProblem[] {
  const places = new Set(locationNodes(plan.skeleton).map((n) => n.id));
  return [
    ...validateSkeleton(plan.skeleton, scaleId).map((p) =>
      problem("skeleton", p.message),
    ),
    ...factionProblems(plan, scaleId, places),
    ...npcProblems(plan, scaleId, places),
  ];
}
