/**
 * What is drawn anew for each adventure so that two of the same genre do not
 * tell the same story (#6227). Drawn once per prompt: angle, tone, clock and
 * initials go to the first stage and the one-pass route, and initials also go
 * to Stage 2 where locations and NPCs are named.
 */

import { pickAngle, wordAngle } from "./adventure-angle-draw";
import { forAdventureGenreTables } from "../public-adventure-constants";
import { rulesOutDeadline, statesDeadline } from "../campaign-context";
import { pickFrom, pickRandomItems, type Rng } from "../random-utils";
import {
  type ToneEffect,
  clocksFor,
  toneEffect,
} from "./adventure-variety-tables";

/** How many initials an adventure's names are steered towards. */
export const NAME_INITIAL_COUNT = 5;
const NAME_INITIALS = [..."ABCDEFGHIJKLMNOPRSTUVWYZ"];

export type ThreatCause = "direct" | "hidden";

const THREAT_CAUSE_GUIDANCE: Record<ThreatCause, string> = {
  direct:
    "If the user's situation neither names nor rules out a person behind the threat, let the threat itself be the real problem (a beast, hazard, blight or chance event, with no secret mastermind pulling its strings). Other people may still react to, fear or profit from it. Leave 'villain' and 'villainMotive' empty unless the situation puts a person in charge.",
  hidden:
    "If the user's situation neither names nor rules out a person behind the threat, a hidden person or faction may be driving or exploiting it — or it may still stand on its own.",
};

export interface AdventureVariety {
  /** The story angle; absent when the user's own situation is the story, or no ideas were given. */
  angle?: string;
  /** The angle's idea, for a caller's history; see `usedAngles`. */
  angleKey?: string;
  /** What the tone does to the plot; absent for a tone we cannot place. */
  tone?: ToneEffect;
  /** What a clock would count; absent when the situation states a deadline or rules one out. */
  clock?: string;
  /** Initials to prefer for the names the model invents. */
  initials: string[];
  /** Whether an unattributed threat stands on its own or has a hidden human cause (#6260). */
  threatCause?: ThreatCause;
}

/** Draw what sets this adventure apart. A given situation needs no angle. */
export function drawAdventureVariety(
  {
    genre,
    tone,
    seed = "",
    angles = [],
    usedAngles = [],
  }: {
    genre: string;
    tone: string;
    seed?: string;
    /** The genre's story ideas; without any, the draw has no angle. */
    angles?: readonly string[];
    /** Keys of the ideas used before, most recent first. */
    usedAngles?: readonly string[];
  },
  rng: Rng,
): AdventureVariety {
  const tables = forAdventureGenreTables(genre);
  const idea = angles.length ? pickAngle(angles, usedAngles, rng) : undefined;
  const clock = pickFrom(clocksFor(tables), rng);
  const effect = toneEffect(tone);
  const initials = pickRandomItems(NAME_INITIALS, NAME_INITIAL_COUNT, rng);
  const threatCause = pickFrom(["direct", "hidden"] as const, rng);
  // Worded last, so slots do not shift the other draws.
  const angle = idea ? wordAngle(idea, rng) : undefined;
  return {
    ...(angle && !seed.trim()
      ? { angle: angle.text, angleKey: angle.key }
      : {}),
    ...(statesDeadline(seed) || rulesOutDeadline(seed) ? {} : { clock }),
    ...(effect ? { tone: effect } : {}),
    initials,
    threatCause,
  };
}

/** The prompt text for a draw; the user's own input always comes first. */
export function adventureVarietyBlock(variety: AdventureVariety): string {
  const lines = [
    ...(variety.angle
      ? [
          `- Story angle: ${variety.angle}. Build the premise on this instead of the genre's most familiar plot, and let it decide who opposes the party and why. Keep to the archetype and tone. Put it in your own words.`,
        ]
      : []),
    ...(variety.tone
      ? [
          `- What the tone does to the plot: at stake is ${variety.tone.stakes}. If a person or faction opposes the party, they are ${variety.tone.opposition}. As for how it can end, ${variety.tone.ending}.`,
        ]
      : []),
    ...(variety.clock
      ? [
          `- If the pressure needs a clock, count ${variety.clock}: something the party can see change, not a sound that marks the hour.`,
        ]
      : []),
    ...(variety.threatCause
      ? [`- Threat origin: ${THREAT_CAUSE_GUIDANCE[variety.threatCause]}`]
      : []),
    `- Names you invent: vary their length, rhythm and origin to suit the setting, start most of them with ${variety.initials.join(", ")}, and spread them across those letters rather than clustering on one.`,
  ];
  return `What sets this adventure apart. The user's situation, special instructions and campaign context come first: where one of these lines does not fit them, bend it or leave it out.
${lines.join("\n")}`;
}
