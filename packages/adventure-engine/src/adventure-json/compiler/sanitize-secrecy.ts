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

function collectGuardedStringFields(
  out: Array<string | undefined>,
  record: GuardedRecord & Record<string, unknown>,
  fields: readonly string[],
): void {
  for (const field of fields) {
    if (isFieldVisible(record, field)) continue;
    const value = record[field];
    if (typeof value === "string") {
      out.push(value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") out.push(item);
      }
    }
  }
}

function collectCollectionFields<
  T extends GuardedRecord & Record<string, unknown>,
>(
  out: Array<string | undefined>,
  records: readonly T[],
  fields: readonly string[],
): void {
  for (const rec of records) {
    collectGuardedStringFields(out, rec, fields);
  }
}

function collectGuardedNestedDescriptions(
  out: Array<string | undefined>,
  records: ReadonlyArray<GuardedRecord>,
  nestedField: string,
  itemsOf: (rec: never) => ReadonlyArray<{ description?: string }> | undefined,
): void {
  for (const rec of records) {
    if (isFieldVisible(rec, nestedField)) continue;
    for (const item of itemsOf(rec as never) ?? []) {
      out.push(item.description);
    }
  }
}

function collectGmOnlyPackageValues(
  pkg: AdventureJsonV1,
): Array<string | undefined> {
  const out: Array<string | undefined> = [];
  collectCollectionFields(out, pkg.locations, [
    "name",
    "summary",
    "description",
  ]);
  collectGuardedNestedDescriptions(
    out,
    pkg.locations,
    "connections",
    (l: AdventureJsonV1["locations"][number]) => l.connections,
  );
  collectCollectionFields(out, pkg.factions, [
    "name",
    "summary",
    "description",
  ]);
  collectCollectionFields(out, pkg.scenes, [
    "title",
    "summary",
    "body",
    "readAloud",
  ]);
  collectGuardedNestedDescriptions(
    out,
    pkg.scenes,
    "branches",
    (s: AdventureJsonV1["scenes"][number]) => s.branches,
  );
  collectCollectionFields(out, pkg.encounters, [
    "title",
    "description",
    "conditions",
  ]);
  collectGuardedNestedDescriptions(
    out,
    pkg.encounters,
    "alternativeSolutions",
    (e: AdventureJsonV1["encounters"][number]) => e.alternativeSolutions,
  );
  collectCollectionFields(out, pkg.actors, [
    "name",
    "summary",
    "description",
    "role",
    "motivation",
    "disposition",
  ]);
  collectCollectionFields(out, pkg.clues, ["text"]);
  collectCollectionFields(out, pkg.rumours, ["text"]);
  collectCollectionFields(out, pkg.items, ["name", "summary", "description"]);
  collectCollectionFields(out, pkg.endings, [
    "title",
    "description",
    "conditions",
  ]);
  collectCollectionFields(out, pkg.secrets, ["text"]);
  return out;
}

