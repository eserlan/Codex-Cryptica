import {
  isPrivateConnection,
  extractGuardedProseClauses,
  isEntityVisible,
  type Entity,
} from "schema";

const MAX_PROPOSALS = 5;
const MAX_FIELD_CHARS = 6000;
const MAX_LABEL_LENGTH = 48;
const MAX_AI_VOCABULARY = 80;
// These labels have application behaviour, rather than describing lore.
const CONTROL_LABELS = new Set([
  "hidden",
  "revealed",
  "visible",
  "important",
  "frontpage",
  "draft",
  "historical",
  "deceased",
  "past",
]);

export interface LabelSuggestion {
  label: string;
  existing: boolean;
  evidence: string;
}

interface LabelEvidence {
  title: string;
  type: string;
  description: string;
  notes: string;
  attributes: string[];
}

export interface LabelAIInput {
  title: string;
  type: string;
  description: string;
  existingLabels: string[];
}

function clean(value: string | undefined, max = MAX_FIELD_CHARS): string {
  return (value ?? "").slice(0, max).trim().replace(/\s+/gu, " ");
}

function normalise(value: string): string {
  return value.trim().toLowerCase();
}

function labelKey(value: string): string {
  return normalise(value).replace(/[-_\s]+/gu, " ");
}

function words(value: string): string[] {
  return value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function validLabel(label: string, type: string): boolean {
  return (
    label.length > 0 &&
    label.length <= MAX_LABEL_LENGTH &&
    /^[\p{L}\p{N}]+(?:[ _-][\p{L}\p{N}]+)*$/u.test(label) &&
    words(label).length <= 4 &&
    labelKey(label) !== labelKey(type) &&
    !CONTROL_LABELS.has(labelKey(label)) &&
    !label.endsWith("-generator")
  );
}

/** Only descriptive text and explicitly authored metadata; no ids, dates,
 * image links, or automatic operational flags. All of this stays on-device. */
export function buildLabelEvidence(entity: Entity): LabelEvidence {
  const attributes = [
    clean(entity.kind, 120),
    ...(entity.statSheet?.fields ?? [])
      .slice(0, 30)
      .filter(
        (field) =>
          (field.type === "text" || field.type === "longtext") &&
          typeof field.value === "string",
      )
      .map((field) => clean(String(field.value), 160)),
    ...(entity.traitSelections ?? [])
      .slice(0, 10)
      .map((trait) => clean(trait.sourceTitle, 120)),
    ...(entity.connections ?? [])
      .slice(0, 20)
      .filter(
        (connection) => !isPrivateConnection(connection) && connection.label,
      )
      .map((connection) => clean(connection.label, 120)),
  ].filter(Boolean);
  return {
    title: clean(entity.title, 160),
    type: clean(entity.type, 80),
    description: clean(entity.content),
    notes: clean(entity.lore),
    attributes,
  };
}

/** A lightweight, local revision identity. Whitespace-only edits and label
 * acceptance do not invalidate dismissals. No raw lore is persisted. */
export function evidenceFingerprint(evidence: LabelEvidence): string {
  const text = JSON.stringify(evidence);
  let first = 2166136261;
  let second = 5381;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second, 33) ^ code;
  }
  return `${text.length}:${first >>> 0}:${second >>> 0}`;
}

/** Index bounded affirmative, subject-scoped phrases once, regardless of
 * vocabulary size. Uses the same evidence guard as silhouette classification. */
function indexTokenPhrases(
  tokens: string[],
  index: Map<string, string>,
  reason: string,
) {
  for (let i = 0; i < tokens.length; i++) {
    let phrase = "";
    for (const token of tokens.slice(i, i + 4)) {
      phrase += (phrase ? " " : "") + token;
      if (phrase.length > MAX_LABEL_LENGTH) break;
      if (!index.has(phrase)) index.set(phrase, reason);
    }
  }
}

function indexPhrases(
  text: string,
  index: Map<string, string>,
  reason: string,
  minimum = 3,
): void {
  if (words(text).length < minimum) return;
  for (const segment of extractGuardedProseClauses(text)) {
    indexTokenPhrases(words(segment), index, reason);
  }
}

export function localLabelSuggestions(
  evidence: LabelEvidence,
  vocabulary: readonly string[],
  applied: readonly string[],
): LabelSuggestion[] {
  const index = new Map<string, string>();
  for (const attribute of evidence.attributes)
    indexPhrases(attribute, index, "Entity properties or relationships", 1);
  indexPhrases(evidence.title, index, "Entity title", 2);
  indexPhrases(evidence.description, index, "Entity description");
  indexPhrases(evidence.notes, index, "Entity notes");
  const excluded = new Set(applied.map(labelKey));
  const seen = new Set<string>();
  const candidates: LabelSuggestion[] = [];
  // Keep only the most specific supported labels; at most one separator variant.
  for (const candidate of vocabulary) {
    const label = normalise(candidate);
    if (!validLabel(label, evidence.type)) continue;
    const key = labelKey(label);
    const reason = index.get(key);
    if (!reason || excluded.has(key) || seen.has(key)) continue;
    seen.add(key);
    candidates.push({ label, existing: true, evidence: reason });
  }
  return candidates
    .sort(
      (a, b) =>
        words(b.label).length - words(a.label).length ||
        a.label.localeCompare(b.label),
    )
    .slice(0, MAX_PROPOSALS);
}

