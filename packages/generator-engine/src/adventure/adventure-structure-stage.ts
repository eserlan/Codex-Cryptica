/**
 * The structure stage (#6099): one model call that designs the adventure's
 * structure and no prose. Code checks and repairs the reply; when the model
 * cannot give a usable skeleton, code builds one from the shape menu, so a
 * run never loses its structure and never fails because of this stage.
 */

import { type Rng } from "../random-utils";
import type { AdventureScaleProfile } from "./adventure-scale";
import {
  SKELETON_SHAPES,
  pickSkeletonShape,
  shapeLocationRange,
} from "./adventure-shapes";
import { buildFallbackSkeleton } from "./adventure-structure-fallback";
import {
  type Skeleton,
  SkeletonSchema,
  minConclusionClues,
  validateSkeleton,
} from "./adventure-skeleton";
import {
  FIND_BEAT_RULE,
  ensureFindBeat,
  objectiveNeedsFind,
} from "./adventure-find-target";
import { repairSkeleton } from "./adventure-skeleton-repair";
import { runFillStage } from "./adventure-structure-fill";
import { type AdventurePlan, validateAdventurePlan } from "./adventure-plan";
import { withFindPerson } from "./adventure-plan-cast";
import { requiredClimaxRoutes } from "./adventure-shape-fingerprint";
import {
  type DraftFeedback,
  readJsonObject,
  throwIfAborted,
  isAbort,
  withRetryFeedback,
} from "../staged-runtime";

/** Per-call model settings, sent with one request only. */
export interface StageModelSettings {
  reasoningEffort?: "minimal" | "low" | "medium" | "high" | "xhigh";
  /** A registry model key to use instead of the operation's default. */
  modelKeyOverride?: string;
}

/** What the structure call uses; the writing stages keep the proxy defaults. */
export const STRUCTURE_STAGE_MODEL: StageModelSettings = {
  reasoningEffort: "low",
  modelKeyOverride: "luna-fast",
};

/**
 * The situation is written first, so a deadline it states ("before the sixth
 * bell", "within three days") is already promised to the reader (#6149).
 */
export const CLOCK_FROM_DEADLINE_RULE =
  'If the situation states a deadline as a count ("before the sixth bell", "within three days"), the clock is that count in that unit: "length" 6 and "unit" "bells", or 3 and "days". Fit the link costs to it rather than changing it. If it states no count, use its unit if it names one, otherwise days, hours or watches, and choose the length';

/** Asked for at four places or more, where the plan has room for one (#6147). */
export const SIDE_TRIP_RULE =
  'Include one optional side trip: a place on none of the routes to the objective, reached by a two-way link or a dead end, that holds a clue or a reward named in its "purpose". The party can finish without it but gains by going';

export interface StructureOutcome {
  skeleton: Skeleton;
  /**
   * "built" means code built the skeleton from a shape after the model's
   * failed; "filled" means code built it and the model worded it (#6147).
   */
  source: "model" | "repaired" | "built" | "filled";
  /** The model's first skeleton passed checks with no repair. */
  validBeforeRepair: boolean;
  repairs: string[];
  /** The model was asked a second time. */
  retried: boolean;
  /**
   * The conclusions and objective are the model's, written for this premise.
   * False only when code built the skeleton and no reply could be read.
   */
  premiseText: boolean;
  /** In fill mode: the whole plan, factions and people, sound as a graph. */
  plan?: AdventurePlan;
}

const MAX_ATTEMPTS = 2;

function schemaText(): string {
  return `{
  "shape": "one shape id from the menu",
  "nodes": [
    { "id": "n1", "kind": "location", "role": "entry | hub | approach | gate | waypoint | objective", "purpose": "one line: what this place is for", "act": 1 }
  ],
  "links": [ { "from": "n1", "to": "n2", "cost": 2, "gatedBy": "clue id, only when the way is locked until that clue is found", "twoWay": "true only when the party can also travel back; leave out for a one-way link" } ],
  "clock": { "unit": "days | hours | watches", "length": 12 },
  "conclusions": [ { "id": "k1", "statement": "one short thing the party can work out" } ],
  "clues": [ { "id": "c1", "at": "id of the place where it is found", "supports": "k1", "foreshadowsMidpoint": false } ],
  "midpoint": { "trigger": { "kind": "clue | conclusion | action", "ref": "a clue id, a conclusion id, or a short action" } },
  "climax": { "at": "id of the objective place", "objectiveNeeds": "what the objective needs the party to bring" }
}`;
}