function insertAutomatonPhrase(nodes: AutomatonNode[], phrase: string): void {
  const lower = phrase.toLowerCase();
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

function stripSecrets(text: string, automaton: SecretAutomaton): string {
  if (!text) return "";
  const out = text.replace(/\bsecretly critical\b/gi, "notable");
  if (automaton.nodes.length <= 1) return out.replace(/\s{2,}/g, " ").trim();
  const spans = collectAutomatonSpans(out.toLowerCase(), automaton.nodes);
  return spans.length === 0
    ? out.replace(/\s{2,}/g, " ").trim()
    : applyRedactionSpans(out, spans);
}

function scrubOptionalField(
  value: string | undefined,
  phrases: SecretAutomaton,
): string | undefined {
  if (!value) return value;
  return stripSecrets(value, phrases) || undefined;
}

function scrubStringList(
  values: readonly string[] | undefined,
  phrases: SecretAutomaton,
): string[] | undefined {
  if (!values) return values;
  const cleaned = values.map((v) => stripSecrets(v, phrases)).filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
}

function scrubRequired<
  K extends string,
  T extends GuardedRecord & Record<K, string>,
>(record: T, field: K, fallback: string, phrases: SecretAutomaton): void {
  if (record[field] && isFieldVisible(record, field)) {
    record[field] = (stripSecrets(record[field], phrases) || fallback) as T[K];
  }
}

function scrubOptional<
  K extends string,
  T extends GuardedRecord & Partial<Record<K, string>>,
>(record: T, field: K, phrases: SecretAutomaton): void {
  const value = record[field];
  if (typeof value === "string" && isFieldVisible(record, field)) {
    record[field] = scrubOptionalField(value, phrases) as T[K];
  }
}

function scrubLocation(
  loc: AdventureJsonV1["locations"][number],
  phrases: SecretAutomaton,
): void {
  scrubRequired(loc, "summary", loc.name, phrases);
  scrubOptional(loc, "description", phrases);
  if (!loc.connections || !isFieldVisible(loc, "connections")) return;
  for (const conn of loc.connections) {
    if (conn.description) {
      conn.description =
        stripSecrets(conn.description, phrases) || conn.targetLocationId;
    }
  }
}

function scrubScene(
  scene: AdventureJsonV1["scenes"][number],
  phrases: SecretAutomaton,
): void {
  scrubRequired(scene, "summary", scene.title, phrases);
  scrubOptional(scene, "body", phrases);
  if (scene.readAloud && isFieldVisible(scene, "readAloud")) {
    scene.readAloud =
      typeof scene.readAloud === "string"
        ? scrubOptionalField(scene.readAloud, phrases)
        : scrubStringList(scene.readAloud, phrases);
  }
  if (!scene.branches || !isFieldVisible(scene, "branches")) return;
  for (const branch of scene.branches) {
    branch.description =
      stripSecrets(branch.description, phrases) || "Continue";
  }
}

function scrubEncounter(
  enc: AdventureJsonV1["encounters"][number],
  phrases: SecretAutomaton,
): void {
  scrubRequired(enc, "description", enc.title || enc.id, phrases);
  if (enc.conditions && isFieldVisible(enc, "conditions")) {
    enc.conditions = scrubStringList(enc.conditions, phrases);
  }
  if (!isFieldVisible(enc, "alternativeSolutions")) return;
  for (const sol of enc.alternativeSolutions) {
    sol.description = stripSecrets(sol.description, phrases) || sol.method;
  }
}

function scrubActor(
  actor: AdventureJsonV1["actors"][number],
  phrases: SecretAutomaton,
): void {
  scrubRequired(actor, "summary", actor.name, phrases);
  scrubOptional(actor, "description", phrases);
  scrubOptional(actor, "role", phrases);
  scrubOptional(actor, "motivation", phrases);
  scrubOptional(actor, "disposition", phrases);
}

function scrubWorldEntities(
  pkg: AdventureJsonV1,
  phrases: SecretAutomaton,
): void {
  for (const item of pkg.items) {
    scrubRequired(item, "summary", item.name, phrases);
    scrubOptional(item, "description", phrases);
  }
  for (const faction of pkg.factions) {
    scrubRequired(faction, "summary", faction.name, phrases);
    scrubOptional(faction, "description", phrases);
  }
  for (const ending of pkg.endings) {
    scrubRequired(ending, "description", ending.title || ending.id, phrases);
    if (ending.conditions && isFieldVisible(ending, "conditions")) {
      ending.conditions = scrubStringList(ending.conditions, phrases);
    }
  }
}

function scrubPremiseAndOverview(
  pkg: AdventureJsonV1,
  phrases: SecretAutomaton,
): void {
  if (pkg.description) {
    pkg.description = scrubOptionalField(pkg.description, phrases);
  }
  pkg.premise.background =
    stripSecrets(pkg.premise.background, phrases) || pkg.title;
  pkg.premise.hook =
    stripSecrets(pkg.premise.hook, phrases) || `Explore ${pkg.title}.`;
  if (pkg.premise.theme) {
    const cleanedTheme = scrubStringList(pkg.premise.theme, phrases);
    if (cleanedTheme) {
      pkg.premise.theme = cleanedTheme;
    } else {
      delete pkg.premise.theme;
    }
  }
  if (pkg.premise.tone) {
    pkg.premise.tone = scrubOptionalField(pkg.premise.tone, phrases);
  }
}

function scrubVisibleNarratives(
  pkg: AdventureJsonV1,
  phrases: SecretAutomaton,
): void {
  scrubPremiseAndOverview(pkg, phrases);
  for (const loc of pkg.locations) scrubLocation(loc, phrases);
  for (const scene of pkg.scenes) scrubScene(scene, phrases);
  for (const enc of pkg.encounters) scrubEncounter(enc, phrases);
  for (const clue of pkg.clues) scrubRequired(clue, "text", clue.id, phrases);
  for (const r of pkg.rumours) scrubRequired(r, "text", r.id, phrases);
  for (const actor of pkg.actors) scrubActor(actor, phrases);
  scrubWorldEntities(pkg, phrases);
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
    {
      description: "gm-only",
      conditions: "gm-only",
      actorIds: "gm-only",
      alternativeSolutions: "gm-only",
    },
    playerVisibleBlob,
  );
  protectCollidingGmRecords(
    pkg.actors,
    (a) => a.name,
    { description: "gm-only", motivation: "gm-only", role: "gm-only" },
    playerVisibleBlob,
  );
}
