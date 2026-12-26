/**
 * The structure stage in fill mode (#6147 PR B). Code builds three varied
 * plans with different shapes (adventure-graph-builder.ts); the model picks
 * the one that suits the premise and writes its words: what each place is,
 * the conclusions, what the objective needs and the midpoint action. The
 * model never draws links, so there is nothing to repair: an unreadable or
 * incomplete reply is asked again, and after that the first plan is used
 * with code wording.
 *
 * Each plan is a whole adventure graph (adventure-plan.ts): the reply also
 * words its factions, and the cast stage fills in its people (#6147 PR 2).
 */

import { midpointPlaces } from "./adventure-journey";
import { readFinaleReason } from "./adventure-finale-reason";
import { type Rng } from "../random-utils";
import {
  type DraftFeedback,
  isAbort,
  readJsonObject,
  throwIfAborted,
  withRetryFeedback,
} from "../staged-runtime";
import { SIDE_TRIP_PURPOSE } from "./adventure-graph-builder";
import {
  type AdventurePlan,
  type PlanFaction,
  buildAdventurePlan,
} from "./adventure-plan";
import { placeStoryPeople, planPeopleText } from "./adventure-plan-cast";
import type { AdventureScaleProfile } from "./adventure-scale";
import { SKELETON_SHAPES, SKELETON_SHAPE_IDS } from "./adventure-shapes";
import { easeLockedRoads, locksCanBeRefused } from "./adventure-locked-roads";
import { type Skeleton, validateSkeleton } from "./adventure-skeleton";
import {
  isWayPastLock,
  locationNodes,
  shortestRouteCost,
} from "./adventure-skeleton-graph";
import {
  CLOCK_FIT,
  balanceRoutes,
  clockRoom,
} from "./adventure-skeleton-quality";
import { NO_TRAVEL_TIMES_RULE } from "./adventure-writing-rules";

const PLAN_LETTERS = ["A", "B", "C"] as const;

export interface PlanClock {
  length: number;
  unit: string;
  /** How long one unit lasts, when it is not ordinary time. */
  unitLasts?: string;
}

/** The plan on the story's clock, its travel costs scaled and rounded to `step`. */
const scaledToClock = (
  s: Skeleton,
  clock: PlanClock,
  factor: number,
  step: number,
): Skeleton => ({
  ...s,
  clock: { ...s.clock, ...clock },
  links: s.links.map((l) => ({
    ...l,
    cost: Math.max(step, Math.round(((l.cost ?? 1) * factor) / step) * step),
  })),
});

/** Time to call at every place comes first, then a lock the party can refuse. */
const roomOnClock = (s: Skeleton): number =>
  clockRoom(s) * 2 + (locksCanBeRefused(s) ? 1 : 0);
const MOST_ROOM = 5;

const CLOCK_FITS = [
  { step: 0.5, leaveRoom: true },
  { step: 0.25, leaveRoom: true },
  { step: 0.5, leaveRoom: false },
  { step: 0.25, leaveRoom: false },
] as const;

/**
 * Put a plan on the situation's own clock (#6147): scale the travel costs so
 * the shortest route takes about {@link CLOCK_FIT.target} of it, in half-unit
 * steps first and falling back to quarter-unit steps for tight (e.g. one-unit)
 * deadlines (#6174), or where only those leave time to call at every place and
 * for one long delay (#6271), and to go round a locked road (#6353). Where
 * nothing leaves that room, the best fit wins.
 * Returns undefined when no step size passes validation, so
 * the caller keeps the code-built clock and records `clockNotFitted`.
 */
export function fitPlanToClock(
  s: Skeleton,
  clock: PlanClock,
  profile: AdventureScaleProfile,
): Skeleton | undefined {
  const route = shortestRouteCost(s);
  if (!route) return undefined;
  const factor = (clock.length * CLOCK_FIT.target) / route;
  let best: { fitted: Skeleton; room: number } | undefined;
  for (const { step, leaveRoom } of CLOCK_FITS) {
    const scaled = scaledToClock(s, clock, factor, step);
    const balanced = balanceRoutes(scaled, step, leaveRoom);
    for (const fitted of [easeLockedRoads(balanced, step), balanced]) {
      if (validateSkeleton(fitted, profile).length > 0) continue;
      const room = roomOnClock(fitted);
      if (room === MOST_ROOM) return fitted;
      if (!best || room > best.room) best = { fitted, room };
    }
  }
  return best?.fitted;
}

