import { isCandidateWordShape, isKnownArtworkWord } from "./candidate-words";
import { withArtworkVocabulary, type ArtworkVocabulary } from "./vocabulary";

export type GeneratorVocabKind = "role" | "ancestry";

export type GeneratorVocabStatus = "covered" | "promotable" | "alias-needed";

export interface GeneratorVocabInput {
  /** Theme-keyed role lists (for example `npcThemeConfig.roles`). */
  readonly roles: Readonly<Record<string, readonly string[]>>;
  /** Theme-keyed ancestry lists (for example `npcThemeConfig.ancestries`). */
  readonly ancestries: Readonly<Record<string, readonly string[]>>;
  /** Flat or named role pools (for example `{ "npcConfig.roles": npcConfig.roles }`). */
  readonly extraRoles?: Readonly<Record<string, readonly string[]>>;
  /** Flat or named ancestry pools (for example `{ "npcConfig.races": npcConfig.races }`). */
  readonly extraAncestries?: Readonly<Record<string, readonly string[]>>;
}

export interface GeneratorVocabItem {
  readonly raw: string;
  readonly normalized: string;
  readonly kind: GeneratorVocabKind;
  readonly suggestedFacet: "specific-role" | "ancestry";
  readonly status: GeneratorVocabStatus;
  readonly locations: readonly string[];
  readonly acknowledged: boolean;
}

export interface GeneratorVocabDriftOptions {
  /** Evaluate against an explicit compiled vocabulary instead of the active/bundled one. */
  readonly vocabulary?: ArtworkVocabulary;
  /**
   * Baseline keys for known pre-existing gaps (`"role:<word>"`, `"ancestry:<word>"`,
   * or `"<word>"`). Any item present here that is already covered is flagged in
   * `staleAcknowledged` so the baseline ratchets down over time.
   */
  readonly acknowledged?: ReadonlySet<string> | readonly string[];
}

export interface GeneratorVocabDriftReport {
  readonly totalUnique: number;
  readonly covered: readonly GeneratorVocabItem[];
  readonly missing: readonly GeneratorVocabItem[];
  readonly promotable: readonly GeneratorVocabItem[];
  readonly aliasNeeded: readonly GeneratorVocabItem[];
  readonly unacknowledgedMissing: readonly GeneratorVocabItem[];
  readonly staleAcknowledged: readonly string[];
}

const VOCABULARY_WORD_PATTERN = /^[a-z]+(?:-[a-z]+)*$/;

interface AccumulatorEntry {
  raw: string;
  normalized: string;
  spaced: string;
  kind: GeneratorVocabKind;
  locations: Set<string>;
}

function collectEntries(input: GeneratorVocabInput): AccumulatorEntry[] {
  const map = new Map<string, AccumulatorEntry>();

  const add = (
    kind: GeneratorVocabKind,
    location: string,
    values: readonly string[],
  ) => {
    for (const raw of values) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const spaced = trimmed.toLowerCase().replace(/\s+/g, " ");
      const normalized = spaced.replace(/ /g, "-");
      const key = `${kind}:${normalized}`;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          raw: trimmed,
          normalized,
          spaced,
          kind,
          locations: new Set<string>(),
        };
        map.set(key, entry);
      }
      entry.locations.add(location);
    }
  };

  for (const [theme, list] of Object.entries(input.roles)) {
    add("role", `roles[${theme}]`, list);
  }
  for (const [pool, list] of Object.entries(input.extraRoles ?? {})) {
    add("role", pool, list);
  }
  for (const [theme, list] of Object.entries(input.ancestries)) {
    add("ancestry", `ancestries[${theme}]`, list);
  }
  for (const [pool, list] of Object.entries(input.extraAncestries ?? {})) {
    add("ancestry", pool, list);
  }

  return [...map.values()].sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) || a.normalized.localeCompare(b.normalized),
  );
}

function matchAcknowledgements(
  entry: Pick<AccumulatorEntry, "kind" | "normalized">,
  isCovered: boolean,
  acknowledgedSet: ReadonlySet<string>,
  matchedAckKeys: Set<string>,
): boolean {
  if (isCovered) return false;
  const scopedKey = `${entry.kind}:${entry.normalized}`;
  let acknowledged = false;
  for (const key of [scopedKey, entry.normalized]) {
    if (acknowledgedSet.has(key)) {
      acknowledged = true;
      matchedAckKeys.add(key);
    }
  }
  return acknowledged;
}

