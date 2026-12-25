/** Maximum number of visual cues accepted per non-creature generated entity. */
export const MAX_VISUAL_CUES = 16;

/** Longest mood cue; the other categories stop at 24 letters. */
const MAX_MOOD_CUE_CHARS = 40;

/** Maximum number of relational visual cues accepted per generated creature. */
export const MAX_CREATURE_VISUAL_CUES = 16;
export const MAX_CREATURE_VISUAL_CUE_CHARS = 64;
export const MAX_CREATURE_VISUAL_CUE_WORDS = 6;

export const VISUAL_CUE_CATEGORIES = [
  "primary",
  "demographics",
  "features",
  "setting",
  "mood",
  "time",
] as const;

export type VisualCueCategory = (typeof VISUAL_CUE_CATEGORIES)[number];

export interface VisualCueGroups {
  primary?: string[];
  demographics?: string[];
  features?: string[];
  setting?: string[];
  mood?: string[];
  time?: string[];
}

const VISUAL_CUE_SHAPE = /^[a-z]+(?:-[a-z]+)*(?: [a-z]+(?:-[a-z]+)*)?$/;
const CREATURE_CUE_INPUT_SHAPE = /^[a-z]+(?:[ -][a-z]+)*$/;

function pruneCoveredPrimaryTokens(cues: readonly string[]): string[] {
  if (cues.length <= 1) return [...cues];
  return cues.filter((cue) => {
    const wrapped = `-${cue}-`;
    return !cues.some(
      (other) => other !== cue && `-${other}-`.includes(wrapped),
    );
  });
}

function normalizeValidVisualCue(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const collapsed = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (
    collapsed.length < 2 ||
    collapsed.length > 24 ||
    !VISUAL_CUE_SHAPE.test(collapsed)
  ) {
    return [];
  }
  return [collapsed.replace(/ /g, "-")];
}

/** A pose names a body part or stance and a thing, so it runs longer (#6371). */
function normalizeMoodCue(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const cue = value.trim().toLowerCase().replace(/\s+/g, "-");
  return cue.length >= 2 &&
    cue.length <= MAX_MOOD_CUE_CHARS &&
    VISUAL_CUE_SHAPE.test(cue)
    ? [cue]
    : [];
}

function parseVisualCueArray(
  raw: unknown,
  normalize = normalizeValidVisualCue,
): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.flatMap((value) => normalize(value)))].slice(
    0,
    MAX_VISUAL_CUES,
  );
}

/**
 * Parses categorized NPC `visualCues` objects (`primary`, `demographics`,
 * `features`, `setting`, `mood`, `time`). Omits empty/invalid categories and
 * returns `undefined` when `raw` is not a categorized object or yields no cues.
 */
export function parseCategorizedVisualCues(
  raw: unknown,
): VisualCueGroups | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const groups: VisualCueGroups = {};
  let hasAny = false;
  for (const category of VISUAL_CUE_CATEGORIES) {
    const parsedRaw = parseVisualCueArray(
      record[category],
      category === "mood" ? normalizeMoodCue : normalizeValidVisualCue,
    );
    const parsed =
      category === "primary" ? pruneCoveredPrimaryTokens(parsedRaw) : parsedRaw;
    if (parsed.length > 0) {
      groups[category] = parsed;
      hasAny = true;
    }
  }
  return hasAny ? groups : undefined;
}

function flattenVisualCueGroups(groups: VisualCueGroups): string[] {
  const flat: string[] = [];
  for (const category of VISUAL_CUE_CATEGORIES) {
    const values = groups[category];
    if (values) flat.push(...values);
  }
  return [...new Set(flat)].slice(0, MAX_VISUAL_CUES);
}

/**
 * One- or two-word cues of up to 24 letters; accepts either a legacy flat
 * array or a categorized cue object. Anything invalid is dropped, not repaired.
 */
export function parseVisualCues(raw: unknown): string[] {
  if (Array.isArray(raw)) return parseVisualCueArray(raw);
  const groups = parseCategorizedVisualCues(raw);
  return groups ? flattenVisualCueGroups(groups) : [];
}

/**
 * Transient `visualCues` (and `visualCueGroups` when categorized) spread
 * fields; omitted when empty or invalid.
 */
export function visualCuesField(raw: unknown): {
  visualCues?: string[];
  visualCueGroups?: VisualCueGroups;
} {
  const visualCueGroups = parseCategorizedVisualCues(raw);
  const visualCues = visualCueGroups
    ? flattenVisualCueGroups(visualCueGroups)
    : parseVisualCueArray(raw);
  if (!visualCues.length) return {};
  return {
    visualCues,
    ...(visualCueGroups ? { visualCueGroups } : {}),
  };
}

/**
 * Creature-specific `visualCues` parser supporting 6-16 compact lowercase
 * kebab-case relational anatomy cues (up to 64 chars and 6 words, zero digits).
 */
export function parseCreatureVisualCues(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const cues = raw.flatMap((value) => {
    if (typeof value !== "string") return [];
    const collapsed = value.trim().toLowerCase().replace(/\s+/g, " ");
    if (!CREATURE_CUE_INPUT_SHAPE.test(collapsed)) return [];
    const cue = collapsed.replace(/ /g, "-");
    if (
      cue.length < 2 ||
      cue.length > MAX_CREATURE_VISUAL_CUE_CHARS ||
      cue.split("-").length > MAX_CREATURE_VISUAL_CUE_WORDS
    ) {
      return [];
    }
    return [cue];
  });
  return [...new Set(cues)].slice(0, MAX_CREATURE_VISUAL_CUES);
}

/** Transient creature `visualCues` spread field; omitted when empty or invalid. */
export function creatureVisualCuesField(raw: unknown): {
  visualCues?: string[];
} {
  const visualCues = parseCreatureVisualCues(raw);
  return visualCues.length ? { visualCues } : {};
}