/** Bounds on a deadline the reply states: a year of days, a short unit word. */
const MAX_CLOCK_LENGTH = 365;
const MAX_CLOCK_UNIT_CHARS = 24;

/** The reply's clock, when it gives a length in bounds and a short unit. */
function readClock(v: unknown): PlanClock | undefined {
  const c = record(v);
  const length = typeof c.length === "number" ? c.length : Number.NaN;
  const unit = text(c.unit);
  return Number.isFinite(length) &&
    length > 0 &&
    length <= MAX_CLOCK_LENGTH &&
    unit &&
    unit.length <= MAX_CLOCK_UNIT_CHARS
    ? { length, unit }
    : undefined;
}
const MAX_CLOCK_STEPS = 12;
const MAX_UNIT_LASTS_CHARS = 40;
const ORDINARY_TIME =
  /\b(?:seconds?|minutes?|hours?|days?|nights?|dawns?|dusks?|sunsets?|sunrises?|weeks?|months?)\b/i;

/** How long one stage or round lasts, when the unit is not ordinary time and the reply gives one. */
function readUnitLasts(value: unknown, unit: string): string | undefined {
  const lasts = text(value).replace(/[.\s]+$/, "");
  return !ORDINARY_TIME.test(unit) &&
    ORDINARY_TIME.test(lasts) &&
    lasts.length <= MAX_UNIT_LASTS_CHARS
    ? lasts
    : undefined;
}

const MAX_MOVED_BY_CHARS = 160;
const PLAN_ID = /\b[nkcf]\d+\b/i;
const ARRIVAL =
  /\b(?:arriv(?:es?|ing|als?)|reach(?:es)?|enters?|docks?|lands?|approach(?:es)?|appears?)\b/i;

/**
 * What moves an event-driven count (#6311), as a clause after "when". Left out
 * when it leaks a plan id or only says that the next step arrives, which tells
 * the GM nothing.
 */
function readMovedBy(value: unknown): string | undefined {
  const cause = text(value)
    .replace(
      /^(?:it moves\s+)?(?:when(?:ever)?|each time|every time|if)\s+/i,
      "",
    )
    .replace(/[.\s]+$/, "");
  const circular = ARRIVAL.test(cause) && !/\bparty\b/i.test(cause);
  return cause &&
    cause.length <= MAX_MOVED_BY_CHARS &&
    !PLAN_ID.test(cause) &&
    !circular
    ? cause
    : undefined;
}

function readValidClockSteps(value: unknown): number | undefined {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value > 1 &&
    value <= MAX_CLOCK_STEPS
    ? value
    : undefined;
}

/** How the situation's count runs (#6188); left out when the reply doesn't say. */
function readClockRun(
  json: Record<string, unknown>,
): Pick<Skeleton["clock"], "moves" | "movedBy" | "steps"> {
  const moves = text(json.clockMoves);
  if (moves !== "time" && moves !== "events") return {};
  const rawSteps = json.clockSteps;
  const explicitSteps = readValidClockSteps(rawSteps);
  const fallbackSteps =
    moves === "events" && rawSteps == null
      ? readValidClockSteps(record(json.clock).length)
      : undefined;
  const steps = explicitSteps ?? fallbackSteps;
  const movedBy =
    moves === "events" ? readMovedBy(json.clockMovedBy) : undefined;
  return {
    moves,
    ...(movedBy ? { movedBy } : {}),
    ...(steps !== undefined ? { steps } : {}),
  };
}

const DAYS_LONG =
  /\b(?:days?|nights?|dawns?|dusks?|sunsets?|sunrises?|weeks?|fortnights?|months?|moons?|years?)\b/i;

