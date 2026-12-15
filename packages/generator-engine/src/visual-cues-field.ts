/** Maximum number of visual cues accepted per non-creature generated entity. */
export const MAX_VISUAL_CUES = 16;

/** Maximum number of relational visual cues accepted per generated creature. */
export const MAX_CREATURE_VISUAL_CUES = 16;
export const MAX_CREATURE_VISUAL_CUE_CHARS = 64;
export const MAX_CREATURE_VISUAL_CUE_WORDS = 6;

const VISUAL_CUE_SHAPE = /^[a-z]+(?:[-'][a-z]+)*(?: [a-z]+(?:[-'][a-z]+)*)?$/;
const CREATURE_CUE_INPUT_SHAPE = /^[a-z]+(?:[ -][a-z]+)*$/;

/** One- or two-word cues of up to 24 letters; anything else is dropped, not repaired. */
export function parseVisualCues(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const cues = raw.flatMap((value) => {
    if (typeof value !== "string") return [];
    const cue = value.trim().toLowerCase().replace(/\s+/g, " ");
    return cue.length <= 24 && VISUAL_CUE_SHAPE.test(cue) ? [cue] : [];
  });
  return [...new Set(cues)].slice(0, MAX_VISUAL_CUES);
}

/** Transient `visualCues` spread field; omitted when empty or invalid. */
export function visualCuesField(raw: unknown): { visualCues?: string[] } {
  const visualCues = parseVisualCues(raw);
  return visualCues.length ? { visualCues } : {};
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
