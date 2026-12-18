/**
 * Stage prompts for the staged alien race route (#6068). Each stage carries
 * only the rules for the sections it writes, plus the sections already
 * written as fixed facts, instead of one prompt holding every rule at once.
 */

import {
  ALIEN_RACE_CONTENT_SECTIONS,
  ALIEN_RACE_LORE_SECTIONS,
  type AlienRaceProseFinding,
} from "./alien-race-prose-checks";
import type { AlienRaceBrief } from "./public-alien-race";
import { withPublicCreativeCue } from "./public-creative-diversity";
import { defaultRng, type Rng } from "./random-utils";
import {
  ALIEN_RACE_STYLE_RULE,
  ALIEN_RACE_TABLE_RULE,
  BIOLOGY_SHAPES_RULE,
  CONCEPT_LIMITS_RULE,
  CONSEQUENCE_RULE,
  CORE_CONCEPT_RULE,
  NO_MONOCULTURE_RULE,
  VARY_TEMPLATE_RULE,
  alienRaceConsistencyPass,
} from "./public-alien-race-rules";

export type AlienSectionName =
  | (typeof ALIEN_RACE_CONTENT_SECTIONS)[number]
  | (typeof ALIEN_RACE_LORE_SECTIONS)[number];

export const BIOLOGY_SECTIONS = ALIEN_RACE_CONTENT_SECTIONS.slice(0, 5);
export const SOCIETY_SECTIONS = ALIEN_RACE_CONTENT_SECTIONS.slice(5, 8);
export const PLAY_SECTIONS = [
  ...ALIEN_RACE_CONTENT_SECTIONS.slice(8),
  ...ALIEN_RACE_LORE_SECTIONS,
] as AlienSectionName[];

export type AlienSections = Partial<Record<AlienSectionName, string>>;

/** What earlier stages fixed: the name, the summary and the sections. */
export interface AlienEstablished {
  title: string;
  summary: string;
  sections: AlienSections;
}

const VISUAL_CUES_RULE =
  '"visualCues": 6-16 compact lowercase kebab-case cues (each <= 64 chars, <= 6 words, counts spelled as words, defining anatomy first) derived strictly from the sections you write in this stage, never inventing anatomy they do not state, with no proper names or digits.';

function sectionsJson(names: readonly string[]): string {
  return `"sections": an object with exactly these keys, each a markdown body without its heading: ${names
    .map((n) => `"${n}"`)
    .join(", ")}`;
}

/** The sections already written, as facts the stage must build on. */
export function formatEstablished(established: AlienEstablished): string {
  const sections = Object.entries(established.sections)
    .map(([name, body]) => `## ${name}\n${body}`)
    .join("\n\n");
  return `The species so far (fixed facts: build on them, do not contradict or restate them):
Name: ${established.title}
Summary: ${established.summary}

${sections}`;
}

/** Stage 1 carries the creative variation cue, since it fixes the concept. */
export function biologyMessage(
  brief: AlienRaceBrief,
  rng: Rng = defaultRng,
): string {
  return withPublicCreativeCue(biologyBrief(brief), "creature", rng);
}

function biologyBrief(brief: AlienRaceBrief): string {
  return `${brief.opening}

This is stage 1 of 3: write the species' body, mind and world. Later stages write their society, politics and hooks, so plan the consequences now but write only these sections.

${CORE_CONCEPT_RULE}

${CONCEPT_LIMITS_RULE}

${CONSEQUENCE_RULE}

${VARY_TEMPLATE_RULE}

${ALIEN_RACE_STYLE_RULE}

${brief.nameRule}

Return only one JSON object with "title" (the species' own name for itself), "summary" (one sentence describing the species as a whole, leading with what makes them genuinely non-human rather than what they look like), ${sectionsJson(BIOLOGY_SECTIONS)}, and ${VISUAL_CUES_RULE}`;
}

export function societyMessage(
  brief: AlienRaceBrief,
  established: AlienEstablished,
): string {
  return `${brief.opening}

${formatEstablished(established)}

This is stage 2 of 3: write their society. Carry the Core Alien Concept and the body plan into these sections without re-explaining them.

${CONSEQUENCE_RULE}

${BIOLOGY_SHAPES_RULE}

${VARY_TEMPLATE_RULE}

${ALIEN_RACE_STYLE_RULE}

${ALIEN_RACE_TABLE_RULE}

Return only one JSON object with ${sectionsJson(SOCIETY_SECTIONS)}.`;
}

export function playMessage(
  brief: AlienRaceBrief,
  established: AlienEstablished,
): string {
  return `${brief.opening}

${formatEstablished(established)}

This is stage 3 of 3: write their place among other peoples, their internal politics, and what a GM needs to run them.

${NO_MONOCULTURE_RULE}

${CONSEQUENCE_RULE}

${ALIEN_RACE_STYLE_RULE}

${ALIEN_RACE_TABLE_RULE}

${brief.nameRule}

Return only one JSON object with "labels" (lowercase kebab-case tags that match the finished species), "connections" (an array of short strings, may be empty), and ${sectionsJson(PLAY_SECTIONS)}. "## Weaknesses & Constraints" and "## Typical Archetypes" are markdown lists; "## Adventure Hooks" is a markdown list of at least three hooks.`;
}

function formatFindings(findings: readonly AlienRaceProseFinding[]): string {
  if (!findings.length) return "None.";
  return findings
    .map((f) => `- ${f.section ? `[${f.section}] ` : ""}${f.detail}`)
    .join("\n");
}

export function reviewMessage(
  brief: AlienRaceBrief,
  established: AlienEstablished,
  findings: readonly AlienRaceProseFinding[],
): string {
  return `${brief.opening}

${formatEstablished(established)}

You are the editor. The automatic checks already found:
${formatFindings(findings)}

Read the whole species and list what else needs fixing: contradictions between sections; anything a group knows without a stated way of knowing it; technology or history the species could not plausibly have; scientific slips; the same limit or idea explained again in a later section; sentences that hedge every claim or announce a rule being followed; anything the following self-check would fail.

${alienRaceConsistencyPass(brief.freeform)}

Do not repeat the automatic findings. Return only one JSON object: {"issues": [{"section": "<exact section name>", "problem": "<one sentence>"}]}, at most six issues, or {"issues": []} if nothing else needs fixing.`;
}

export function repairMessage(
  brief: AlienRaceBrief,
  established: AlienEstablished,
  issues: ReadonlyArray<{ section?: string; problem: string }>,
): string {
  return `${formatEstablished(established)}

Fix these problems:
${issues.map((i) => `- ${i.section ? `[${i.section}] ` : ""}${i.problem}`).join("\n")}

${ALIEN_RACE_STYLE_RULE}

Rewrite only the sections that need it, keeping everything that is already good, the anatomy unchanged and the species' name unchanged. ${brief.nameRule}

Return only one JSON object: {"sections": {"<exact section name>": "<the full new markdown body, without its heading>"}}.`;
}