/** Whether a deadline lasts a day or longer, so half of it is no trip across town. */
const lastsDays = ({ length, unit, unitLasts = "" }: PlanClock): boolean =>
  DAYS_LONG.test(unit) ||
  DAYS_LONG.test(unitLasts) ||
  (/^hours?$/i.test(unit) && length >= 24);

/** Travel inside one settlement is too short to set by a deadline of days. */
const readLocal = (
  json: Record<string, unknown>,
  clock: PlanClock,
): Pick<Skeleton["clock"], "local"> =>
  json.oneSettlement === true && lastsDays(clock) ? { local: true } : {};

/** The reply's clock fields: the story's own count, and how it runs. */
function readClockFields(
  json: Record<string, unknown>,
  planClock: PlanClock,
): {
  clock?: PlanClock;
  run: Pick<Skeleton["clock"], "moves" | "movedBy" | "steps" | "local">;
} {
  const run = readClockRun(json);
  // Travel never spends a count that only events move, so it can't set travel times.
  const stated = run.moves === "events" ? undefined : readClock(json.clock);
  if (!stated) {
    return {
      run:
        run.moves === "events"
          ? run
          : { ...run, ...readLocal(json, planClock) },
    };
  }
  const unitLasts = readUnitLasts(json.clockUnitLasts, stated.unit);
  const clock = { ...stated, ...(unitLasts ? { unitLasts } : {}) };
  return {
    // A counted deadline runs on time unless the reply says events move it.
    run: { ...run, moves: "time", ...readLocal(json, clock) },
    clock,
  };
}

const MAX_ATTEMPTS = 2;

/** Three whole plans with different shapes, in seeded order. */
export function buildFillCandidates(
  profile: AdventureScaleProfile,
  rng: Rng,
  minPlaces: number,
): AdventurePlan[] {
  const shapes = [...SKELETON_SHAPE_IDS];
  const picked = PLAN_LETTERS.map(() => {
    const i = Math.floor(rng() * shapes.length);
    return shapes.splice(i, 1)[0]!;
  });
  return picked.map((shape) =>
    buildAdventurePlan(profile.id, rng, { shape, minPlaces }),
  );
}

const factionText = (f: PlanFaction) =>
  `  - ${f.id} (${f.stance}), with a stake in ${f.stakes.join(", ")}`;

function planText(letter: string, plan: AdventurePlan, acts: number): string {
  const s = plan.skeleton;
  const info = SKELETON_SHAPES.find((x) => x.id === s.shape)!;
  const places = locationNodes(s)
    .map((n) => {
      const tag =
        n.purpose === SIDE_TRIP_PURPOSE
          ? "optional side trip"
          : n.id === s.climax.at
            ? "objective, where the climax happens"
            : n.role;
      const find =
        n.id === s.findAt
          ? plan.delivery
            ? `, where the party takes "${plan.delivery.what}"`
            : ", where the party finds who or what the objective asks for"
          : n.id === s.climax.at && plan.delivery
            ? `, at "${plan.delivery.to}", where the party brings "${plan.delivery.what}"`
            : "";
      return `  - ${n.id} (${tag}, act ${n.act}${find})`;
    })
    .join("\n");
  // No travel times: they are fitted to the story's deadline after this reply.
  const routes = s.links
    .map((l) => {
      const notes = [
        ...(isWayPastLock(s, l)
          ? ["another way in, slower and not locked"]
          : l.long
            ? ["long way round"]
            : []),
        ...(l.gatedBy ? [`locked until clue ${l.gatedBy} is found`] : []),
      ];
      return `${l.from} ${l.twoWay ? "↔" : "→"} ${l.to}${notes.length ? ` (${notes.join(", ")})` : ""}`;
    })
    .join("; ");
  const conclusions = s.conclusions
    .map((k) => {
      const clues = s.clues.filter((c) => c.supports === k.id);
      const at = clues.map((c) => c.at);
      const leads = clues.some((c) => c.foreshadowsMidpoint)
        ? " (leads towards the midpoint)"
        : "";
      return `  - ${k.id}, found from clues at ${at.join(", ")}${leads}`;
    })
    .join("\n");
  const { kind, ref } = s.midpoint.trigger;
  const midpoint =
    kind === "action"
      ? 'an action the party takes: write it in "midpointAction"'
      : kind === "conclusion"
        ? `the party working out ${ref}`
        : `the party finding clue ${ref}`;
  const hosts = midpointPlaces(s, acts);
  return `PLAN ${letter}: ${info.label} (${info.description})
Places:
${places}
Routes ("→" is the way the story moves; the party can also walk back along it): ${routes}
Conclusions the party can work out:
${conclusions}
Factions:
${plan.factions.map(factionText).join("\n")}
People, placed by code:
${planPeopleText(plan)}
Midpoint: set off by ${midpoint}.${hosts.length ? ` It can happen at: ${hosts.join(", ")}.` : ""}
Climax at ${s.climax.at}. Clock: ${s.clock.length} ${s.clock.unit}.`;
}

