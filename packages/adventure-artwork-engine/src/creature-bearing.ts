/** How a creature comes across. The generator picks exactly one. */
export const CREATURE_TEMPERAMENT_CUES = [
  "feral",
  "predatory",
  "menacing",
  "territorial",
  "vigilant",
  "wary",
  "cunning",
  "curious",
  "playful",
  "docile",
  "serene",
  "regal",
  "solemn",
  "mournful",
  "brooding",
] as const;

/** First words of a pose a still picture can show, such as "stalking-low". */
export const CREATURE_POSE_WORDS = [
  "stalking",
  "crouching",
  "rearing",
  "circling",
  "looming",
  "perching",
  "coiling",
  "drifting",
  "emerging",
  "lunging",
  "guarding",
  "resting",
  "sniffing",
  "turning",
] as const;

/** Poses that only suit creatures known for them, so they are never drawn. */
const SIGNATURE_POSE_WORDS = [
  "singing",
  "howling",
  "feeding",
  "swimming",
  "climbing",
  "standing",
] as const;

const temperaments: ReadonlySet<string> = new Set(CREATURE_TEMPERAMENT_CUES);
const poses: ReadonlySet<string> = new Set([
  ...CREATURE_POSE_WORDS,
  ...SIGNATURE_POSE_WORDS,
]);

/** A pose names what the creature is doing and more, never a lone word. */
const isCreaturePoseCue = (cue: string): boolean =>
  cue.includes("-") && poses.has(cue.slice(0, cue.indexOf("-")));

/** A creature's temperament or pose, as opposed to what it looks like. */
export const isCreatureBearingCue = (cue: string): boolean =>
  temperaments.has(cue) || isCreaturePoseCue(cue);
