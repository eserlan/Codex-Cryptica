import {
  NON_NPC_PROMPT_MAX_CHARS,
  NON_NPC_PROMPT_MIN_CHARS,
  hasControlChars,
  type NonNpcArtworkType,
  type NonNpcPromptCandidate,
  type NonNpcPromptCandidateInput,
} from "./admin-artwork";
import { collectMonsterAnatomyIssues } from "./monster-prompt-validation";

export const NON_NPC_PROMPT_SUFFIX = "No text, watermarks, borders or UI.";

export interface NonNpcPromptLlmMessage {
  readonly role: "system" | "user";
  readonly content: string;
}

const TYPE_DIRECTIONS: Readonly<Record<NonNpcArtworkType, string>> = {
  monster:
    "Author a painterly tabletop RPG creature illustration prompt for gpt-image-2. Specify vertical 3:4 portrait framing with a clear full-body silhouette, rich anatomy, tactile surface textures (scales, hide, chitin, fur, feathers, or bone as fitting), a characteristic action or stance, a grounded lair or terrain anchor, and atmospheric lighting. Anatomical fidelity rule: every entry in 'Required anatomy (authoritative)' is exact and overrides broad classification defaults (such as chimera or hydra). Preserve exact head and limb counts, body plans, and exact head/appendage placements; never add unrequested heads, wings, or horns, never substitute different species heads, and never relocate features onto other body parts. Render preferred surface traits, signature effects, and temperament naturally without forcing active breath attacks or snarling aggression onto calm or sapient creatures.",
  location:
    "Author a painterly tabletop RPG environment illustration prompt for gpt-image-2. Specify wide 16:9 composition with foreground, midground, and background spatial depth, architectural or natural landmarks, environmental storytelling details, weather or time-of-day atmosphere, and cohesive lighting.",
  scene:
    "Author a painterly tabletop RPG scene illustration prompt for gpt-image-2. Specify wide 16:9 composition with a dramatic narrative tableau, clear focal action or tension, grounded environmental context, layered spatial depth, and evocative lighting.",
  atmosphere:
    "Author a painterly tabletop RPG atmosphere and mood illustration prompt for gpt-image-2. Specify wide 16:9 composition emphasizing immersive sensory mood, weather, light quality, mist or particulate depth, and sweeping spatial ambience rather than a single portrait subject.",
};

const PUNCTUATION_ARTEFACT_RE = /[.,];|,[.,]|;;|::|\.\s*,|,\s*,/;
const FILLER_PHRASE_RE =
  /\b(?:placeholder|tbd|lorem ipsum|n\/a|unspecified)\b/i;
const NPC_FIELD_LEAK_RE =
  /\b(?:apparentAge|faceMorphology|hairAndGrooming|complexionAndMarks|attireAndAccessories|speciesTraits)\b/;

const formatCues = (cues: readonly string[]): string =>
  cues.map((c) => c.replaceAll("-", " ")).join(", ");

const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function appendOptionalCueLine(
  lines: string[],
  label: string,
  cues: readonly string[] | undefined,
): void {
  if (cues?.length) lines.push(`${label}: ${formatCues(cues)}`);
}

function buildPromptUserLines(
  candidate: NonNpcPromptCandidateInput,
  genreLabel: string,
): string[] {
  const framing =
    candidate.type === "monster"
      ? "vertical 3:4 portrait, clear full-body silhouette"
      : "wide 16:9 composition";
  const lines = [
    `Type: ${candidate.type}`,
    `Framing: ${framing}`,
    `Genre: ${genreLabel}`,
  ];
  if (candidate.type === "monster" && candidate.requiredAnatomyCues?.length) {
    appendOptionalCueLine(
      lines,
      "Required anatomy (authoritative)",
      candidate.requiredAnatomyCues,
    );
    appendOptionalCueLine(
      lines,
      "Preferred traits & effects",
      candidate.preferredCues,
    );
  } else {
    appendOptionalCueLine(lines, "Primary cues", candidate.primaryCues);
  }
  appendOptionalCueLine(lines, "Setting cues", candidate.settingCues);
  appendOptionalCueLine(lines, "Mood cues", candidate.moodCues);
  appendOptionalCueLine(lines, "Time cues", candidate.timeCues);
  appendOptionalCueLine(
    lines,
    "Excluded motifs (omit completely; do not mention even negatively)",
    candidate.excludes,
  );
  const draft = candidate.currentPrompt?.trim();
  if (draft) {
    const label = candidate.promptEdited
      ? "Operator draft to refine (preserve core creative intent and concrete details)"
      : "Base prompt";
    lines.push(`${label}: ${draft}`);
  }
  return lines;
}

