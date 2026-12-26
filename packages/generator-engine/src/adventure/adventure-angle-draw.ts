/**
 * Draws a story angle. An angle can hold slots, `{a troll|a ghost} is mayor`,
 * and one option is drawn for each, so an idea reads differently when it comes
 * back. The idea is remembered whatever words were drawn: swapping a troll for
 * a ghost is still the same story. An idea may end in twists,
 * `{+she is lying|he is ill}`; they are left out of what is remembered, so they
 * can be added to an idea already used. A genre's ideas are all used before
 * one returns, and then the longest unused come first.
 */

import { pickFrom, type Rng } from "../random-utils";

const SLOT = /\{([^{}]+)\}/g;
/** The clauses an idea can end in, one of which is added after it. */
const TWIST = /\{\+([^{}]+)\}$/;

export interface DrawnAngle {
  /** The angle with its slots filled. */
  text: string;
  /** Identifies the idea in a caller's history, whatever words were drawn. */
  key: string;
}

/** The angle with the first option in every slot, and no twist. */
export const angleKey = (angle: string): string =>
  angle
    .replace(TWIST, "")
    .replace(SLOT, (_, options: string) => options.split("|")[0]!);

const fillAngle = (angle: string, rng: Rng): string =>
  angle
    .replace(TWIST, "; {$1}")
    .replace(SLOT, (_, options: string) => pickFrom(options.split("|"), rng));

/**
 * The angles that may be drawn, given the keys used so far, most recent first.
 * Once all are used, the quarter unused for longest.
 */
export function freshAngles(
  angles: readonly string[],
  used: readonly string[],
): string[] {
  const age = (angle: string) => used.indexOf(angleKey(angle));
  const unused = angles.filter((a) => age(a) < 0);
  if (unused.length) return unused;
  return [...angles]
    .sort((a, b) => age(b) - age(a))
    .slice(0, Math.ceil(angles.length / 4));
}

/** The idea to use, still with its slots. */
export const pickAngle = (
  angles: readonly string[],
  used: readonly string[],
  rng: Rng,
): string => pickFrom(freshAngles(angles, used), rng);

/** The idea with its words drawn. */
export const wordAngle = (angle: string, rng: Rng): DrawnAngle => ({
  text: fillAngle(angle, rng),
  key: angleKey(angle),
});

/** Story ideas by genre label. */
export type AdventureAngles = Record<string, readonly string[]>;

/**
 * Fetches the story ideas, which are kept out of the pages' first download.
 * If they cannot be fetched, the adventure is simply written without one.
 */
export async function loadAdventureAngles(
  load: () => Promise<{ ADVENTURE_ANGLES: AdventureAngles }> = () =>
    import("./adventure-angles"),
): Promise<AdventureAngles | undefined> {
  try {
    return (await load()).ADVENTURE_ANGLES;
  } catch {
    return undefined;
  }
}
