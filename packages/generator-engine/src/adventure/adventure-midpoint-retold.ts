/**
 * One midpoint turn, not two (#6414). The situation writes it before any place
 * exists, and the act that plays it is written later, somewhere the map allows.
 * Stage 3 therefore retells the turn as its act plays it, and that replaces the
 * first telling.
 */

import { trimmedText as text } from "../adventure-name";
import { midpointAct, turnRouteProblems } from "./adventure-journey";
import { turnClockProblems } from "./adventure-midpoint-clock";
import type { Skeleton } from "./adventure-skeleton";
import type { SlotNames } from "./adventure-structure-slots";

type Json = Record<string, unknown>;

/** Fewer characters than this beside the place's name tell no turn. */
const MIN_WORDING = 40;

const turnPlace = (
  s: Skeleton,
  names: SlotNames,
  acts: number,
): string | undefined => {
  const turn = midpointAct(s, acts);
  return turn && names.get(turn.at);
};

/** Stage 3 line asking for the turn as its act plays it; empty when no act has it. */
export function retoldTurnLine(
  s: Skeleton,
  names: SlotNames,
  acts: number,
): string {
  const place = turnPlace(s, names, acts);
  return place
    ? `- Also return a top-level "midpointTurn": the established turn in 1-3 sentences, exactly as its act plays it at "${place}". Name that place, and give the same deed, objects, people and cost as the act. The change it brings stays the established one.\n`
    : "";
}

/** The situation with the turn as its act plays it; the first telling is kept when the new one is unusable. */
export function withRetoldTurn(
  situation: Json,
  consequences: Json,
  s: Skeleton,
  names: SlotNames,
  acts: number,
): Json {
  const place = turnPlace(s, names, acts);
  const turn = text(consequences.midpointTurn);
  const usable =
    place &&
    turn.toLowerCase().includes(place.toLowerCase()) &&
    turn.length > place.length + MIN_WORDING &&
    turnRouteProblems(turn).length === 0 &&
    turnClockProblems(text(situation.primaryObjective), turn).length === 0;
  return usable ? { ...situation, midpointTurn: turn } : situation;
}