function fillMessage(
  briefing: string,
  contextPrefix: string,
  situation: Record<string, unknown>,
  candidates: readonly AdventurePlan[],
  acts: number,
): string {
  const plans = candidates
    .map((s, i) => planText(PLAN_LETTERS[i]!, s, acts))
    .join("\n\n");
  const threatClause =
    typeof situation.villain === "string" && text(situation.villain) === ""
      ? "The threat is the danger itself (or a person/faction profiting from it when no person leads it) and stands against the party's objective"
      : "The threat is the power behind the hidden truth and loses something specific if the party succeeds";
  return `${contextPrefix}${briefing}

STRUCTURE STAGE: choose a plan and put this adventure's words on it. The plans are fixed: do not add, remove or relink places.

Established so far (fixed):
${JSON.stringify(situation, null, 2)}

${plans}

Choose the plan whose shape suits this premise best. Then, for that plan only:
- "places": for every place id, one line saying what the place is in this adventure and why the party goes there. An optional side trip holds a clue or a reward worth the detour. Fit it to the people at that place: the party meets a named person there and nowhere earlier. The entry is the place where "coldOpen" happens, and the climax place is somewhere else. If "midpointTurn" depends on a site of its own, such as a bridge or causeway, make that site part of one of these places. Each place is a separate site. When the situation happens in one city, town, village or castle, keep every place in or just outside it, such as its districts, buildings and grounds; otherwise the places are a journey apart. Unless the whole adventure happens inside one site, such as a dungeon or a ship, never split one site into two places ("the shrine" and "the vault under the shrine"). If the danger is under or inside a site, that whole site is one place. Do not name the place yet; a later step does.
- "conclusions": for every conclusion id, the specific thing the party can work out, in this premise's own terms (who, what or where), never a question. A conclusion marked "leads towards the midpoint" must point at the midpoint turn established above, so working it out sets the turn up and the turn feels earned, not sprung on the party. If the party must reach someone or something at the climax place, one conclusion says who or what it is, why it is needed and that it is at that place; use one that does not lead towards the midpoint if there is one.
- "factions": for every faction id, one sentence: who they are and what they want, in this premise's terms. Describe them without proper names ("the river guild", not a guild's name); later steps name the people who stand for them. ${threatClause}; the patron wants the party to succeed; a rival wants the same prize for itself. Threat, patron and rival are planning labels: in every field, say what the group is ("the ferrymen", "the upland estates"), never "the rival" or "a rival group".
- "objectiveNeeds": what the party must bring or know to succeed at the objective.
- "finaleOnly": why the objective can only be completed at the climax place, as a short clause that follows "because": what is there and nowhere else, such as "the ward there is the only thing that can seal the vow". If people must agree, say what makes an agreement made anywhere else not count. It must fit the situation and must not be the deadline. Do not name the place or use its id.
- "midpointAction": only when the plan's midpoint is an action: what the party does and what they hope to gain by it, in a short sentence, that only makes sense once they have worked out the conclusions leading towards the midpoint. It must be possible with what the party can find before the climax. If it uses something the party must take first, say so ("once they have the key"), but it never uses what the party takes to bring to the climax, unless it happens where they take it. It must not invent a route absent from "Routes" or slower than an open direct route. Otherwise "".
- "midpointAt": the id of the place where the midpoint turn happens, from the places the plan says can host it. Choose the plan and word the places so that the turn fits there: whoever and whatever it needs is at that place or comes with the party, and the line for that place in "places" says so.
- "clock": if the situation states a deadline as a count ("before the sixth hour", "within three days", "three stages"), the TOTAL count until it runs out, and its unit: { "length": 6, "unit": "hours" }. Multiply steps out: four six-hour steps are { "length": 24, "unit": "hours" }, not 6. Code then fits the plan's travel times to it, so never change the deadline to match the plan. If the situation states no count, or only events move it, null, and the plan's clock is kept.
- "clockMoves": what moves the situation's deadline or count. Answer this even when "clock" is null. "time" if it runs on as time passes (a sunrise, a countdown, an enemy finishing its work, riders or ships arriving one by one), or if the situation doesn't say what moves it. "events" if the situation names what moves it and that is not time — including a numbered count of failures, breaches, system takeovers, losses, strikes, or alarms ("all four failures bring citywide pressure collapse", "three breached seals", a broken promise, an injury, a lost witness). null if nothing runs out: no deadline and no numbered count. "Delay makes it worse" is not a deadline.
- "clockMovedBy": only when "clockMoves" is "events": what the party does or fails to do that moves the count one step, taken from the situation where it says so, as a short clause that follows "when" ("the party breaks a promise in public", "a pumping station fails"). Never the step itself ("another rider arrives"). Otherwise null.
- "clockSteps": how many steps the count has when the situation gives a number ("three stages", "four marks", "all four failures"), otherwise null. Answer this even when "clock" is null.
- "clockUnitLasts": required when the unit in "clock" is a stage, step, round or anything else that is not ordinary time, so the GM knows how long one is. The situation will not say, so decide: a number and a unit of time, such as "about two hours" or "about half a day", that suits the places and the danger. Null only when "clock" is null or its unit is hours, days or the like.
- "oneSettlement": true if every place, as you worded it in "places", is in or just outside the same city, town, village or castle, so the party can walk between any two within a few hours. false if any of them is a longer journey away, such as in the wilds or another settlement.
- ${NO_TRAVEL_TIMES_RULE}.

Return ONLY a JSON object:
{ "plan": "A", "places": { "n1": "" }, "conclusions": { "k1": "" }, "factions": { "f1": "" }, "objectiveNeeds": "", "finaleOnly": "", "midpointAction": "", "midpointAt": "n2", "clock": null, "clockMoves": null, "clockMovedBy": null, "clockSteps": null, "clockUnitLasts": null, "oneSettlement": false }

For a countdown of three stages, the clock fields would be: "clock": { "length": 3, "unit": "stages" }, "clockMoves": "time", "clockSteps": 3, "clockUnitLasts": "about two hours".`;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

interface FillRead {
  /** The chosen plan with the reply's words on it. */
  plan?: AdventurePlan;
  skeleton?: Skeleton;
  problems: string[];
  hasModelWording: boolean;
  hasPremiseWording: boolean;
  /** The situation's deadline as the reply gave it, for {@link fitPlanToClock}. */
  clock?: PlanClock;
}

/** The place the reply gives the midpoint turn, if it is one that can host it (#6351). */
function readMidpointPlace(
  asked: unknown,
  hosts: readonly string[],
): { place: Pick<Skeleton, "midpointAt">; problems: string[] } {
  // With one place to choose from there is nothing to get wrong.
  const midpointAt =
    hosts.length === 1 ? hosts[0] : hosts.find((id) => id === text(asked));
  if (midpointAt) return { place: { midpointAt }, problems: [] };
  return {
    place: {},
    problems:
      hosts.length > 0
        ? [`"midpointAt" must be one of ${hosts.join(", ")} for this plan`]
        : [],
  };
}

/** Put the reply's words on its chosen plan, and list what is missing. */
export function readFill(
  reply: string,
  candidates: readonly AdventurePlan[],
  acts: number,
): FillRead {
  const json = readJsonObject(reply);
  if (!json)
    return {
      problems: ["the reply was not a JSON object"],
      hasModelWording: false,
      hasPremiseWording: false,
    };
  const index = PLAN_LETTERS.indexOf(text(json.plan).toUpperCase() as "A");
  const chosen = candidates[index];
  if (!chosen) {
    return {
      problems: [
        `"plan" must be one of ${PLAN_LETTERS.slice(0, candidates.length).join(", ")}`,
      ],
      hasModelWording: false,
      hasPremiseWording: false,
    };
  }
  const plan = chosen.skeleton;
  const places = record(json.places);
  const conclusions = record(json.conclusions);
  const factions = record(json.factions);
  const needs = text(json.objectiveNeeds);
  const onlyHere = readFinaleReason(json.finaleOnly);
  const action = text(json.midpointAction);
  const turn = readMidpointPlace(json.midpointAt, midpointPlaces(plan, acts));
  const problems = [
    ...locationNodes(plan)
      .filter((n) => !text(places[n.id]))
      .map((n) => `"places" has no line for ${n.id}`),
    ...plan.conclusions
      .filter((k) => !text(conclusions[k.id]))
      .map((k) => `"conclusions" has no statement for ${k.id}`),
    ...chosen.factions
      .filter((f) => !text(factions[f.id]))
      .map((f) => `"factions" has no line for ${f.id}`),
    ...(needs ? [] : ['"objectiveNeeds" is empty']),
    ...(onlyHere
      ? []
      : [
          '"finaleOnly" must be a short clause without place ids, saying why the objective can only be completed at the climax place',
        ]),
    ...(plan.midpoint.trigger.kind === "action" && !action
      ? ['"midpointAction" is empty, but this plan\'s midpoint is an action']
      : []),
    ...turn.problems,
  ];
  const { clock, run: clockRun } = readClockFields(json, plan.clock);
  const worded: Skeleton = {
    ...plan,
    clock: { ...plan.clock, ...clockRun },
    nodes: plan.nodes.map((n) => ({
      ...n,
      purpose: text(places[n.id]) || n.purpose,
    })),
    conclusions: plan.conclusions.map((k) => ({
      ...k,
      statement: text(conclusions[k.id]) || k.statement,
    })),
    midpoint:
      plan.midpoint.trigger.kind === "action" && action
        ? { trigger: { kind: "action", ref: action } }
        : plan.midpoint,
    ...turn.place,
    climax: {
      ...plan.climax,
      objectiveNeeds: needs || plan.climax.objectiveNeeds,
      ...(onlyHere ? { onlyHere } : {}),
    },
  };
  const hasModelWording =
    locationNodes(plan).some((n) => !!text(places[n.id])) ||
    plan.conclusions.some((k) => !!text(conclusions[k.id])) ||
    !!needs ||
    !!onlyHere ||
    (plan.midpoint.trigger.kind === "action" && !!action);
  const hasPremiseWording =
    plan.conclusions.some((k) => !!text(conclusions[k.id])) || !!needs;
  const wordedPlan: AdventurePlan = {
    ...chosen,
    skeleton: worded,
    factions: chosen.factions.map((f) =>
      text(factions[f.id]) ? { ...f, brief: text(factions[f.id]) } : f,
    ),
  };
  return {
    plan: wordedPlan,
    skeleton: worded,
    problems,
    hasModelWording,
    hasPremiseWording,
    ...(clock ? { clock } : {}),
  };
}

export interface FillStageInput {
  complete: (system: string, message: string) => Promise<string>;
  system: string;
  briefing: string;
  contextPrefix: string;
  situation: Record<string, unknown>;
  profile: AdventureScaleProfile;
  /** The fewest places a plan has: the situation's asset places need them. */
  minPlaces: number;
  rng: Rng;
  signal?: AbortSignal;
  onCall?: (attempt: number) => void;
}

export interface FillOutcome {
  skeleton: Skeleton;
  /** The whole chosen plan, factions and people included. */
  plan: AdventurePlan;
  /** The model supplied any wording for the plan. */
  hasModelWording: boolean;
  /** The model supplied conclusions or objective wording for the premise. */
  premiseText: boolean;
  /** The first reply selected a plan and supplied all required wording. */
  validBeforeRepair: boolean;
  retried: boolean;
  /** True when the reply stated a clock that could not be fitted, so the code-built clock was kept. */
  clockNotFitted?: boolean;
}

/** The plan's own clock is not the one the story states, so say nothing of how it runs. */
function withoutClockRun(plan: AdventurePlan): AdventurePlan {
  const { unit, length } = plan.skeleton.clock;
  return {
    ...plan,
    skeleton: { ...plan.skeleton, clock: { unit, length } },
  };
}

const DEADLINE_WORDING =
  /\b(?:before|until|deadline|by (?:dawn|dusk|noon|midnight|nightfall|sunset|sunrise)|runs? out|expires?)\b/i;

/**
 * An uncounted clock moved by time puts the plan's own length on the page, so
 * the objective must really name a deadline: "delay makes it worse" is not one.
 */
function withoutInventedDeadline(
  read: FillRead,
  situation: Record<string, unknown>,
): FillRead {
  const run = read.plan?.skeleton.clock;
  const uncounted = run?.moves === "time" && !run.steps && !read.clock;
  return read.plan &&
    uncounted &&
    !DEADLINE_WORDING.test(text(situation.primaryObjective))
    ? { ...read, plan: withoutClockRun(read.plan) }
    : read;
}

const EVENT_COUNT_WORDS: Readonly<Record<string, number>> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const STATED_EVENT_COUNT_RE =
  /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|1[0-2]|[2-9])\s+(?:failures?|breaches?|collapses?|strikes?|alarms?|losses?|outages?|takeovers?|blackouts?|incidents?|infractions?|violations?|fractures?|ruptures?)\b/i;

