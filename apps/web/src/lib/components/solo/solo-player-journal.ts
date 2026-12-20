import {
  createHiddenTextLeakageMatcher,
  extractEstablishedItemCustody,
  type AdventureSession,
} from "@codex/adventure-engine";
import type {
  SoloPlayerDiscovery,
  SoloPlayerFact,
  SoloPlayerLead,
  SoloPlayerPerson,
  SoloPlayerPlace,
  SoloPlayerTurn,
  SoloPlayerView,
} from "./solo-player-view.js";

export type SoloJournalTab =
  | "discoveries"
  | "situation"
  | "recap"
  | "character";

export const SOLO_JOURNAL_TABS: ReadonlyArray<{
  id: SoloJournalTab;
  label: string;
}> = [
  { id: "discoveries", label: "Discoveries" },
  { id: "situation", label: "Situation" },
  { id: "recap", label: "Recap" },
  { id: "character", label: "Character" },
];

export interface SoloCharacterNumericField {
  id: string;
  label: string;
  value: number | null;
  detail?: string;
}

export interface SoloCharacterCondition {
  id: string;
  label: string;
  detail?: string;
}

export interface SoloCharacterInventoryItem {
  id: string;
  name: string;
  quantity?: number | null;
  note?: string;
  source?: "sheet" | "play";
}

export interface SoloStructuredCharacterInput {
  abilities?: ReadonlyArray<SoloCharacterNumericField>;
  inventory?: ReadonlyArray<SoloCharacterInventoryItem>;
  conditions?: ReadonlyArray<SoloCharacterCondition>;
  resources?: ReadonlyArray<SoloCharacterNumericField>;
}

export interface SoloPlayerCharacterSheet {
  name: string;
  description?: string;
  abilities: SoloCharacterNumericField[];
  inventory: SoloCharacterInventoryItem[];
  conditions: SoloCharacterCondition[];
  resources: SoloCharacterNumericField[];
  dicePresets: Array<{ id: string; label: string; expression: string }>;
  hasStructuredSheet: boolean;
}

export interface SoloJournalPersonDetail extends SoloPlayerPerson {
  linkedFacts: SoloPlayerFact[];
}

export interface SoloPlayerJournalData {
  discoveries: SoloPlayerDiscovery[];
  facts: SoloPlayerFact[];
  places: SoloPlayerPlace[];
  people: SoloJournalPersonDetail[];
  situation: string | null;
  location: string | null;
  elapsedLabel: string | null;
  activeObjectives: Array<{ id: string; text: string }>;
  activeLeads: SoloPlayerLead[];
  resolvedLeads: SoloPlayerLead[];
  recapTurns: SoloPlayerTurn[];
  character: SoloPlayerCharacterSheet;
}

export interface DeriveSoloPlayerJournalInput {
  session: AdventureSession | null;
  view: SoloPlayerView;
  structuredCharacter?: SoloStructuredCharacterInput | null;
}

/** Distinguish missing/unknown numeric values from an explicit zero. */
export function formatSoloNumericValue(value: number | null): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return "Unknown";
}

type HiddenTextMatcher = (text: string) => boolean;

function safeJournalText(
  hasHiddenLeak: HiddenTextMatcher | null,
  raw: string | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (hasHiddenLeak?.(trimmed)) {
    return null;
  }
  return trimmed;
}

function buildSanitizedCustodySession(
  session: AdventureSession,
  view: SoloPlayerView,
  visibleFactIds: ReadonlySet<string>,
): AdventureSession {
  const visiblePeopleIds = new Set(view.knownPeople.map((p) => p.id));
  return {
    ...session,
    visibleState: {
      ...session.visibleState,
      knownFacts: view.factsHere.map((fact) => ({
        id: fact.id,
        text: fact.text,
        source: "provisional" as const,
      })),
    },
    provisionalFacts: (session.provisionalFacts ?? []).filter(
      (fact) =>
        fact.visibility === "player-visible" && visibleFactIds.has(fact.id),
    ),
    people: (session.people ?? []).filter((person) =>
      visiblePeopleIds.has(person.id),
    ),
    causalCommitments: [],
  };
}

