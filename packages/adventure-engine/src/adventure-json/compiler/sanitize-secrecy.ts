import { REDACTABLE_FIELDS_BY_COLLECTION } from "../reference-contract";
import type { AdventureJsonV1 } from "../schema";
import type { CompilableAdventureScenarioDocument } from "./types";

type GuardedRecord = {
  visibility?: "player-visible" | "gm-only";
  fieldVisibility?: Record<string, "player-visible" | "gm-only">;
};

export const MAX_SECRET_SOURCE_CHARS = 250_000;
export const MAX_SECRET_MATCHERS = 2_000;

interface AutomatonNode {
  next: Map<string, number>;
  fail: number;
  maxMatchLen: number;
}

interface SecretAutomaton {
  nodes: AutomatonNode[];
}

type PlainRecord = Record<string, unknown>;
type TextFallbacks = Record<string, (record: PlainRecord) => string>;

/**
 * Record collections whose text can reach players. `secrets` is excluded: the
 * schema pins every secret to `gm-only`, so its text only ever feeds matchers.
 */
const VISIBLE_RECORD_COLLECTIONS = [
  "locations",
  "actors",
  "factions",
  "scenes",
  "encounters",
  "clues",
  "rumours",
  "items",
  "endings",
  "unresolved",
] as const;
type VisibleCollection = (typeof VISIBLE_RECORD_COLLECTIONS)[number];

const COLLECTION_LABEL: Record<VisibleCollection, string> = {
  locations: "location",
  actors: "character",
  factions: "faction",
  scenes: "scene",
  encounters: "encounter",
  clues: "clue",
  rumours: "rumour",
  items: "item",
  endings: "ending",
  unresolved: "note",
};

/** Required non-label text per collection, so a full redaction never drops a schema-required field. */
const REQUIRED_TEXT: Record<VisibleCollection, readonly string[]> = {
  locations: ["name", "summary"],
  actors: ["name", "summary"],
  factions: ["name", "summary"],
  scenes: ["title", "summary"],
  encounters: ["description"],
  clues: ["text"],
  rumours: ["text"],
  items: ["name", "summary"],
  endings: ["description"],
  unresolved: ["message"],
};

/** Required text inside nested objects, keyed by the array or object field holding them. */
const NESTED_FALLBACKS: Record<string, TextFallbacks> = {
  branches: { description: () => "Continue" },
  alternativeSolutions: {
    method: () => "Alternative approach",
    description: (r) =>
      typeof r.method === "string" && r.method
        ? r.method
        : "Another way through",
  },
};

/** Keys that hold identifiers, enums, flags or URLs rather than prose. */
const NON_TEXT_KEYS = new Set([
  "id",
  "visibility",
  "fieldVisibility",
  "epistemicStatus",
  "kind",
  "truth",
  "code",
  "labels",
  "formatVersion",
  "version",
  "documentHash",
  "url",
]);

const LABEL_KEYS = new Set(["name", "title"]);

/**
 * Short structural labels on GM-only records (source navigation, solution
 * method names). They never become secret matchers, or a GM-only section name
 * like "Climax Crucible" would be stripped from every visible record. Visible
 * copies of these keys are still scrubbed against real secrets.
 */
const NON_SECRET_LABEL_KEYS = new Set([
  "anchor",
  "section",
  "chapter",
  "method",
]);

function isTextKey(key: string): boolean {
  return !NON_TEXT_KEYS.has(key) && !/Ids?$/.test(key);
}

function isPlainRecord(value: unknown): value is PlainRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFieldVisible(record: GuardedRecord, field: string): boolean {
  return (
    record.visibility !== "gm-only" &&
    record.fieldVisibility?.[field] !== "gm-only"
  );
}

function addSecretPhrase(phrases: Set<string>, phrase: string): void {
  if (phrases.has(phrase)) return;
  if (phrases.size >= MAX_SECRET_MATCHERS) {
    throw new Error(
      `Scenario secret phrases exceed compiler sanitization budget (${MAX_SECRET_MATCHERS} matchers).`,
    );
  }
  phrases.add(phrase);
}

/** Every prose string under `value`, skipping identifier and enum keys at any depth. */
function collectTextLeaves(
  value: unknown,
  out: Array<string | undefined>,
): void {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectTextLeaves(item, out);
  } else if (isPlainRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (isTextKey(key) && !NON_SECRET_LABEL_KEYS.has(key)) {
        collectTextLeaves(child, out);
      }
    }
  }
}

function visibleCollections(
  pkg: AdventureJsonV1,
): Array<[VisibleCollection, Array<GuardedRecord & PlainRecord>]> {
  return VISIBLE_RECORD_COLLECTIONS.map((name) => [
    name,
    pkg[name] as unknown as Array<GuardedRecord & PlainRecord>,
  ]);
}