function classifyCollectedEntry(
  entry: AccumulatorEntry,
  acknowledgedSet: ReadonlySet<string>,
  matchedAckKeys: Set<string>,
): GeneratorVocabItem {
  const isCovered =
    isKnownArtworkWord(entry.spaced) || isKnownArtworkWord(entry.normalized);
  const isPromotable =
    isCandidateWordShape(entry.normalized) &&
    VOCABULARY_WORD_PATTERN.test(entry.normalized);
  const status: GeneratorVocabStatus = isCovered
    ? "covered"
    : isPromotable
      ? "promotable"
      : "alias-needed";

  return {
    raw: entry.raw,
    normalized: entry.normalized,
    kind: entry.kind,
    suggestedFacet: entry.kind === "role" ? "specific-role" : "ancestry",
    status,
    locations: [...entry.locations].sort(),
    acknowledged: matchAcknowledgements(
      entry,
      isCovered,
      acknowledgedSet,
      matchedAckKeys,
    ),
  };
}

function evaluateDrift(
  input: GeneratorVocabInput,
  acknowledgedInput?: ReadonlySet<string> | readonly string[],
): GeneratorVocabDriftReport {
  const entries = collectEntries(input);
  const acknowledgedSet = new Set(acknowledgedInput ?? []);
  const matchedAckKeys = new Set<string>();

  const covered: GeneratorVocabItem[] = [];
  const missing: GeneratorVocabItem[] = [];
  const promotable: GeneratorVocabItem[] = [];
  const aliasNeeded: GeneratorVocabItem[] = [];
  const unacknowledgedMissing: GeneratorVocabItem[] = [];

  for (const entry of entries) {
    const item = classifyCollectedEntry(entry, acknowledgedSet, matchedAckKeys);
    if (item.status === "covered") {
      covered.push(item);
      continue;
    }
    missing.push(item);
    (item.status === "promotable" ? promotable : aliasNeeded).push(item);
    if (!item.acknowledged) unacknowledgedMissing.push(item);
  }

  return {
    totalUnique: entries.length,
    covered,
    missing,
    promotable,
    aliasNeeded,
    unacknowledgedMissing,
    staleAcknowledged: [...acknowledgedSet]
      .filter((key) => !matchedAckKeys.has(key))
      .sort(),
  };
}

/**
 * Pure drift audit comparing built-in generator role and ancestry pools against
 * the active (or provided) artwork vocabulary.
 */
export function auditGeneratorVocab(
  input: GeneratorVocabInput,
  options: GeneratorVocabDriftOptions = {},
): GeneratorVocabDriftReport {
  if (options.vocabulary) {
    return withArtworkVocabulary(options.vocabulary, () =>
      evaluateDrift(input, options.acknowledged),
    );
  }
  return evaluateDrift(input, options.acknowledged);
}

/** Formats a drift audit report into concise operator-facing plain text. */
export function formatGeneratorVocabDriftReport(
  report: GeneratorVocabDriftReport,
): string {
  const lines = [
    `Generator artwork vocabulary audit: ${report.covered.length}/${report.totalUnique} unique role/ancestry entries covered, ${report.missing.length} missing (${report.promotable.length} promotable, ${report.aliasNeeded.length} alias-needed).`,
  ];
  if (report.promotable.length > 0) {
    lines.push("Promotable (valid candidate & vocabulary word):");
    for (const item of report.promotable) {
      lines.push(
        `  - [${item.kind}] ${item.normalized} (facet: ${item.suggestedFacet}; ${item.locations.join(", ")})`,
      );
    }
  }
  if (report.aliasNeeded.length > 0) {
    lines.push("Alias-needed (fails direct candidate/vocabulary word shape):");
    for (const item of report.aliasNeeded) {
      lines.push(
        `  - [${item.kind}] "${item.raw}" -> ${item.normalized} (${item.locations.join(", ")})`,
      );
    }
  }
  if (report.unacknowledgedMissing.length > 0) {
    lines.push("Unacknowledged missing:");
    for (const item of report.unacknowledgedMissing) {
      lines.push(`  - ${item.kind}:${item.normalized}`);
    }
  }
  if (report.staleAcknowledged.length > 0) {
    lines.push("Stale acknowledged baseline keys (now covered or removed):");
    for (const key of report.staleAcknowledged) {
      lines.push(`  - ${key}`);
    }
  }
  return lines.join("\n");
}