function normalizeInventoryName(raw: string): string {
  return raw.trim().toLowerCase();
}

function normalizeSheetInventory(
  hasHiddenLeak: HiddenTextMatcher | null,
  sheetItems: ReadonlyArray<SoloCharacterInventoryItem>,
  seen: Set<string>,
): SoloCharacterInventoryItem[] {
  const items: SoloCharacterInventoryItem[] = [];
  for (const entry of sheetItems) {
    const name = safeJournalText(hasHiddenLeak, entry.name);
    if (!name) continue;
    const key = normalizeInventoryName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const note = safeJournalText(hasHiddenLeak, entry.note) ?? undefined;
    items.push({
      id: entry.id,
      name,
      ...(entry.quantity !== undefined ? { quantity: entry.quantity } : {}),
      ...(note ? { note } : {}),
      source: entry.source ?? "sheet",
    });
  }
  return items;
}

function extractPlayInventory(
  session: AdventureSession,
  hasHiddenLeak: HiddenTextMatcher | null,
  view: SoloPlayerView,
  visibleFactIds: ReadonlySet<string>,
  seen: Set<string>,
): SoloCharacterInventoryItem[] {
  const items: SoloCharacterInventoryItem[] = [];
  const sanitized = buildSanitizedCustodySession(session, view, visibleFactIds);
  for (const entry of extractEstablishedItemCustody(sanitized)) {
    if (!entry.custodianKey.startsWith("hero:")) continue;
    const name = safeJournalText(hasHiddenLeak, entry.item);
    if (!name) continue;
    const key = normalizeInventoryName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ id: `play-item:${entry.itemKey}`, name, source: "play" });
  }
  return items;
}

function mergeInventory(
  session: AdventureSession | null,
  hasHiddenLeak: HiddenTextMatcher | null,
  view: SoloPlayerView,
  visibleFactIds: ReadonlySet<string>,
  sheetItems: ReadonlyArray<SoloCharacterInventoryItem>,
): SoloCharacterInventoryItem[] {
  const seen = new Set<string>();
  const items = normalizeSheetInventory(hasHiddenLeak, sheetItems, seen);
  if (!session) return items;
  return [
    ...items,
    ...extractPlayInventory(session, hasHiddenLeak, view, visibleFactIds, seen),
  ];
}

function normalizeSheetConditions(
  hasHiddenLeak: HiddenTextMatcher | null,
  sheetConditions: ReadonlyArray<SoloCharacterCondition>,
): SoloCharacterCondition[] {
  const out: SoloCharacterCondition[] = [];
  for (const cond of sheetConditions) {
    const label = safeJournalText(hasHiddenLeak, cond.label);
    if (!label) continue;
    const detail = safeJournalText(hasHiddenLeak, cond.detail) ?? undefined;
    out.push({ id: cond.id, label, ...(detail ? { detail } : {}) });
  }
  return out;
}

function extractAppliedEsserConditions(
  session: AdventureSession | null,
  hasHiddenLeak: HiddenTextMatcher | null,
): SoloCharacterCondition[] {
  const out: SoloCharacterCondition[] = [];
  for (const entry of session?.esserLedger ?? []) {
    if (entry.status !== "applied" || entry.target !== "player") continue;
    const label =
      entry.action === "strike" ? "Applied strike" : "Applied recovery";
    const detail = safeJournalText(hasHiddenLeak, entry.note ?? entry.reason);
    out.push({
      id: `esser:${entry.id}`,
      label,
      ...(detail ? { detail } : {}),
    });
  }
  return out;
}

function buildConditions(
  session: AdventureSession | null,
  hasHiddenLeak: HiddenTextMatcher | null,
  sheetConditions: ReadonlyArray<SoloCharacterCondition>,
): SoloCharacterCondition[] {
  return [
    ...normalizeSheetConditions(hasHiddenLeak, sheetConditions),
    ...extractAppliedEsserConditions(session, hasHiddenLeak),
  ];
}

