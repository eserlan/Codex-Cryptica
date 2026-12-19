import {
  extractVisualCueTokens,
  normalizeKnownArtworkCue,
  normalizeKnownArtworkCues,
  sanitizePublicGeneratorCues,
} from "@codex/adventure-artwork-engine";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type { ValidSlug } from "./generator-slugs";

/**
 * Adventure covers (#6072): the generators whose result shows its cover
 * location, and whose shares and image signals use that location art.
 */
export const ADVENTURE_COVER_SLUGS: ReadonlySet<string> = new Set<ValidSlug>([
  "adventure-generator",
  "adventure-idea-generator",
]);

/** Matches PR 1's cue cleaning: at most 5 cues of up to 60 characters. */
const MAX_COVER_CUES = 5;
const MAX_COVER_CUE_CHARS = 60;
const MAX_CAST_NAMES = 48;

export interface AdventureCoverSubject {
  type: "location";
  cues: string[];
  demographicCues: [];
}

function stringsFrom(value: unknown, limit: number, maxChars: number) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, limit)
    .filter(
      (item): item is string =>
        typeof item === "string" &&
        item.trim().length > 0 &&
        item.length <= maxChars,
    );
}

function castNames(output: GeneratorOutput): unknown[] {
  const scenario = output.adventureScenario;
  if (!scenario) return [];
  const names = (cards: unknown) =>
    Array.isArray(cards)
      ? cards
          .slice(0, MAX_CAST_NAMES)
          .map((card) => (card as { name?: unknown } | null)?.name)
      : [];
  return [...names(scenario.locations), ...names(scenario.npcs)];
}

/** User-typed adventure form text, scrubbed from outbound cues. */
export function adventureUserText(form: unknown): string[] {
  if (!form || typeof form !== "object") return [];
  const { seed, campaignContext } = form as Record<string, unknown>;
  return [seed, campaignContext].filter(
    (value): value is string => typeof value === "string",
  );
}

/**
 * Projects an adventure result to at most one location subject for the image
 * signal. Only reviewed catalogue words survive: each cover phrase is split
 * into words, kept only when the artwork vocabulary knows them, then scrubbed
 * of the title, cover location, cast names, capitalised prose names and the
 * user's typed text. An output without usable cues yields no subject.
 */
export function projectAdventureCoverSubjects(
  output: GeneratorOutput,
  userText: readonly string[],
): AdventureCoverSubject[] {
  const phrases = stringsFrom(
    output.visualCues,
    MAX_COVER_CUES,
    MAX_COVER_CUE_CHARS,
  );
  if (phrases.length === 0) return [];
  const vocabulary = normalizeKnownArtworkCues(
    extractVisualCueTokens(phrases),
    16,
  );
  const cues = sanitizePublicGeneratorCues({
    type: "location",
    visualCues: vocabulary,
    title: output.title,
    blockedNames: [output.coverLocation, ...castNames(output)],
    generatedText: [output.title, output.summary, output.content, output.lore],
    userText,
  }).filter((cue) => normalizeKnownArtworkCue(cue) === cue);
  return cues.length > 0
    ? [{ type: "location", cues, demographicCues: [] }]
    : [];
}
