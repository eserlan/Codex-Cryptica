/** Maximum number of visual cues accepted per generated entity. */
export const MAX_VISUAL_CUES = 8;

const VISUAL_CUE_SHAPE = /^[a-z]+(?:[-'][a-z]+)*(?: [a-z]+(?:[-'][a-z]+)*)?$/;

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
