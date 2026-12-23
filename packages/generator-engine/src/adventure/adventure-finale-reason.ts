/**
 * Why the objective can only be completed at the final place. The structure
 * stage gives the reason and code puts it in the objective with the place's
 * name, so the later stages, the review and the GM all read the same rule.
 * Without it, an agreement between two people met at the start could be made
 * on the spot and the finale skipped.
 */

import type { Skeleton } from "./adventure-skeleton";

type Json = Record<string, unknown>;

const MAX_REASON_CHARS = 240;
const PLAN_ID = /\b[nkcfp]\d+\b/i;

/** The reply's reason as a clause after "because", or undefined when unusable. */
export function readFinaleReason(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const reason = value
    .trim()
    .replace(/^because\b\s*/i, "")
    .replace(/[.\s]+$/, "");
  return reason && reason.length <= MAX_REASON_CHARS && !PLAN_ID.test(reason)
    ? reason
    : undefined;
}

/** The situation with the reason added to its objective. */
export function withFinaleReason<T extends Json>(
  situation: T,
  skeleton: Skeleton,
  place: string | undefined,
): T {
  const { onlyHere } = skeleton.climax;
  const objective = situation.primaryObjective;
  if (!onlyHere || !place || typeof objective !== "string") return situation;
  const goal = objective.trim();
  if (!goal) return situation;
  const end = /[.!?]["'”’]?$/.test(goal) ? "" : ".";
  return {
    ...situation,
    primaryObjective: `${goal}${end} This can only be completed at ${place}, because ${onlyHere}.`,
  };
}

/** Prompt line holding a writing stage to the reason; `place` is a slot id or a quoted name. */
export function finaleReasonLine(skeleton: Skeleton, place: string): string {
  const { onlyHere } = skeleton.climax;
  return onlyHere
    ? `\n- The objective can only be completed at ${place}, because ${onlyHere}. The party may prepare for it elsewhere, but do not say or imply that it can be completed anywhere else.`
    : "";
}
