import { normalizeArtworkCue } from "@codex/adventure-artwork-engine/cues";
import { sanitizePublicGeneratorCues } from "@codex/adventure-artwork-engine/public-generator-cues";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type { ValidSlug } from "./generator-slugs";

/**
 * Adventure covers (#6072): the generators whose result shows its cover
 * location, and whose shares and image signals use that location art.
 */
export const ADVENTURE_COVER_SLUGS: ReadonlySet<string> = new Set<ValidSlug>([
  "adventure-generator",
  "adventure-idea-generator",
  "one-shot-adventure-generator",
]);

/** Matches PR 1's cue cleaning: at most 5 cues of up to 60 characters. */
const MAX_COVER_CUES = 5;
const MAX_COVER_CUE_CHARS = 60;
const MAX_CAST_NAMES = 48;
const MAX_GROUPED_PRIMARY_CUES = 2;
const MAX_GROUPED_CATEGORY_CUES = 4;
const GROUP_CATEGORY_LIMIT = 16;

export interface AdventureCoverSubject {
  type: "location";
  cues: string[];
  demographicCues: [];
  settingCues?: string[];
  moodCues?: string[];
  timeCues?: string[];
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
  const oneShot = output.oneShot;
  const field = (cards: unknown, key: "name" | "location") =>
    Array.isArray(cards)
      ? cards
          .slice(0, MAX_CAST_NAMES)
          .map((card) => (card as Record<string, unknown> | null)?.[key])
      : [];
  return [
    ...field(scenario?.locations, "name"),
    ...field(scenario?.npcs, "name"),
    ...field(oneShot?.scenes, "location"),
    ...field(oneShot?.npcs, "name"),
  ];
}

/** User-typed adventure form text, scrubbed from outbound cues. */
export function adventureUserText(form: unknown): string[] {
  if (!form || typeof form !== "object") return [];
  const { seed, campaignContext } = form as Record<string, unknown>;
  return [seed, campaignContext].filter(
    (value): value is string => typeof value === "string",
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function projectGroupedCoverSubjects(
  groups: Record<string, unknown>,
  output: GeneratorOutput,
  userText: readonly string[],
): AdventureCoverSubject[] {
  const blockedNames = [output.coverLocation, ...castNames(output)];
  const generatedText = [
    output.title,
    output.summary,
    output.content,
    output.lore,
  ];
  const seen = new Set<string>();

  const scrubGroup = (raw: unknown, max: number): string[] => {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const scrubbed = sanitizePublicGeneratorCues({
      type: "location",
      visualCues: raw,
      allowSpaceToKebab: true,
      title: output.title,
      blockedNames,
      generatedText,
      userText,
      limit: GROUP_CATEGORY_LIMIT,
    })
      .filter((cue) => normalizeArtworkCue(cue) !== undefined && !seen.has(cue))
      .slice(0, max);
    for (const cue of scrubbed) seen.add(cue);
    return scrubbed;
  };

  const primary = scrubGroup(groups.primary, MAX_GROUPED_PRIMARY_CUES);
  const settingCues = scrubGroup(groups.setting, MAX_GROUPED_CATEGORY_CUES);
  const moodCues = scrubGroup(groups.mood, MAX_GROUPED_CATEGORY_CUES);
  const timeCues = scrubGroup(groups.time, MAX_GROUPED_CATEGORY_CUES);

  const atmosphere = {
    ...(moodCues.length > 0 ? { moodCues } : {}),
    ...(timeCues.length > 0 ? { timeCues } : {}),
  };

  if (primary.length > 0) {
    return [
      {
        type: "location",
        cues: primary,
        demographicCues: [],
        ...(settingCues.length > 0 ? { settingCues } : {}),
        ...atmosphere,
      },
    ];
  }

  if (settingCues.length > 0) {
    return [
      {
        type: "location",
        cues: settingCues,
        demographicCues: [],
        ...atmosphere,
      },
    ];
  }

  const flatFallback = scrubGroup(
    stringsFrom(output.visualCues, MAX_COVER_CUES, MAX_COVER_CUE_CHARS),
    MAX_COVER_CUES,
  );
  if (flatFallback.length === 0) return [];

  return [
    {
      type: "location",
      cues: flatFallback,
      demographicCues: [],
      ...atmosphere,
    },
  ];
}

/**
 * Projects an adventure result to at most one location subject for the image
 * signal. When `output.visualCueGroups` is present, forwards scrubbed grouped
 * cues (`cues`, `settingCues`, `moodCues`, `timeCues`); if `primary` scrubs to
 * empty, promotes surviving `settingCues` or unclaimed flat `output.visualCues`
 * (#6072). Any phrase containing the title, cover location, a cast name, a
 * capitalised prose name or the user's typed text is dropped. An output without
 * usable location cues yields no subject.
 */
export function projectAdventureCoverSubjects(
  output: GeneratorOutput,
  userText: readonly string[],
): AdventureCoverSubject[] {
  if (isPlainRecord(output.visualCueGroups)) {
    return projectGroupedCoverSubjects(
      output.visualCueGroups,
      output,
      userText,
    );
  }
  const phrases = stringsFrom(
    output.visualCues,
    MAX_COVER_CUES,
    MAX_COVER_CUE_CHARS,
  );
  if (phrases.length === 0) return [];
  const cues = sanitizePublicGeneratorCues({
    type: "location",
    visualCues: phrases,
    allowSpaceToKebab: true,
    title: output.title,
    blockedNames: [output.coverLocation, ...castNames(output)],
    generatedText: [output.title, output.summary, output.content, output.lore],
    userText,
    limit: MAX_COVER_CUES,
  });
  return cues.length > 0
    ? [{ type: "location", cues, demographicCues: [] }]
    : [];
}