/** The structure-stage message: the premise, the shape menu and the rules. */
export function structureMessage(
  briefing: string,
  contextPrefix: string,
  situation: Record<string, unknown>,
  profile: AdventureScaleProfile,
  suggestedShape: string,
  locations: number,
): string {
  const menu = SKELETON_SHAPES.map(
    (s) =>
      `- ${s.id}: ${s.label}. ${s.description} Suits ${s.suits}. Links: ${s.requires}.`,
  ).join("\n");
  const range = shapeLocationRange(profile);
  const need = minConclusionClues(profile);
  const { acts } = profile;
  return `${contextPrefix}${briefing}

STRUCTURE STAGE: design the adventure's structure only. Write no prose, no names and no descriptions.

Established so far (fixed):
${JSON.stringify(situation, null, 2)}

Choose ONE shape from this menu that suits the premise. Suggested: ${suggestedShape}. Pick another only if the premise clearly needs it.
${menu}

Route counts for the requested ${locations} places: siege needs ${requiredClimaxRoutes("siege", locations)} independent routes into the objective; clue-web needs ${requiredClimaxRoutes("clue-web", locations)}. These are minimums, and each route must use a different final approach.

Rules:
- ${locations} places (kind "location"; ${range.min}-${range.max} allowed), ids n1, n2 and so on. Exactly one has role "entry" (n1) and exactly one has role "objective": that is where the climax happens ("climax.at"). Acts run ${acts.join(", ")}; the objective is in the last act.
- Every node is a place. A clue is found at a place; a person can hand it over there, but people are not nodes.
- Links join two different places. A link is one-way by default: it points from the place the party leaves to the place they reach, and no one-way link leads into the entry or out of the objective. Set "twoWay": true where the shape needs the party to be able to return (a ring, a hub and its spokes, a web of clues). The links must match the chosen shape's "Links" line. Give every link a travel "cost" in the clock's unit; the shortest route from the entry to the objective should take about half of the clock. Do not link every place to every other. There must be at least two separate ways into the objective place (a shape with more approaches, such as a siege or a clue web, has more), and somewhere a real choice between ways that differ in cost, lock or clues.
- Acts never go down along a one-way link. Every place leads on towards the objective unless it holds a clue.
${locations >= 4 ? `- ${SIDE_TRIP_RULE}\n` : ""}- A link may be locked ("gatedBy" a clue id). The clue that opens it must be findable before that link, never behind it.
- "conclusions": ${profile.id === "campaign-arc" ? 3 : 2} things the party can work out. Each is supported by at least ${need} clues at ${need} different places.
- At least two clues, at different places and supporting different conclusions, set "foreshadowsMidpoint": true. The midpoint is set off by a clue, a conclusion or an action, never by arriving somewhere.
${objectiveNeedsFind(situation) ? `${FIND_BEAT_RULE}\n` : ""}- ${CLOCK_FROM_DEADLINE_RULE}

Return ONLY a JSON object with exactly these fields, and no others:
${schemaText()}`;
}

function readSkeleton(reply: string): { skeleton?: Skeleton; error?: string } {
  const json = readJsonObject(reply);
  if (!json) return { error: "the reply was not a JSON object" };
  const parsed = SkeletonSchema.safeParse(json);
  if (parsed.success) return { skeleton: parsed.data };
  const issue = parsed.error.issues[0];
  return {
    error: `the structure is malformed at ${issue?.path.join(".") || "the top"}: ${issue?.message ?? "invalid"}`,
  };
}

export interface StructureStageInput {
  complete: (
    system: string,
    message: string,
    settings?: StageModelSettings,
  ) => Promise<string>;
  system: string;
  briefing: string;
  contextPrefix: string;
  situation: Record<string, unknown>;
  profile: AdventureScaleProfile;
  /** Places the cast should have; the skeleton is built to this when code builds it. */
  locations: number;
  rng: Rng;
  settings?: StageModelSettings;
  signal?: AbortSignal;
  /** Called once per model call, for call counts and progress. */
  onCall?: (attempt: number) => void;
  /**
   * "design" (default): the model designs the plan and code repairs it.
   * "fill": code builds varied plans and the model picks and words one (#6147).
   */
  mode?: StructureMode;
  /** The fewest places a plan needs, in fill mode: the situation's asset places. */
  minPlaces?: number;
}

