/**
 * A midpoint turn that takes time off a countdown (#6334). Travel is fitted to
 * the whole deadline, so a turn that spends a step of it can leave the acts
 * with no time to finish.
 */

import { singularUnit } from "./adventure-scenario-graph";

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** How many units the turn takes off the clock: "sags another stage at once" is 1. */
export function turnSpends(midpointTurn: string, unit: string): number {
  const units = `(?:${escapeRegExp(singularUnit(unit))}|${escapeRegExp(unit)})`;
  const found = new RegExp(
    `\\b(?:(?:another|one more|an? (?:extra|further|full|whole))|(?:advances?|jumps?|leaps?|loses?|costs?|skips?|drops?)\\b[^.!?;]{0,40}?\\b(?:one|an?|(two)))\\s+${units}\\b`,
    "i",
  ).exec(midpointTurn);
  if (!found) return 0;
  return found[1] ? 2 : 1;
}

const RUNS_ON_TIME =
  /\b(?:dawns?|days?|dusks?|hours?|midnight|minutes?|nights?|nightfall|sunrises?|sunsets?|weeks?)\b/i;
const COUNTS = /\b(?:stages?|steps?|days?|dawns?|hours?|nights?|weeks?)\b/gi;

/** Soft problem: the objective's countdown runs on time, and the turn spends some of it. */
export function turnClockProblems(
  primaryObjective: string,
  midpointTurn: string,
): string[] {
  if (!RUNS_ON_TIME.test(primaryObjective)) return [];
  const units = new Set(primaryObjective.toLowerCase().match(COUNTS));
  return [...units].some((unit) => turnSpends(midpointTurn, unit) > 0)
    ? [
        `"midpointTurn" takes a step off a countdown that runs on time, so the party can run out of time by playing the acts; make things worse in another way`,
      ]
    : [];
}