/** Builds system and user messages for non-NPC artwork prompt enhancement. */
export function buildNonNpcPromptMessages(
  candidate: NonNpcPromptCandidateInput,
): NonNpcPromptLlmMessage[] {
  const genreLabel = candidate.genre.replaceAll("-", " ");
  const lines = buildPromptUserLines(candidate, genreLabel);

  return [
    {
      role: "system",
      content: `${TYPE_DIRECTIONS[candidate.type]} Return strictly JSON {"prompt": "..."} with a single cohesive prompt between ${NON_NPC_PROMPT_MIN_CHARS} and ${NON_NPC_PROMPT_MAX_CHARS} characters. Use a cohesive ${genreLabel} palette. Weave cues into natural visual prose without bullet lists or raw kebab-case slugs. Never mention excluded motifs, even negatively. End with the exact sentence: "${NON_NPC_PROMPT_SUFFIX}"`,
    },
    { role: "user", content: lines.join("\n") },
  ];
}

function extractRawPromptString(
  raw: unknown,
):
  | { readonly ok: true; readonly prompt: string }
  | { readonly ok: false; readonly issues: readonly string[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, issues: ["Response must be a JSON object"] };
  }
  const value = (raw as Record<string, unknown>).prompt;
  if (typeof value !== "string") {
    return { ok: false, issues: ['Response requires a string "prompt"'] };
  }
  return { ok: true, prompt: value.trim() };
}

function collectLengthAndFramingIssues(
  prompt: string,
  type: NonNpcArtworkType,
  issues: string[],
): void {
  if (hasControlChars(prompt)) {
    issues.push("Prompt contains control characters");
  }
  if (prompt.length < NON_NPC_PROMPT_MIN_CHARS) {
    issues.push(
      `Prompt is too short (minimum ${NON_NPC_PROMPT_MIN_CHARS} chars)`,
    );
  }
  if (prompt.length > NON_NPC_PROMPT_MAX_CHARS) {
    issues.push(`Prompt exceeds ${NON_NPC_PROMPT_MAX_CHARS} chars`);
  }
  const expectsPortrait = type === "monster";
  const has34 = /\b3:4\b/i.test(prompt);
  const has169 = /\b16:9\b/i.test(prompt);
  if (expectsPortrait && (!has34 || has169)) {
    issues.push('Monster prompt must specify "3:4" framing without "16:9"');
  } else if (!expectsPortrait && (!has169 || has34)) {
    issues.push('Environment prompt must specify "16:9" framing without "3:4"');
  }
}

function collectProseAndExclusionIssues(
  prompt: string,
  excludes: readonly string[],
  issues: string[],
): void {
  if (!prompt.endsWith(NON_NPC_PROMPT_SUFFIX)) {
    issues.push(`Prompt must end with "${NON_NPC_PROMPT_SUFFIX}"`);
  }
  if (PUNCTUATION_ARTEFACT_RE.test(prompt)) {
    issues.push("Prompt contains malformed punctuation artefacts");
  }
  if (FILLER_PHRASE_RE.test(prompt)) {
    issues.push("Prompt contains generic filler phrasing");
  }
  if (NPC_FIELD_LEAK_RE.test(prompt)) {
    issues.push("Prompt leaks NPC identity schema keys");
  }
  for (const excluded of excludes) {
    const pattern = excluded
      .trim()
      .toLowerCase()
      .split("-")
      .filter(Boolean)
      .map(escapeRegex)
      .join("[-\\s]+");
    if (pattern && new RegExp(`\\b${pattern}\\b`, "i").test(prompt)) {
      issues.push(`Prompt must omit excluded motif "${excluded}"`);
    }
  }
}

/** Validates an LLM `{ prompt }` payload against length, framing, exclusion, anatomical, and cleanliness rules. */
export function validateEnhancedNonNpcPrompt(
  raw: unknown,
  candidate: Pick<NonNpcPromptCandidate, "type" | "excludes"> &
    Partial<
      Pick<
        NonNpcPromptCandidate,
        "primaryCues" | "requiredAnatomyCues" | "preferredCues"
      >
    >,
):
  | { readonly ok: true; readonly prompt: string }
  | { readonly ok: false; readonly issues: readonly string[] } {
  const extracted = extractRawPromptString(raw);
  if (!extracted.ok) return extracted;
  const issues: string[] = [];
  collectLengthAndFramingIssues(extracted.prompt, candidate.type, issues);
  collectProseAndExclusionIssues(extracted.prompt, candidate.excludes, issues);
  if (candidate.type === "monster") {
    collectMonsterAnatomyIssues(extracted.prompt, candidate, issues);
  }
  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, prompt: extracted.prompt };
}