export type StructureMode = "design" | "fill";

/** Fill mode: code builds the plan, the model picks and words it. */
async function runFilled(
  input: StructureStageInput,
): Promise<StructureOutcome> {
  const filled = await runFillStage({
    complete: (system, message) =>
      input.complete(system, message, input.settings ?? STRUCTURE_STAGE_MODEL),
    system: input.system,
    briefing: input.briefing,
    contextPrefix: input.contextPrefix,
    situation: input.situation,
    profile: input.profile,
    minPlaces: input.minPlaces ?? 0,
    rng: input.rng,
    signal: input.signal,
    onCall: input.onCall,
  });
  const skeleton = withFindBeat(input, filled.skeleton);
  const plan = withFindPerson(
    { ...filled.plan, skeleton },
    input.profile.npcs.max,
  );
  // The find beat only rewords a place, so the plan stays sound; if it ever
  // did not, the cast falls back to writing its own people.
  const sound = validateAdventurePlan(plan, input.profile.id).length === 0;
  return {
    skeleton,
    ...(sound ? { plan } : {}),
    source: filled.hasModelWording ? "filled" : "built",
    validBeforeRepair: filled.validBeforeRepair,
    repairs: [],
    retried: filled.retried,
    premiseText: filled.premiseText,
  };
}

/** Marks the place where the objective's target is found, when it needs one. */
function withFindBeat(input: StructureStageInput, s: Skeleton): Skeleton {
  return objectiveNeedsFind(input.situation) ? ensureFindBeat(s) : s;
}

/**
 * Ask for a skeleton, repair it, ask once more naming what is wrong if repair
 * refuses, then build one from a shape. Cancellation always propagates.
 */
export function runStructureStage(
  input: StructureStageInput,
): Promise<StructureOutcome> {
  return input.mode === "fill" ? runFilled(input) : runDesigned(input);
}

/** Design mode: the model designs the plan and code repairs it. */
async function runDesigned(
  input: StructureStageInput,
): Promise<StructureOutcome> {
  const { profile, signal } = input;
  const suggested = pickSkeletonShape(input.rng);
  const message = structureMessage(
    input.briefing,
    input.contextPrefix,
    input.situation,
    profile,
    suggested,
    input.locations,
  );
  // The last reply that could be read, for the fallback's wording.
  let lastRead: Skeleton | null = null;
  let feedback: DraftFeedback<Skeleton> = {
    attempt: 0,
    problems: [],
    previous: null,
  };
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    throwIfAborted(signal);
    input.onCall?.(attempt);
    let reply: string | null = null;
    try {
      reply = await input.complete(
        input.system,
        withRetryFeedback(message, feedback.problems, feedback.previous),
        input.settings ?? STRUCTURE_STAGE_MODEL,
      );
    } catch (err) {
      throwIfAborted(signal);
      if (isAbort(err)) throw err;
    }
    throwIfAborted(signal);
    const { skeleton, error } = readSkeleton(reply ?? "");
    if (!skeleton) {
      feedback = {
        attempt: attempt + 1,
        problems: [error ?? "the structure could not be read"],
        previous: null,
      };
      continue;
    }
    lastRead = skeleton;
    const problems = validateSkeleton(skeleton, profile);
    if (problems.length === 0) {
      return {
        skeleton: withFindBeat(input, skeleton),
        source: "model",
        validBeforeRepair: true,
        repairs: [],
        retried: attempt > 0,
        premiseText: true,
      };
    }
    const repaired = repairSkeleton(skeleton, profile);
    if (repaired.ok) {
      return {
        skeleton: withFindBeat(input, repaired.skeleton),
        source: "repaired",
        validBeforeRepair: false,
        repairs: repaired.changes,
        retried: attempt > 0,
        premiseText: true,
      };
    }
    feedback = {
      attempt: attempt + 1,
      problems: repaired.problems.map((p) => p.message),
      previous: skeleton,
    };
  }
  const fallback = buildFallbackSkeleton({
    profile,
    rng: input.rng,
    locations: input.locations,
    suggested,
    model: lastRead,
  });
  return {
    skeleton: withFindBeat(input, fallback.skeleton),
    source: "built",
    validBeforeRepair: false,
    repairs: [],
    retried: true,
    premiseText: fallback.premiseText,
  };
}
