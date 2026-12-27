import {
  createHiddenTextMatcher,
  extractEstablishedItemCustody,
  type AdventureSession,
  type PlayScenarioMapProjection,
  type PlayerClockProjection,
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
  /** Editable counters the player may see; all of them, even if a sheet has the same label. */
  counters: Array<{ id: string; label: string; value: number }>;
  discoveries: SoloPlayerDiscovery[];
  facts: SoloPlayerFact[];
  places: SoloPlayerPlace[];
  scenarioMap: PlayScenarioMapProjection | null;
  people: SoloJournalPersonDetail[];
  situation: string | null;
  location: string | null;
  elapsedLabel: string | null;
  clock: PlayerClockProjection | null;
  isUnexpandedHorizon: boolean;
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

type HiddenTextPredicate = (text: string) => boolean;

function safeJournalText(
  isHiddenText: HiddenTextPredicate,
  raw: string | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isHiddenText(trimmed)) {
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
      knownFacts: view.knownFacts.map((fact) => ({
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
    itemCustody: (session.itemCustody ?? []).filter(
      (entry) => entry.visibility === "player-visible",
    ),
  };
}

function normalizeInventoryName(raw: string): string {
  return raw.trim().toLowerCase();
}

function normalizeSheetInventory(
  isHiddenText: HiddenTextPredicate,
  sheetItems: ReadonlyArray<SoloCharacterInventoryItem>,
  seen: Set<string>,
): SoloCharacterInventoryItem[] {
  const items: SoloCharacterInventoryItem[] = [];
  for (const entry of sheetItems) {
    const name = safeJournalText(isHiddenText, entry.name);
    if (!name) continue;
    const key = normalizeInventoryName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const note = safeJournalText(isHiddenText, entry.note) ?? undefined;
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
  isHiddenText: HiddenTextPredicate,
  view: SoloPlayerView,
  visibleFactIds: ReadonlySet<string>,
  seen: Set<string>,
): SoloCharacterInventoryItem[] {
  const items: SoloCharacterInventoryItem[] = [];
  const sanitized = buildSanitizedCustodySession(session, view, visibleFactIds);
  for (const entry of extractEstablishedItemCustody(sanitized, {
    visibility: "player-visible",
  })) {
    if (!entry.custodianKey.startsWith("hero:")) continue;
    const name = safeJournalText(isHiddenText, entry.item);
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
  isHiddenText: HiddenTextPredicate,
  view: SoloPlayerView,
  visibleFactIds: ReadonlySet<string>,
  sheetItems: ReadonlyArray<SoloCharacterInventoryItem>,
): SoloCharacterInventoryItem[] {
  const seen = new Set<string>();
  const items = normalizeSheetInventory(isHiddenText, sheetItems, seen);
  if (!session) return items;
  return [
    ...items,
    ...extractPlayInventory(session, isHiddenText, view, visibleFactIds, seen),
  ];
}

function normalizeSheetConditions(
  isHiddenText: HiddenTextPredicate,
  sheetConditions: ReadonlyArray<SoloCharacterCondition>,
): SoloCharacterCondition[] {
  const out: SoloCharacterCondition[] = [];
  for (const cond of sheetConditions) {
    const label = safeJournalText(isHiddenText, cond.label);
    if (!label) continue;
    const detail = safeJournalText(isHiddenText, cond.detail) ?? undefined;
    out.push({ id: cond.id, label, ...(detail ? { detail } : {}) });
  }
  return out;
}

function extractAppliedEsserConditions(
  session: AdventureSession | null,
  isHiddenText: HiddenTextPredicate,
): SoloCharacterCondition[] {
  const activeStrikes: SoloCharacterCondition[] = [];
  for (const entry of session?.esserLedger ?? []) {
    if (entry.status !== "applied" || entry.target !== "player") continue;
    if (entry.action === "strike") {
      const detail = safeJournalText(isHiddenText, entry.note ?? entry.reason);
      activeStrikes.push({
        id: `esser:${entry.id}`,
        label: "Applied strike",
        ...(detail ? { detail } : {}),
      });
    } else {
      activeStrikes.pop();
    }
  }
  return activeStrikes;
}

function buildConditions(
  session: AdventureSession | null,
  isHiddenText: HiddenTextPredicate,
  sheetConditions: ReadonlyArray<SoloCharacterCondition>,
): SoloCharacterCondition[] {
  return [
    ...normalizeSheetConditions(isHiddenText, sheetConditions),
    ...extractAppliedEsserConditions(session, isHiddenText),
  ];
}

function normalizeNumericFields(
  isHiddenText: HiddenTextPredicate,
  fields: ReadonlyArray<SoloCharacterNumericField>,
): SoloCharacterNumericField[] {
  const out: SoloCharacterNumericField[] = [];
  for (const field of fields) {
    const label = safeJournalText(isHiddenText, field.label);
    if (!label) continue;
    const detail = safeJournalText(isHiddenText, field.detail) ?? undefined;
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
  isHiddenText: HiddenTextPredicate,
  sheetResources: ReadonlyArray<SoloCharacterNumericField>,
): SoloCharacterNumericField[] {
  const resources = normalizeNumericFields(isHiddenText, sheetResources);
  const seen = new Set(resources.map((r) => r.label.toLowerCase()));
  for (const counter of session?.resourceCounters ?? []) {
    const label = safeJournalText(isHiddenText, counter.label);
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

/** The player's own counters, minus any whose label would give a secret away. */
function buildCounters(
  session: AdventureSession | null,
  isHiddenText: HiddenTextPredicate,
): SoloPlayerJournalData["counters"] {
  return (session?.resourceCounters ?? []).flatMap(({ id, label, value }) =>
    safeJournalText(isHiddenText, label) ? [{ id, label, value }] : [],
  );
}

function buildDicePresets(
  session: AdventureSession | null,
  isHiddenText: HiddenTextPredicate,
): Array<{ id: string; label: string; expression: string }> {
  const presets: Array<{ id: string; label: string; expression: string }> = [];
  for (const preset of session?.dicePresets ?? []) {
    const label = safeJournalText(isHiddenText, preset.label);
    const expression = safeJournalText(isHiddenText, preset.expression);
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
  const isHiddenText: HiddenTextPredicate = session
    ? createHiddenTextMatcher(session)
    : () => false;
  const visibleFactIds = new Set(view.provisionalFacts.map((fact) => fact.id));

  const abilities = normalizeNumericFields(
    isHiddenText,
    structuredCharacter?.abilities ?? [],
  );
  const inventory = mergeInventory(
    session,
    isHiddenText,
    view,
    visibleFactIds,
    structuredCharacter?.inventory ?? [],
  );
  const conditions = buildConditions(
    session,
    isHiddenText,
    structuredCharacter?.conditions ?? [],
  );
  const resources = buildResources(
    session,
    isHiddenText,
    structuredCharacter?.resources ?? [],
  );
  const dicePresets = buildDicePresets(session, isHiddenText);
  const hasStructuredSheet =
    abilities.length > 0 || conditions.length > 0 || resources.length > 0;

  return {
    discoveries: view.discoveries,
    facts: view.provisionalFacts,
    places: view.knownPlaces,
    scenarioMap: view.scenarioMap,
    people: buildPeopleDetails(view),
    situation: view.situation,
    location: view.location,
    elapsedLabel: view.elapsedLabel,
    clock: view.clock,
    isUnexpandedHorizon: view.isUnexpandedHorizon,
    activeObjectives: view.objectives,
    activeLeads: view.leads.filter((lead) => lead.status === "open"),
    resolvedLeads: view.leads.filter((lead) => lead.status === "resolved"),
    recapTurns: view.transcript,
    counters: buildCounters(session, isHiddenText),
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