function normalizeNumericFields(
  hasHiddenLeak: HiddenTextMatcher | null,
  fields: ReadonlyArray<SoloCharacterNumericField>,
): SoloCharacterNumericField[] {
  const out: SoloCharacterNumericField[] = [];
  for (const field of fields) {
    const label = safeJournalText(hasHiddenLeak, field.label);
    if (!label) continue;
    const detail = safeJournalText(hasHiddenLeak, field.detail) ?? undefined;
    const value =
      typeof field.value === "number" && Number.isFinite(field.value)
        ? field.value
        : null;
    out.push({ id: field.id, label, value, ...(detail ? { detail } : {}) });
  }
  return out;
}

function buildResources(
  session: AdventureSession | null,
  hasHiddenLeak: HiddenTextMatcher | null,
  sheetResources: ReadonlyArray<SoloCharacterNumericField>,
): SoloCharacterNumericField[] {
  const resources = normalizeNumericFields(hasHiddenLeak, sheetResources);
  const seen = new Set(resources.map((r) => r.label.toLowerCase()));
  for (const counter of session?.resourceCounters ?? []) {
    const label = safeJournalText(hasHiddenLeak, counter.label);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    const value =
      typeof counter.value === "number" && Number.isFinite(counter.value)
        ? counter.value
        : null;
    resources.push({ id: `counter:${counter.id}`, label, value });
  }
  return resources;
}

function buildDicePresets(
  session: AdventureSession | null,
  hasHiddenLeak: HiddenTextMatcher | null,
): Array<{ id: string; label: string; expression: string }> {
  const presets: Array<{ id: string; label: string; expression: string }> = [];
  for (const preset of session?.dicePresets ?? []) {
    const label = safeJournalText(hasHiddenLeak, preset.label);
    const expression = safeJournalText(hasHiddenLeak, preset.expression);
    if (label && expression) {
      presets.push({ id: preset.id, label, expression });
    }
  }
  return presets;
}

function buildPeopleDetails(view: SoloPlayerView): SoloJournalPersonDetail[] {
  const factsById = new Map(view.provisionalFacts.map((f) => [f.id, f]));
  return view.knownPeople.map((person) => ({
    ...person,
    linkedFacts: person.linkedFactIds
      .map((id) => factsById.get(id))
      .filter((fact): fact is SoloPlayerFact => Boolean(fact)),
  }));
}

/**
 * Derive a strictly player-safe Journal and Character Sheet view from the
 * projected `SoloPlayerView` plus optional structured sheet data.
 */
export function deriveSoloPlayerJournal(
  input: DeriveSoloPlayerJournalInput,
): SoloPlayerJournalData {
  const { session, view, structuredCharacter = null } = input;
  const visibleFactIds = new Set(view.provisionalFacts.map((fact) => fact.id));
  const hasHiddenLeak = session
    ? createHiddenTextLeakageMatcher(session)
    : null;

  const abilities = normalizeNumericFields(
    hasHiddenLeak,
    structuredCharacter?.abilities ?? [],
  );
  const inventory = mergeInventory(
    session,
    hasHiddenLeak,
    view,
    visibleFactIds,
    structuredCharacter?.inventory ?? [],
  );
  const conditions = buildConditions(
    session,
    hasHiddenLeak,
    structuredCharacter?.conditions ?? [],
  );
  const resources = buildResources(
    session,
    hasHiddenLeak,
    structuredCharacter?.resources ?? [],
  );
  const dicePresets = buildDicePresets(session, hasHiddenLeak);
  const hasStructuredSheet =
    abilities.length > 0 || conditions.length > 0 || resources.length > 0;

  return {
    discoveries: view.discoveries,
    facts: view.provisionalFacts,
    places: view.knownPlaces,
    people: buildPeopleDetails(view),
    situation: view.situation,
    location: view.location,
    elapsedLabel: view.elapsedLabel,
    activeObjectives: view.objectives,
    activeLeads: view.leads.filter((lead) => lead.status === "open"),
    resolvedLeads: view.leads.filter((lead) => lead.status !== "open"),
    recapTurns: view.transcript,
    character: {
      name: view.playerCharacter.name,
      ...(view.playerCharacter.description
        ? { description: view.playerCharacter.description }
        : {}),
      abilities,
      inventory,
      conditions,
      resources,
      dicePresets,
      hasStructuredSheet,
    },
  };
}