function statedEventSteps(objective: string): number | undefined {
  const match = STATED_EVENT_COUNT_RE.exec(objective);
  if (!match?.[1]) return undefined;
  const token = match[1].toLowerCase();
  const parsed = EVENT_COUNT_WORDS[token] ?? Number(token);
  return Number.isInteger(parsed) && parsed > 1 && parsed <= MAX_CLOCK_STEPS
    ? parsed
    : undefined;
}

/**
 * Promote a numbered failure/event countdown stated in `primaryObjective` when
 * the reply omitted `clockMoves` (missing or `null`, never overriding an
 * explicit invalid value like `"luck"` or an explicit `"time"` clock).
 */
function withStatedEventClock(
  read: FillRead,
  json: Record<string, unknown>,
  situation: Record<string, unknown>,
): FillRead {
  if (!read.plan || read.clock || json.clockMoves != null) return read;
  const objectiveSteps = statedEventSteps(text(situation.primaryObjective));
  if (!objectiveSteps) return read;
  const steps = readValidClockSteps(json.clockSteps) ?? objectiveSteps;
  const movedBy = readMovedBy(json.clockMovedBy);
  const { unit, length } = read.plan.skeleton.clock;
  const clock: Skeleton["clock"] = {
    unit,
    length,
    moves: "events",
    steps,
    ...(movedBy ? { movedBy } : {}),
  };
  const skeleton: Skeleton = { ...read.plan.skeleton, clock };
  return {
    ...read,
    skeleton,
    plan: { ...read.plan, skeleton },
  };
}