/**
 * Collects every GM-only string in the compiled package: whole `gm-only` records,
 * `gm-only` fields of visible records, and all secrets. Built from the record
 * shape itself, so a new schema field is covered without listing it here.
 */
function collectGmOnlyPackageValues(
  pkg: AdventureJsonV1,
): Array<string | undefined> {
  const out: Array<string | undefined> = [];
  for (const [, records] of visibleCollections(pkg)) {
    for (const record of records) {
      if (record.visibility === "gm-only") {
        collectTextLeaves(record, out);
        continue;
      }
      for (const [field, visibility] of Object.entries(
        record.fieldVisibility ?? {},
      )) {
        if (visibility === "gm-only") collectTextLeaves(record[field], out);
      }
    }
  }
  collectTextLeaves(pkg.secrets, out);
  return out;
}

/**
 * Lowercases without moving any UTF-16 offset. `toLowerCase()` can lengthen a
 * string (U+0130 "İ" becomes two code units), which would shift match spans
 * against the original text and let redaction skip the secret. A code point
 * whose lowercase form changes length is kept as-is; phrases and text use the
 * same fold, so they still match each other exactly.
 */
function foldCasePreservingIndices(text: string): string {
  // ASCII lowercases one-to-one, so the common case skips the per-character walk.
  if (!/[^\p{ASCII}]/u.test(text)) return text.toLowerCase();
  let out = "";
  for (const char of text) {
    const folded = char.toLowerCase();
    out += folded.length === char.length ? folded : char;
  }
  return out;
}

function insertAutomatonPhrase(nodes: AutomatonNode[], phrase: string): void {
  const lower = foldCasePreservingIndices(phrase);
  if (!lower) return;
  let state = 0;
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i]!;
    let nextState = nodes[state]!.next.get(ch);
    if (nextState === undefined) {
      nextState = nodes.length;
      nodes.push({ next: new Map(), fail: 0, maxMatchLen: 0 });
      nodes[state]!.next.set(ch, nextState);
    }
    state = nextState;
  }
  if (lower.length > nodes[state]!.maxMatchLen) {
    nodes[state]!.maxMatchLen = lower.length;
  }
}

function buildAutomatonFailures(nodes: AutomatonNode[]): void {
  const queue = [...nodes[0]!.next.values()];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head]!;
    for (const [ch, target] of nodes[current]!.next) {
      let fallback = nodes[current]!.fail;
      while (fallback !== 0 && !nodes[fallback]!.next.has(ch)) {
        fallback = nodes[fallback]!.fail;
      }
      const failState = nodes[fallback]!.next.get(ch) ?? 0;
      nodes[target]!.fail = failState;
      if (nodes[failState]!.maxMatchLen > nodes[target]!.maxMatchLen) {
        nodes[target]!.maxMatchLen = nodes[failState]!.maxMatchLen;
      }
      queue.push(target);
    }
  }
}

function buildSecretAutomaton(phrases: Iterable<string>): SecretAutomaton {
  const nodes: AutomatonNode[] = [{ next: new Map(), fail: 0, maxMatchLen: 0 }];
  for (const phrase of phrases) insertAutomatonPhrase(nodes, phrase);
  buildAutomatonFailures(nodes);
  return { nodes };
}

function collectSecretAutomaton(
  scenario: CompilableAdventureScenarioDocument,
  pkg: AdventureJsonV1,
): SecretAutomaton {
  const raw: Array<string | undefined> = [
    scenario.lockedTruth.hiddenTruth,
    scenario.lockedTruth.villainMotive,
    scenario.lockedTruth.midpointTurn,
    ...scenario.outcomes,
    ...scenario.npcs.flatMap((n) => [
      n.secret,
      n.agenda,
      n.leverage,
      n.dilemma,
      n.horizon?.stakes,
    ]),
    ...scenario.locations.flatMap((l) => [
      l.leverage,
      l.dilemma,
      l.horizon?.stakes,
    ]),
    ...scenario.threats.flatMap((t) => [t.escalates, t.horizon?.stakes]),
    ...scenario.discoveries.map((d) => d.horizon?.stakes),
    ...scenario.climaxSetPieces.flatMap((c) => [
      c.title,
      c.situation,
      c.dynamicElements,
      c.stakes,
      c.horizon?.stakes,
    ]),
    ...collectGmOnlyPackageValues(pkg),
  ];
  let totalChars = 0;
  const phrases = new Set<string>();
  for (const item of raw) {
    const trimmed = item?.trim();
    if (!trimmed) continue;
    totalChars += trimmed.length;
    if (totalChars > MAX_SECRET_SOURCE_CHARS) {
      throw new Error(
        `Scenario secret text exceeds compiler sanitization budget (${MAX_SECRET_SOURCE_CHARS} chars).`,
      );
    }
    addSecretPhrase(phrases, trimmed);
    for (const sentence of trimmed.split(/(?<=[.!?])\s+/)) {
      const s = sentence.trim();
      if (s.length >= 12) addSecretPhrase(phrases, s);
    }
  }
  return buildSecretAutomaton(phrases);
}

