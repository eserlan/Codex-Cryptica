import type { Entity } from "schema";
import { classifyEntityForVisuals } from "@codex/adventure-artwork-engine/entity-classification";
import {
  isCreatureAnchor,
  isNpcGenericRoleCue,
  isNpcPersonCue,
  normalizeCreatureCue,
  projectCreatureSubject,
} from "@codex/adventure-artwork-engine";
import type { LabelSuggestion } from "@codex/vault-engine";
import { extractGuardedProseClauses } from "schema";

// These are true label synonyms. Broader artwork groupings such as judge,
// magistrate, and guildmaster -> official must not collapse distinct labels.
const LABEL_IDENTITY_ALIASES: Readonly<Record<string, string>> = {
  "inn-keeper": "innkeeper",
  "tavern keeper": "innkeeper",
  tavernkeeper: "innkeeper",
  barkeep: "innkeeper",
  barkeeper: "innkeeper",
  blacksmith: "smith",
  blacksmiths: "smith",
};

function normalizeLabelIdentityCue(label: string): string | undefined {
  const normalised = label.trim().toLowerCase().replace(/\s+/gu, " ");
  const cue = LABEL_IDENTITY_ALIASES[normalised] ?? normalised;
  return isNpcPersonCue(cue) && !isNpcGenericRoleCue(cue) ? cue : undefined;
}

/** The curated artwork taxonomy is a source of signals, not the vault's schema.
 * Transfer stable, subject-scoped identity cues only. */
function stableCue(
  label: string,
  category: string | undefined,
): string | undefined {
  if (category === "character") {
    return normalizeLabelIdentityCue(label);
  }
  if (category === "creature") {
    const cues = normalizeCreatureCue(label).filter(isCreatureAnchor);
    return cues.length === 1 && cues[0] !== "creature" ? cues[0] : undefined;
  }
  return undefined;
}

export function classifyVisualLabelSuggestions(
  entity: Entity,
  vocabulary: readonly string[],
): LabelSuggestion[] {
  // A question title is an unresolved prompt, not evidence for a factual label.
  if (entity.title.includes("?")) return [];
  const classification = classifyEntityForVisuals(entity);
  const { category } = classification;
  let cues = classification.typedCues?.primaryCues ?? [];
  if (category === "creature") {
    const facts = [
      ...extractGuardedProseClauses(entity.content?.slice(0, 1000)),
      ...extractGuardedProseClauses(entity.lore?.slice(0, 500)),
    ].map((text) => ({ text }));
    const projection = projectCreatureSubject(facts, entity);
    cues = projection.kind === "monster" ? projection.cues : [];
  }
  const applied = new Set(
    (entity.labels ?? []).map((label) => stableCue(label, category)),
  );
  const existing = new Map<string, string>();
  for (const label of vocabulary) {
    const cue = stableCue(label, category);
    if (cue && !existing.has(cue))
      existing.set(cue, label.trim().toLowerCase());
  }
  return [...new Set(cues.map((cue) => stableCue(cue, category)))]
    .filter((cue): cue is string => !!cue && !applied.has(cue))
    .map((cue) => ({
      label: existing.get(cue) ?? cue,
      existing: existing.has(cue),
      evidence: "Entity identity classification",
    }));
}

/** All local and AI proposals use the same reviewed identity aliases. */
export function visualLabelIdentity(type: string): (label: string) => string {
  const { category } = classifyEntityForVisuals({ type });
  return (label) =>
    stableCue(label, category) ??
    label
      .trim()
      .toLowerCase()
      .replace(/[-_\s]+/gu, " ");
}