/** The read plan, on the situation's clock when it fits, if it passes its checks. */
function usablePlan(
  read: FillRead,
  profile: AdventureScaleProfile,
): { plan: AdventurePlan; clockNotFitted: boolean } | undefined {
  if (!read.plan || validateSkeleton(read.plan.skeleton, profile).length > 0)
    return undefined;
  if (!read.clock) {
    // The objective's target was placed after the plan's own costs were set.
    const skeleton = easeLockedRoads(read.plan.skeleton);
    return { plan: { ...read.plan, skeleton }, clockNotFitted: false };
  }
  const fitted = fitPlanToClock(read.plan.skeleton, read.clock, profile);
  return fitted
    ? { plan: { ...read.plan, skeleton: fitted }, clockNotFitted: false }
    : { plan: withoutClockRun(read.plan), clockNotFitted: true };
}

async function requestFillReply(
  input: FillStageInput,
  message: string,
  feedback: DraftFeedback<unknown>,
  attempt: number,
): Promise<string> {
  throwIfAborted(input.signal);
  input.onCall?.(attempt);
  let reply = "";
  try {
    reply = await input.complete(
      input.system,
      withRetryFeedback(message, feedback.problems, feedback.previous),
    );
  } catch (err) {
    throwIfAborted(input.signal);
    if (isAbort(err)) throw err;
  }
  throwIfAborted(input.signal);
  return reply;
}