function collectAutomatonSpans(
  lower: string,
  nodes: AutomatonNode[],
): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let state = 0;
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i]!;
    while (state !== 0 && !nodes[state]!.next.has(ch)) {
      state = nodes[state]!.fail;
    }
    state = nodes[state]!.next.get(ch) ?? 0;
    const matchLen = nodes[state]!.maxMatchLen;
    if (matchLen > 0) spans.push([i - matchLen + 1, i + 1]);
  }
  return spans;
}

function applyRedactionSpans(
  out: string,
  spans: Array<[number, number]>,
): string {
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let result = "";
  let cursor = 0;
  for (const [start, end] of spans) {
    if (end <= cursor) continue;
    if (start > cursor) result += out.slice(cursor, start);
    cursor = end;
  }
  if (cursor < out.length) result += out.slice(cursor);
  return result.replace(/\s{2,}/g, " ").trim();
}

/** Redacts matched secret spans; returns the input untouched when nothing matches. */
function stripSecrets(text: string, automaton: SecretAutomaton): string {
  if (!text) return "";
  const out = text.replace(/\bsecretly critical\b/gi, "notable");
  if (automaton.nodes.length <= 1) return out;
  const spans = collectAutomatonSpans(
    foldCasePreservingIndices(out),
    automaton.nodes,
  );
  return spans.length === 0 ? out : applyRedactionSpans(out, spans);
}

function scrubStringField(
  record: PlainRecord,
  key: string,
  value: string,
  automaton: SecretAutomaton,
  fallback: ((record: PlainRecord) => string) | undefined,
): void {
  const cleaned = stripSecrets(value, automaton);
  if (cleaned) record[key] = cleaned;
  else if (fallback) record[key] = fallback(record);
  else delete record[key];
}

function scrubArrayField(
  record: PlainRecord,
  key: string,
  value: unknown[],
  automaton: SecretAutomaton,
): void {
  if (value.length > 0 && value.every((v) => typeof v === "string")) {
    const cleaned = value
      .map((v) => stripSecrets(v as string, automaton))
      .filter(Boolean);
    if (cleaned.length > 0) record[key] = cleaned;
    else delete record[key];
    return;
  }
  for (const item of value) {
    if (isPlainRecord(item)) {
      scrubTextFields(item, automaton, NESTED_FALLBACKS[key] ?? {});
    }
  }
}

/**
 * Scrubs every prose field of `record` in place, recursing into nested objects
 * and arrays. Labels (`name`, `title`) go first so text fallbacks can reuse the
 * already-cleaned label. A fully redacted field takes its fallback when one is
 * given (schema-required text) and is removed otherwise (optional text).
 */
function scrubTextFields(
  record: PlainRecord,
  automaton: SecretAutomaton,
  fallbacks: TextFallbacks,
  isHiddenField: (key: string) => boolean = () => false,
): void {
  const keys = Object.keys(record).sort(
    (a, b) => Number(LABEL_KEYS.has(b)) - Number(LABEL_KEYS.has(a)),
  );
  for (const key of keys) {
    if (!isTextKey(key) || isHiddenField(key)) continue;
    const value = record[key];
    if (typeof value === "string") {
      scrubStringField(record, key, value, automaton, fallbacks[key]);
    } else if (Array.isArray(value)) {
      scrubArrayField(record, key, value, automaton);
    } else if (isPlainRecord(value)) {
      scrubTextFields(value, automaton, NESTED_FALLBACKS[key] ?? {});
    }
  }
}

function recordFallbacks(collection: VisibleCollection): TextFallbacks {
  const generic = `Unnamed ${COLLECTION_LABEL[collection]}`;
  const labelOf = (r: PlainRecord): string =>
    (typeof r.name === "string" && r.name) ||
    (typeof r.title === "string" && r.title) ||
    generic;
  return Object.fromEntries(
    REQUIRED_TEXT[collection].map((key) => [
      key,
      LABEL_KEYS.has(key) ? () => generic : labelOf,
    ]),
  );
}

/**
 * Package header first: the title is cleaned before premise and source
 * fallbacks read it, so no fallback can reintroduce the raw scenario title.
 */
