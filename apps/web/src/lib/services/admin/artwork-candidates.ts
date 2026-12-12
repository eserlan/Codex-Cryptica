/**
 * Pure helpers for the Candidate words view (#5885). Adding vocabulary is a
 * reviewed code change, so the operator copies a snippet; nothing is applied
 * automatically. Vocabulary as data waits for #5884.
 */

const CUES = "packages/adventure-artwork-engine/src/cues.ts";
const CREATURE = "packages/adventure-artwork-engine/src/creature-cues.ts";

interface FacetTarget {
  label: string;
  file: string;
  /** Collections to extend, in order. */
  sets: readonly string[];
}

const cue = (label: string, ...sets: string[]): FacetTarget => ({
  label,
  file: CUES,
  sets: ["ARTWORK_CUES", ...sets],
});
const creature = (label: string, facet: string): FacetTarget => ({
  label,
  file: CREATURE,
  sets: [`CREATURE_VISUAL_FACETS.${facet}`],
});

export const CANDIDATE_FACETS = {
  ancestry: cue("Ancestry", "NPC_ANCESTRY_CUES", "NPC_PERSON_CUES"),
  role: cue("Role", "NPC_PERSON_CUES"),
  presentation: cue("Presentation", "NPC_GENDER_CUES"),
  age: cue("Age", "NPC_AGE_CUES"),
  place: cue("Place", "SETTING_CUES"),
  scene: cue("Scene", "SCENE_CUES"),
  mood: cue("Mood", "MOOD_CUES"),
  lighting: cue("Lighting", "LIGHTING_CUES"),
  weather: cue("Weather", "WEATHER_CUES", "TIME_CUES"),
  time: cue("Time of day or season", "DAYPART_CUES", "TIME_CUES"),
  "creature-species": creature("Creature species", "species"),
  "creature-family": creature("Creature family", "family"),
  "creature-size": creature("Creature size", "size"),
  "creature-form": creature("Creature form", "form"),
  "synonym-of": {
    label: "Synonym of an existing cue",
    file: CUES,
    sets: ["CUE_SYNONYMS"],
  },
  "no-facet-yet": {
    label: "No facet yet",
    file: "",
    sets: [],
  },
} as const satisfies Record<string, FacetTarget>;

export type CandidateFacet = keyof typeof CANDIDATE_FACETS;
export const CANDIDATE_FACET_IDS = Object.keys(
  CANDIDATE_FACETS,
) as CandidateFacet[];

const CHECKLIST = [
  "Tag catalogue assets that show it.",
  "Bump ARTWORK_MATCHER_VERSION.",
  "Deploy the Worker before the client.",
];

export interface VocabularySnippet {
  /** The file to change, or an empty string for an issue note. */
  file: string;
  text: string;
}

/** The text an operator copies. Returns null when the input cannot make a snippet. */
export function vocabularySnippet(
  word: string,
  facet: CandidateFacet,
  synonymOf = "",
): VocabularySnippet | null {
  if (!/^[a-z](?:[a-z]|['-](?=[a-z])){2,23}$/.test(word)) return null;
  const target = CANDIDATE_FACETS[facet];
  if (facet === "no-facet-yet")
    return {
      file: "",
      text: [
        `Candidate word "${word}" has no facet yet.`,
        "Propose a facet (for example a new feature or attire facet) before adding it.",
        ...CHECKLIST.map((line) => `- ${line}`),
      ].join("\n"),
    };
  if (facet === "synonym-of") {
    const base = synonymOf.trim().toLowerCase();
    if (!base || base === word) return null;
    return {
      file: target.file,
      text: [
        `// ${target.file}`,
        `// In CUE_SYNONYMS (the value must already be a reviewed cue):`,
        `  ${JSON.stringify(word)}: ${JSON.stringify(base)},`,
        ...CHECKLIST.map((line) => `// - ${line}`),
      ].join("\n"),
    };
  }
  return {
    file: target.file,
    text: [
      `// ${target.file}`,
      ...target.sets.map((set) => `// Add ${JSON.stringify(word)} to ${set}`),
      ...CHECKLIST.map((line) => `// - ${line}`),
    ].join("\n"),
  };
}
