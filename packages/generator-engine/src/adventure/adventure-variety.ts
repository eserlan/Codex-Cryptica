/**
 * What is drawn anew for each adventure so that two of the same genre do not
 * tell the same story (#6227). Drawn once per prompt: angle and initials go
 * to the first stage and the one-pass route, and initials also go to Stage 2
 * where locations and NPCs are named.
 */

import { forAdventureGenreTables } from "../public-adventure-constants";
import { pickFrom, pickRandomItems, type Rng } from "../random-utils";

/** How many initials an adventure's names are steered towards. */
export const NAME_INITIAL_COUNT = 5;
const NAME_INITIALS = [..."ABCDEFGHIJKLMNOPRSTUVWYZ"];

export interface AdventureVariety {
  /** The story angle; absent when the user's own situation is the story. */
  angle?: string;
  /** Initials to prefer for the names the model invents. */
  initials: string[];
}

/** Draw what sets this adventure apart. A given situation needs no angle. */
export function drawAdventureVariety(
  genre: string,
  hasSeed: boolean,
  rng: Rng,
): AdventureVariety {
  const angle = pickFrom(forAdventureGenreTables(genre).angles, rng);
  const initials = pickRandomItems(NAME_INITIALS, NAME_INITIAL_COUNT, rng);
  return { ...(hasSeed ? {} : { angle }), initials };
}

/** The prompt text for a draw; the user's own input always comes first. */
export function adventureVarietyBlock(variety: AdventureVariety): string {
  const lines = [
    ...(variety.angle
      ? [
          `- Story angle: ${variety.angle}. Build the premise on this instead of the genre's most familiar plot, and let it decide who opposes the party and why. Keep to the archetype and tone. Put it in your own words.`,
        ]
      : []),
    `- Names you invent: vary their length, rhythm and origin to suit the setting, start most of them with ${variety.initials.join(", ")}, and spread them across those letters rather than clustering on one.`,
  ];
  return `What sets this adventure apart. The user's situation, special instructions and campaign context come first: where one of these lines does not fit them, bend it or leave it out.
${lines.join("\n")}`;
}