function shareable(
  entity: Entity,
  defaultVisibility: "visible" | "hidden",
): boolean {
  return (
    entity.kind !== "report" &&
    entity.status !== "draft" &&
    entity.visibility !== "hidden" &&
    isEntityVisible(entity, { sharedMode: true, defaultVisibility })
  );
}

function scoreEntityLabels(
  labels: Map<string, number>,
  other: Entity,
  targetType: string,
) {
  for (const raw of other.labels ?? []) {
    const label = normalise(raw);
    if (validLabel(label, targetType)) {
      labels.set(
        label,
        (labels.get(label) ?? 0) + (other.type === targetType ? 3 : 1),
      );
    }
  }
}
function rankedVisibleLabels(
  entities: readonly Entity[],
  defaultVisibility: "visible" | "hidden",
  targetType: string,
): string[] {
  const scores = new Map<string, number>();
  for (const other of entities) {
    if (shareable(other, defaultVisibility))
      scoreEntityLabels(scores, other, targetType);
  }
  return [...scores]
    .sort(([a, rankA], [b, rankB]) => rankB - rankA || a.localeCompare(b))
    .slice(0, MAX_AI_VOCABULARY)
    .map(([label]) => label);
}

/** Explicit AI action only: no notes, stat sheets, relationships, IDs, or
 * labels used exclusively by hidden/draft entities cross the provider boundary. */
export function buildLabelAIInput(
  entity: Entity,
  entities: readonly Entity[],
  defaultVisibility: "visible" | "hidden",
): LabelAIInput | null {
  const description = clean(entity.content, 4000);
  if (!shareable(entity, defaultVisibility) || words(description).length < 4)
    return null;
  return {
    title: clean(entity.title, 160),
    type: clean(entity.type, 80),
    description,
    existingLabels: rankedVisibleLabels(
      entities,
      defaultVisibility,
      entity.type,
    ),
  };
}

function readCandidates(raw: string): unknown[] {
  if (raw.length > 6000) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !("suggestions" in parsed))
      return [];
    const values = parsed.suggestions;
    return Array.isArray(values) && values.length <= MAX_PROPOSALS
      ? values
      : [];
  } catch {
    return [];
  }
}

function isCandidate(
  value: unknown,
): value is { label: string; evidence: string } {
  return (
    !!value &&
    typeof value === "object" &&
    "label" in value &&
    "evidence" in value &&
    typeof value.label === "string" &&
    typeof value.evidence === "string" &&
    value.label.length <= MAX_LABEL_LENGTH &&
    value.evidence.length <= 180
  );
}

function validateCandidate(
  value: unknown,
  type: string,
  clauses: readonly string[],
) {
  if (!isCandidate(value)) return null;
  const label = normalise(value.label);
  const evidence = clean(value.evidence, 180);
  if (
    !validLabel(label, type) ||
    words(evidence).length < 1 ||
    !clauses.some((clause) => clause.includes(evidence))
  )
    return null;
  return { label, evidence };
}

/** Validate shape, sizes, label names and a literal supporting quote from
 * affirmative prose. Model text is data, never rendered as Markdown/HTML. */
export function parseLabelSuggestions(
  raw: string,
  input: LabelAIInput,
): LabelSuggestion[] {
  const vocabulary = new Map(
    input.existingLabels.map((label) => [labelKey(label), label]),
  );
  const clauses = [
    ...extractGuardedProseClauses(input.description),
    ...extractGuardedProseClauses(input.title),
  ];
  const proposals: LabelSuggestion[] = [];
  const seen = new Set<string>();
  for (const value of readCandidates(raw)) {
    const candidate = validateCandidate(value, input.type, clauses);
    if (!candidate) continue;
    const key = labelKey(candidate.label);
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = vocabulary.get(key);
    proposals.push({
      label: existing ?? candidate.label,
      existing: existing !== undefined,
      evidence: candidate.evidence,
    });
  }
  return proposals;
}

interface MergeOptions {
  vocabulary: readonly string[];
  identity: (label: string) => string;
}

export function mergeLabelSuggestions(
  local: readonly LabelSuggestion[],
  ai: readonly LabelSuggestion[],
  applied: readonly string[],
  dismissed: readonly string[],
  options?: MergeOptions,
): LabelSuggestion[] {
  const keyFor = options?.identity ?? labelKey;
  const excluded = new Set([...applied, ...dismissed].map(keyFor));
  const vocabulary = new Map<string, string>();
  for (const label of options?.vocabulary ?? []) {
    const key = keyFor(label);
    if (!vocabulary.has(key)) vocabulary.set(key, normalise(label));
  }
  const result: LabelSuggestion[] = [];
  // Reusing existing labels takes priority; keep AI's concrete evidence when
  // a semantic match has already been proposed.
  const ranked = [...ai, ...local]
    .map((proposal) => {
      if (!options) return proposal;
      const existing = vocabulary.get(keyFor(proposal.label));
      return {
        ...proposal,
        label: existing ?? proposal.label,
        existing: existing !== undefined,
      };
    })
    .sort((a, b) => Number(b.existing) - Number(a.existing));
  for (const proposal of ranked) {
    const key = keyFor(proposal.label);
    if (excluded.has(key)) continue;
    excluded.add(key);
    result.push(proposal);
    if (result.length === MAX_PROPOSALS) break;
  }
  return result;
}