function toFillOutcome(
  plan: AdventurePlan,
  hasModelWording: boolean,
  premiseText: boolean,
  validBeforeRepair: boolean,
  retried: boolean,
  clockNotFitted: boolean,
): FillOutcome {
  return {
    skeleton: plan.skeleton,
    plan,
    hasModelWording,
    premiseText,
    validBeforeRepair,
    retried,
    ...(clockNotFitted ? { clockNotFitted: true } : {}),
  };
}

/**
 * Ask the model to choose and word a plan, once more naming what is missing,
 * then use the best reply read so far or the first plan with code wording.
 */
export async function runFillStage(
  input: FillStageInput,
): Promise<FillOutcome> {
  const { profile } = input;
  const candidates = buildFillCandidates(
    profile,
    input.rng,
    input.minPlaces,
  ).map((plan) => placeStoryPeople(plan, input.situation, profile.npcs.max));
  const message = fillMessage(
    input.briefing,
    input.contextPrefix,
    input.situation,
    candidates,
    profile.escalationBeats.target,
  );
  let best: AdventurePlan | undefined;
  let bestClockNotFitted = false;
  let bestMissingCount = Number.POSITIVE_INFINITY;
  let bestHasModelWording = false;
  let bestHasPremiseWording = false;
  let validBeforeRepair = false;
  let feedback: DraftFeedback<unknown> = {
    attempt: 0,
    problems: [],
    previous: null,
  };
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const reply = await requestFillReply(input, message, feedback, attempt);
    const read = withStatedEventClock(
      withoutInventedDeadline(
        readFill(reply, candidates, profile.escalationBeats.target),
        input.situation,
      ),
      readJsonObject(reply) ?? {},
      input.situation,
    );
    // Words never change links, but keep the code wording if they would fail.
    const usable = usablePlan(read, profile);
    const complete = !!usable && read.problems.length === 0;
    if (attempt === 0) {
      validBeforeRepair = complete;
    }
    if (complete && usable) {
      return toFillOutcome(
        usable.plan,
        read.hasModelWording,
        read.hasPremiseWording,
        validBeforeRepair,
        attempt > 0,
        usable.clockNotFitted,
      );
    }
    if (usable && read.problems.length < bestMissingCount) {
      best = usable.plan;
      bestClockNotFitted = usable.clockNotFitted;
      bestMissingCount = read.problems.length;
      bestHasModelWording = read.hasModelWording;
      bestHasPremiseWording = read.hasPremiseWording;
    }
    feedback = {
      attempt: attempt + 1,
      problems: read.problems,
      previous: null,
    };
  }
  return best
    ? toFillOutcome(
        best,
        bestHasModelWording,
        bestHasPremiseWording,
        validBeforeRepair,
        true,
        bestClockNotFitted,
      )
    : toFillOutcome(
        candidates[0]!,
        false,
        false,
        validBeforeRepair,
        true,
        false,
      );
}
