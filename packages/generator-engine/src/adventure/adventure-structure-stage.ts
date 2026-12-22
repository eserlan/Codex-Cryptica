/**
 * The structure stage (#6099, #6147): code builds three varied plans and one
 * model call picks and words one (adventure-structure-fill.ts). The model
 * never draws links, so nothing needs repairing; when no reply can be read,
 * the first plan is used with code wording, so a run never loses its
 * structure and never fails because of this stage.
 */

import { type Rng } from "../random-utils";
import type { AdventureScaleProfile } from "./adventure-scale";
import { type Skeleton } from "./adventure-skeleton";
import { ensureFindBeat, objectiveNeedsFind } from "./adventure-find-target";
import { type PlanClockRule, runFillStage } from "./adventure-structure-fill";
import { type AdventurePlan, validateAdventurePlan } from "./adventure-plan";
import { withFindPerson } from "./adventure-plan-cast";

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

export interface StructureOutcome {
  skeleton: Skeleton;
  /**
   * "filled": code built the plan and the model worded it. "built": no reply
   * could be used, so the plan keeps its code wording.
   */
  source: "built" | "filled";
  /** The first reply picked a plan and gave all its wording. */
  validBeforeRepair: boolean;
  /** The model was asked a second time. */
  retried: boolean;
  /**
   * The conclusions and objective are the model's, written for this premise.
   * False only when no reply could be read.
   */
  premiseText: boolean;
  /** The reply stated a clock that could not be fitted, so the code-built clock was kept. */
  clockNotFitted?: boolean;
  /** How the countdown moves, when the reply stated it (#6188). */
  clockRule?: PlanClockRule;
  /** The whole plan, factions and people, when it is sound as a graph. */
  plan?: AdventurePlan;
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
  rng: Rng;
  settings?: StageModelSettings;
  signal?: AbortSignal;
  /** Called once per model call, for call counts and progress. */
  onCall?: (attempt: number) => void;
  /** The fewest places a plan needs: the situation's asset places. */
  minPlaces?: number;
}

/**
 * Code builds varied plans, the model picks one and words it (#6147).
 * Cancellation always propagates.
 */
export async function runStructureStage(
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
    retried: filled.retried,
    premiseText: filled.premiseText,
    ...(filled.clockNotFitted ? { clockNotFitted: true } : {}),
    ...(filled.clockRule ? { clockRule: filled.clockRule } : {}),
  };
}

/** Marks the place where the objective's target is found, when it needs one. */
function withFindBeat(input: StructureStageInput, s: Skeleton): Skeleton {
  return objectiveNeedsFind(input.situation) ? ensureFindBeat(s) : s;
}
