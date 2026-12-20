/**
 * The skeleton the structure stage builds in code when the model's replies
 * fail (#6119). Code draws the links, but the words that tie the plan to the
 * premise come from the model's last readable reply when there is one: the
 * shape it chose, its conclusions, what the objective needs and the midpoint
 * action. The shape menu's generic wording is used only when no reply could
 * be read at all.
 */

import { type Rng } from "../random-utils";
import type { AdventureScaleProfile } from "./adventure-scale";
import {
  type SkeletonShapeId,
  buildSkeleton,
  shapeLocationRange,
} from "./adventure-shapes";
import { type Skeleton, validateSkeleton } from "./adventure-skeleton";

export interface FallbackSkeleton {
  skeleton: Skeleton;
  /** The conclusions and objective came from the model's reply, not the shape menu. */
  premiseText: boolean;
}

/**
 * Put the model's premise wording onto a code-built skeleton. Only text moves
 * across: ids, clue places, links and the midpoint's kind stay the code's.
 * Returns the built skeleton unchanged when the wording would make it fail.
 */
export function withPremiseText(
  built: Skeleton,
  model: Skeleton,
  profile: AdventureScaleProfile,
): FallbackSkeleton {
  // Kept by position: the model's k1 words go to the code's k1, and a blank
  // one leaves the menu wording in its slot rather than shifting the rest.
  // Statements beyond the scale's count are dropped with their conclusions,
  // and do not count as premise wording.
  const statements = model.conclusions
    .slice(0, built.conclusions.length)
    .map((k) => k.statement.trim());
  const needs = model.climax.objectiveNeeds.trim();
  // The model's action is used only where the code's midpoint is an action.
  const { trigger } = model.midpoint;
  const action =
    built.midpoint.trigger.kind === "action" && trigger.kind === "action"
      ? trigger.ref.trim()
      : "";
  if (!statements.some(Boolean) && !needs && !action) {
    return { skeleton: built, premiseText: false };
  }
  const worded: Skeleton = {
    ...built,
    conclusions: built.conclusions.map((k, i) => ({
      ...k,
      statement: statements[i] || k.statement,
    })),
    midpoint: action
      ? { trigger: { kind: "action", ref: action } }
      : built.midpoint,
    climax: {
      ...built.climax,
      objectiveNeeds: needs || built.climax.objectiveNeeds,
    },
  };
  return validateSkeleton(worded, profile).length === 0
    ? { skeleton: worded, premiseText: true }
    : { skeleton: built, premiseText: false };
}

/**
 * Build the fallback skeleton: the model's chosen shape (or the suggested one)
 * at the cast's number of places, worded from the model's reply if it had one.
 */
export function buildFallbackSkeleton(input: {
  profile: AdventureScaleProfile;
  rng: Rng;
  locations: number;
  suggested: SkeletonShapeId;
  model: Skeleton | null;
}): FallbackSkeleton {
  const { profile, model } = input;
  const range = shapeLocationRange(profile);
  const locations = Math.min(range.max, Math.max(range.min, input.locations));
  const built = buildSkeleton(
    model?.shape ?? input.suggested,
    profile.id,
    input.rng,
    { locations },
  );
  return model
    ? withPremiseText(built, model, profile)
    : { skeleton: built, premiseText: false };
}
