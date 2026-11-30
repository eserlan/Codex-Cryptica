import {
  isCreatureAnchor,
  isCreatureFamily,
  isCreatureSpecies,
  isCreatureSize,
  isCreatureForm,
  normalizeCreatureCue,
  type VisualCharacterSubject,
} from "./creature-cues";
import {
  isSettingCue,
  isTimeCue,
  MAX_VISUAL_CUES,
  normalizeArtworkCue,
} from "./cues";

export interface CreatureFact {
  text: string;
  cues?: readonly string[];
  visualSubject?: VisualCharacterSubject;
}

export interface CreatureEntityLabels {
  type?: string;
  kind?: string;
  title?: string;
  labels?: readonly string[];
}

export type CreatureSubjectProjection =
  | { kind: "npc" | "absent" }
  | { kind: "monster"; cues: string[] };

/** Active-character records are the presence source, not narration, encounters,
 * known facts, secret records or merely named entities. Reject explicit
 * contradictions in older/malformed active-character entries. */
export function isNonPresentCharacterFact(text: string): boolean {
  const trimmed = text.trim();
  const subjectClause =
    trimmed.split(
      /\b(?:says?|mentions?|reports?|tells?|claims?|asks?|who|that)\b/i,
      1,
    )[0] ?? "";
  return (
    /^(?:no\b|not (?:a|an|the)\b|(?:a |an |the )?(?:rumou?r|legend|story|report|reportedly|supposedly|statue|picture|tracks|signs?)\b)/i.test(
      trimmed,
    ) ||
    /\b(?:is|are|was|were|seems?)\s+(?:not (?:actually )?(?:here|present|visible)|absent|elsewhere|gone|unseen|imaginary|hypothetical|rumou?red|said to be|depicted)\b/i.test(
      subjectClause,
    ) ||
    /\b(?:has|have) (?:left|departed|fled|escaped|not arrived)\b/i.test(
      subjectClause,
    ) ||
    /\b(?:may|might|could) (?:be (?:here|nearby|hiding|present)|appear|arrive|return)\b/i.test(
      subjectClause,
    )
  );
}

const appearanceAdjectives = new Set([
  "translucent",
  "shadowy",
  "ragged",
  "starving",
  "grey",
  "gray",
  "black",
  "white",
  "red",
  "green",
  "mottled",
  "scaled",
  "hairy",
  "fierce",
  "wounded",
  "injured",
  "wild",
  "animated",
  "feral",
]);
const leadingArticle =
  /^(?:(?:a|an|the|one|two|three|four|five|several|some|many)\s+|\d+\s+)/i;
const referenceNouns =
  /^(?:hunter|slayer|tamer|keeper|rider|of|statue|picture|tracks|footprints|skin|hide|claw|bone|egg|tattoo|shaped|symbol|cult|scholar|merchant|guard|knight|mask)\b/i;

/** A cautious leading noun phrase, optionally after a short name prefix.
 * Never scan the whole prose for a creature someone mentions or fights. */
function leadingCreatureWords(text: string): string[] {
  const named = /^([\w' -]{1,60})[,:]\s*((?:a|an|the)\s+.+)$/i.exec(
    text.trim(),
  );
  const descriptor =
    named && !leadingArticle.test(named[1]!) ? named[2]! : text;
  return descriptor
    .toLowerCase()
    .trim()
    .replace(leadingArticle, "")
    .split(/\s+/);
}

function isCreatureModifier(cue: string): boolean {
  return isCreatureSize(cue) || isCreatureForm(cue);
}

function leadingCreatureCues(text: string): string[] {
  const words = leadingCreatureWords(text);
  const modifiers: string[] = [];
  for (const [index, word] of words.entries()) {
    const token = word.replace(/[.,;:!?]+$/, "");
    const cues = normalizeCreatureCue(token);
    if (cues.some(isCreatureAnchor)) {
      if (referenceNouns.test(words[index + 1] ?? "")) return [];
      return [...cues, ...modifiers];
    }
    if (cues.length && cues.every(isCreatureModifier)) {
      modifiers.push(...cues);
    } else if (!appearanceAdjectives.has(token)) return [];
  }
  return [];
}

function structuredCreatureCues(values: readonly string[]): string[] {
  return values.flatMap((raw) => {
    const creature = normalizeCreatureCue(raw);
    if (creature.length) return creature;
    const setting = normalizeArtworkCue(raw);
    return setting && isSettingCue(setting) && !isTimeCue(setting)
      ? [setting]
      : [];
  });
}

function entityCreatureCues(
  entity: CreatureEntityLabels | undefined,
): string[] {
  if (!entity) return [];
  return structuredCreatureCues([
    ...(entity.kind ? [entity.kind] : []),
    ...(entity.labels ?? []),
    ...(entity.title ? [entity.title] : []),
  ]);
}

function hasCreatureEvidence(input: {
  explicit?: VisualCharacterSubject;
  structured: readonly string[];
  entity?: CreatureEntityLabels;
  lexical: readonly string[];
}): boolean {
  if (input.explicit) return input.explicit === "monster";
  if (input.structured.some(isCreatureAnchor)) return true;
  if (input.entity?.type === "creature") return true;
  if (input.entity?.type === "character") return false;
  return input.lexical.some(isCreatureAnchor);
}

function projectFacets(levels: readonly (readonly string[])[]): string[] {
  const prefer = (test: (cue: string) => boolean) =>
    levels.find((level) => level.some(test))?.filter(test) ?? [];
  const kinds = prefer(isCreatureSpecies);
  const families = prefer(isCreatureFamily);
  const identity =
    kinds.length || families.length ? [...kinds, ...families] : ["creature"];
  return [
    ...new Set([
      ...identity,
      ...prefer(isCreatureSize),
      ...prefer(isCreatureForm),
      ...prefer(isSettingCue),
    ]),
  ].slice(0, MAX_VISUAL_CUES);
}

/** One category for one visible identity. Explicit tags outrank legacy cues;
 * curated metadata and noun-phrase fallback only refine known public facets. */
export function projectCreatureSubject(
  facts: readonly CreatureFact[],
  entity?: CreatureEntityLabels,
): CreatureSubjectProjection {
  const present = facts.filter((fact) => !isNonPresentCharacterFact(fact.text));
  if (!present.length) return { kind: "absent" };
  const explicit = present.findLast(
    (fact) => fact.visualSubject,
  )?.visualSubject;
  const structured = structuredCreatureCues(
    present.flatMap((fact) => fact.cues ?? []),
  );
  const lexical = present.flatMap((fact) => leadingCreatureCues(fact.text));
  if (!hasCreatureEvidence({ explicit, structured, entity, lexical }))
    return { kind: "npc" };
  return {
    kind: "monster",
    cues: projectFacets([
      structured,
      ...(explicit ? [] : [entityCreatureCues(entity)]),
      lexical,
    ]),
  };
}
