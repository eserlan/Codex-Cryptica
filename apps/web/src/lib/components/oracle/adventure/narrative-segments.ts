import {
  formatNarrativeParagraphs,
  type FormatNarrativeOptions,
} from "./narrative-paragraphs.js";

export type NarrativeSegment =
  | { kind: "prose"; text: string }
  | { kind: "dialogue"; speaker?: string; text: string };

const SPEAKER_DIALOGUE_RE =
  /^(?:\*\*|__)?([A-Z][\w' -]{0,38})(?:\*\*|__)?:\s*(["“«][\s\S]*["”»][\s\S]*)$/;

const QUOTED_DIALOGUE_RE = /^(["“«])([\s\S]+?)(["”»])([\s\S]*)$/;

const MATCHING_CLOSE: Record<string, string> = {
  '"': '"',
  "“": "”",
  "«": "»",
};

/**
 * Splits GM narration into paragraph-level narrative prose and quoted NPC
 * dialogue segments for visual differentiation in the transcript.
 * Pure presentation helper — does not mutate or filter content.
 */
export function splitNarrativeSegments(
  narration: string,
  options?: FormatNarrativeOptions,
): NarrativeSegment[] {
  const paragraphs = formatNarrativeParagraphs(narration, options);
  if (paragraphs.length === 0) return [];

  return paragraphs.map((paragraph): NarrativeSegment => {
    const speakerMatch = SPEAKER_DIALOGUE_RE.exec(paragraph);
    if (speakerMatch) {
      const speaker = speakerMatch[1].trim();
      const text = speakerMatch[2].trim();
      if (speaker && text) {
        return { kind: "dialogue", speaker, text };
      }
    }

    const quotedMatch = QUOTED_DIALOGUE_RE.exec(paragraph);
    if (quotedMatch) {
      const openQuote = quotedMatch[1];
      const inner = quotedMatch[2];
      const closeQuote = quotedMatch[3];
      if (MATCHING_CLOSE[openQuote] === closeQuote && inner.trim().length > 0) {
        return { kind: "dialogue", text: paragraph };
      }
    }

    return { kind: "prose", text: paragraph };
  });
}