function scrubPackageHeader(
  pkg: AdventureJsonV1,
  automaton: SecretAutomaton,
): void {
  pkg.title = stripSecrets(pkg.title, automaton) || "Untitled Adventure";
  if (pkg.description !== undefined) {
    const description = stripSecrets(pkg.description, automaton);
    if (description) pkg.description = description;
    else delete pkg.description;
  }
  const title = pkg.title;
  scrubTextFields(pkg.premise as PlainRecord, automaton, {
    background: () => title,
    hook: () => `Explore ${title}.`,
  });
  scrubTextFields(pkg.source as PlainRecord, automaton, { title: () => title });
  if (pkg.system) {
    scrubTextFields(pkg.system as PlainRecord, automaton, {
      name: () => "Unspecified system",
    });
  }
}

function scrubVisibleNarratives(
  pkg: AdventureJsonV1,
  automaton: SecretAutomaton,
): void {
  scrubPackageHeader(pkg, automaton);
  for (const [collection, records] of visibleCollections(pkg)) {
    const fallbacks = recordFallbacks(collection);
    for (const record of records) {
      if (record.visibility === "gm-only") continue;
      scrubTextFields(
        record,
        automaton,
        fallbacks,
        (key) => record.fieldVisibility?.[key] === "gm-only",
      );
    }
  }
}

/**
 * A `gm-only` record whose label already appears in player-visible text is
 * shown by label only: every other redactable prose field stays `gm-only`, so
 * revealing the label can never surface its summary, aliases or role.
 */
function gmOnlyFieldsExcept(
  collection: "encounters" | "actors",
  label: string,
): Record<string, "gm-only"> {
  return Object.fromEntries(
    REDACTABLE_FIELDS_BY_COLLECTION[collection]
      // Single-ID links point at records players can already see, so hiding
      // them protects nothing; every prose field and actor list is hidden.
      .filter((field) => field !== label && !field.endsWith("Id"))
      .map((field) => [field, "gm-only" as const]),
  );
}

function protectCollidingGmRecords<T extends GuardedRecord>(
  records: T[],
  labelOf: (r: T) => string | undefined,
  gmFields: Record<string, "gm-only">,
  playerVisibleBlob: string,
): void {
  for (const record of records) {
    const label = labelOf(record)?.trim();
    if (
      record.visibility === "gm-only" &&
      label &&
      playerVisibleBlob.includes(label.toLowerCase())
    ) {
      record.visibility = "player-visible";
      record.fieldVisibility = { ...record.fieldVisibility, ...gmFields };
    }
  }
}

function pushVisibleFields(
  parts: string[],
  records: ReadonlyArray<GuardedRecord & Record<string, unknown>>,
  fields: readonly string[],
): void {
  for (const rec of records) {
    if (rec.visibility === "gm-only") continue;
    for (const field of fields) {
      const value = rec[field];
      if (typeof value === "string" && isFieldVisible(rec, field)) {
        parts.push(value);
      }
    }
  }
}

function buildPlayerVisibleBlob(pkg: AdventureJsonV1): string {
  const parts: string[] = [
    pkg.title,
    pkg.description ?? "",
    pkg.premise.background,
    pkg.premise.hook,
    ...(pkg.premise.theme ?? []),
    pkg.premise.tone ?? "",
  ];
  pushVisibleFields(parts, pkg.locations, ["name", "summary", "description"]);
  pushVisibleFields(parts, pkg.factions, ["name", "summary", "description"]);
  pushVisibleFields(parts, pkg.scenes, ["title", "summary", "body"]);
  for (const scene of pkg.scenes) {
    if (scene.readAloud && isFieldVisible(scene, "readAloud")) {
      parts.push(
        typeof scene.readAloud === "string"
          ? scene.readAloud
          : scene.readAloud.join(" "),
      );
    }
  }
  pushVisibleFields(parts, pkg.encounters, ["title", "description"]);
  pushVisibleFields(parts, pkg.actors, ["name", "summary"]);
  pushVisibleFields(parts, pkg.clues, ["text"]);
  pushVisibleFields(parts, pkg.rumours, ["text"]);
  pushVisibleFields(parts, pkg.items, ["name", "summary"]);
  pushVisibleFields(parts, pkg.endings, ["title"]);
  return parts.join(" ").toLowerCase();
}

/**
 * Redacts GM-only secret phrases from player-visible narrative fields and ensures
 * whole-record `gm-only` labels do not collide with player-visible strings.
 */
export function sanitizePackageSecrecy(
  pkg: AdventureJsonV1,
  scenario: CompilableAdventureScenarioDocument,
): void {
  const secretAutomaton = collectSecretAutomaton(scenario, pkg);
  scrubVisibleNarratives(pkg, secretAutomaton);
  const playerVisibleBlob = buildPlayerVisibleBlob(pkg);

  protectCollidingGmRecords(
    pkg.encounters,
    (e) => e.title,
    gmOnlyFieldsExcept("encounters", "title"),
    playerVisibleBlob,
  );
  protectCollidingGmRecords(
    pkg.actors,
    (a) => a.name,
    gmOnlyFieldsExcept("actors", "name"),
    playerVisibleBlob,
  );
}
