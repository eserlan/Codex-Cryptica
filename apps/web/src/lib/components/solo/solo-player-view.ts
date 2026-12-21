import {
  adventureJsonGmOnlyText,
  authorisedPackageRevelationScope,
  authorisedRevealedSecretIds,
  buildAdventureRecap,
  collectRevealedSecretTexts,
  createHiddenTextMatcher,
  createSubstringMatcher,
  formatWorldElapsedMinutes,
  projectPlayerPackageProgress,
  selectAdventureContinuationCandidates,
  selectPendingAdventureCompletion,
  type AdventureJsonV1,
  type AdventureSession,
  type CommittedAdventureTurn,
  type PlayerCharacter,
  type ProvisionalFact,
  type StateFact,
} from "@codex/adventure-engine";
import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import type { NpcPortraitSelection } from "#lib/services/adventure/artwork/npc-portrait-selection.js";

export interface SoloPlayerDiscovery {
  id: string;
  kind: "clue" | "scene";
  text: string;
  title?: string;
}

export interface SoloPlayerFact {
  id: string;
  kind: ProvisionalFact["kind"];
  name: string;
  summary: string;
  introducedOnTurnId?: string;
  provenance?: "play" | "ooc";
}

export interface SoloPlayerPerson {
  id: string;
  name: string;
  aliases: string[];
  linkedFactIds: string[];
  sourceRecordId?: string;
  presentHere: boolean;
}

export interface SoloPlayerPlace {
  id: string;
  name: string;
  relation?: string;
  aliases: string[];
  isCurrent: boolean;
  sourceRecordId?: string;
}

export interface SoloPlayerLead {
  id: string;
  source: "scenario" | "emergent";
  title: string;
  goal?: string;
  status: string;
  focused: boolean;
  note?: string;
}

export interface SoloPlayerTurn {
  sequence: number;
  playerAction: string;
  narration: string;
  committedAt: string;
  timeAdvance?: { minutes: number; cause: string };
  suggestedActions: string[];
}

export interface SoloPlayerOocExchange {
  id: string;
  question: string;
  answer?: string;
  status: "pending" | "answered" | "failed";
  afterTurnCount: number;
  conflictNotice?: string;
  errorMessage?: string;
}

export type SoloPlayerArtworkSelection =
  | NonNullable<TurnArtworkReveal["location"]>["selection"]
  | NpcPortraitSelection;

export interface SoloPlayerArtworkItem {
  id: string;
  kind: "location" | "npc" | "monster";
  name: string;
  alt: string;
  title: string;
  selection: SoloPlayerArtworkSelection;
}

export interface SoloPlayerTurnArtwork {
  location?: SoloPlayerArtworkItem;
  npcs: SoloPlayerArtworkItem[];
  monsters: SoloPlayerArtworkItem[];
}

export interface SoloPlayerContinuationOption {
  id: string;
  anchorType: string;
  playerSafeTitle: string;
  playerSafePremise: string;
  uncertainty: string;
}

export interface SoloPlayerCompletion {
  eventId: string;
  result: "achieved" | "failed";
  heading: string;
  epilogue: string;
  worldImpacts: string[];
  unresolvedConsequences: string[];
  continuations: SoloPlayerContinuationOption[];
}

export interface SoloPlayerCharacterView {
  kind: PlayerCharacter["kind"];
  name: string;
  description?: string;
  sourceRecordId?: string;
}

export interface SoloPlayerView {
  headerTitle: string;
  pageTitle: string;
  accessibleName: string;
  status: AdventureSession["status"];
  location: string | null;
  situation: string | null;
  elapsedMinutes: number | null;
  elapsedLabel: string | null;
  playerCharacter: SoloPlayerCharacterView;
  transcript: SoloPlayerTurn[];
  oocExchanges: SoloPlayerOocExchange[];
  knownPeople: SoloPlayerPerson[];
  knownPlaces: SoloPlayerPlace[];
  knownFacts: Array<{ id: string; text: string }>;
  factsHere: Array<{ id: string; text: string }>;
  activeCharactersHere: Array<{ id: string; text: string }>;
  objectives: Array<{ id: string; text: string }>;
  provisionalFacts: SoloPlayerFact[];
  discoveries: SoloPlayerDiscovery[];
  leads: SoloPlayerLead[];
  artworkByTurn: Record<number, SoloPlayerTurnArtwork>;
  completion: SoloPlayerCompletion | null;
}

export interface DeriveSoloPlayerViewInput {
  session: AdventureSession;
  sourcePackage?: AdventureJsonV1 | null;
  artworkReveals?: ReadonlyMap<number, TurnArtworkReveal> | null;
}

interface TextGuard {
  isSafe: (value: string) => boolean;
  safeText: (value: unknown) => string | null;
}

const DEFAULT_HEADER_TITLE = "Solo adventure";
const SAFE_OOC_FAILED_MESSAGE = "Couldn't answer that question right now.";
const SAFE_OOC_REDACTED_ANSWER = "I can't share hidden details about that.";
const SAFE_TURN_REDACTED_NARRATION = "Some details from this scene are hidden.";
const MIN_PACKAGE_PHRASE_LEN = 4;

/** Fail-closed visibility check: missing or unknown values default to hidden. */
function isExplicitlyPlayerVisible(value: unknown): value is "player-visible" {
  return value === "player-visible";
}

function normalizePhrase(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, " ").trim();
}

function normalizeSourcePackage(pkg: AdventureJsonV1): AdventureJsonV1 {
  return {
    ...pkg,
    locations: pkg.locations ?? [],
    actors: pkg.actors ?? [],
    factions: pkg.factions ?? [],
    scenes: pkg.scenes ?? [],
    encounters: pkg.encounters ?? [],
    clues: pkg.clues ?? [],
    rumours: pkg.rumours ?? [],
    items: pkg.items ?? [],
    secrets: pkg.secrets ?? [],
    endings: pkg.endings ?? [],
  };
}

function collectPackageSecretTexts(
  pkg: AdventureJsonV1,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const secret of pkg.secrets ?? []) {
    if (typeof secret.id === "string" && typeof secret.text === "string") {
      out[secret.id] = secret.text;
    }
  }
  return out;
}

function collectPackageGmNotes(pkg: AdventureJsonV1, out: Set<string>): void {
  const records = [
    ...pkg.locations,
    ...pkg.actors,
    ...pkg.factions,
    ...pkg.scenes,
    ...pkg.encounters,
    ...pkg.clues,
    ...pkg.rumours,
    ...pkg.items,
    ...pkg.secrets,
  ];
  for (const record of records) {
    const raw = (record as { gmNotes?: unknown }).gmNotes;
    if (typeof raw !== "string") continue;
    const norm = normalizePhrase(raw);
    if (norm) out.add(norm);
  }
}

function collectPackageGmOnlyPhrases(
  pkg: AdventureJsonV1 | null | undefined,
  session: AdventureSession,
): { phrases: string[]; packageSecretTexts: Record<string, string> } {
  if (!pkg) return { phrases: [], packageSecretTexts: {} };
  const normalizedPkg = normalizeSourcePackage(pkg);
  const packageSecretTexts = collectPackageSecretTexts(normalizedPkg);
  const scope = authorisedPackageRevelationScope(session.packageProgress);
  const revealedIds = authorisedRevealedSecretIds(
    session,
    undefined,
    packageSecretTexts,
  );
  const revealedTexts = collectRevealedSecretTexts(
    revealedIds,
    session,
    packageSecretTexts,
  );
  const phrases = new Set<string>();
  for (const raw of adventureJsonGmOnlyText(normalizedPkg, scope)) {
    const norm = normalizePhrase(raw);
    if (norm) phrases.add(norm);
  }
  collectPackageGmNotes(normalizedPkg, phrases);
  for (const revealed of revealedTexts) {
    phrases.delete(revealed);
  }
  return { phrases: [...phrases], packageSecretTexts };
}

function requiresSourcePackage(session: AdventureSession): boolean {
  return Boolean(session.sourcePackage || session.packageProgress);
}

function buildTextGuard(
  session: AdventureSession,
  sourcePackage: AdventureJsonV1 | null | undefined,
): TextGuard {
  if (requiresSourcePackage(session) && !sourcePackage) {
    return {
      isSafe: () => false,
      safeText: () => null,
    };
  }
  const { phrases, packageSecretTexts } = collectPackageGmOnlyPhrases(
    sourcePackage,
    session,
  );
  const matchesHidden = createHiddenTextMatcher(session, {
    extraHiddenTexts: phrases,
    packageSecretTexts,
  });
  const safeCache = new Map<string, boolean>();
  const isSafe = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) return false;
    const cached = safeCache.get(trimmed);
    if (cached !== undefined) return cached;
    const safe = !matchesHidden(trimmed);
    safeCache.set(trimmed, safe);
    return safe;
  };
  return {
    isSafe,
    safeText(value: unknown): string | null {
      if (typeof value !== "string") return null;
      const trimmed = value.trim();
      return trimmed && isSafe(trimmed) ? trimmed : null;
    },
  };
}

function createTokenMatcher(corpusLower: string): (term: string) => boolean {
  const cache = new Map<string, boolean>();
  return (term: string) => {
    const norm = term.trim().toLowerCase();
    if (!norm) return false;
    const cached = cache.get(norm);
    if (cached !== undefined) return cached;
    const matched = mentionsToken(corpusLower, norm);
    cache.set(norm, matched);
    return matched;
  };
}

function mentionsToken(corpusLower: string, term: string): boolean {
  const norm = term.trim().toLowerCase();
  if (!norm) return false;
  const escaped = norm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    "iu",
  ).test(corpusLower);
}

function collectVisibleStateTexts(
  state: AdventureSession["visibleState"],
): Array<string | undefined> {
  return [
    state.location?.text,
    state.situation?.text,
    ...state.objectives.map((fact) => fact.text),
    ...state.activeCharacters.map((fact) => fact.text),
    ...state.knownFacts.map((fact) => fact.text),
    ...state.relationships.flatMap((rel) => [rel.text, rel.disposition]),
  ];
}

function collectRawCorpusValues(
  session: AdventureSession,
  visibleFacts: readonly SoloPlayerFact[],
): unknown[] {
  return [
    ...session.turns.flatMap((turn) => [turn.playerAction, turn.narration]),
    ...collectVisibleStateTexts(session.visibleState),
    ...visibleFacts.flatMap((fact) => [fact.name, fact.summary]),
    ...(session.oocExchanges ?? [])
      .filter((exchange) => exchange.status === "answered")
      .map((exchange) => exchange.answer),
  ];
}

function buildCommittedCorpus(
  session: AdventureSession,
  visibleFacts: readonly SoloPlayerFact[],
  guard: TextGuard,
): string {
  return collectRawCorpusValues(session, visibleFacts)
    .map((value) => guard.safeText(value))
    .filter((safe): safe is string => safe !== null)
    .join("\n")
    .toLowerCase();
}

function projectProvisionalFacts(
  session: AdventureSession,
  guard: TextGuard,
): SoloPlayerFact[] {
  const results: SoloPlayerFact[] = [];
  for (const fact of session.provisionalFacts ?? []) {
    if (fact.supersededById) continue;
    if (
      !isExplicitlyPlayerVisible((fact as { visibility?: unknown }).visibility)
    ) {
      continue;
    }
    const name = guard.safeText(fact.name);
    const summary = guard.safeText(fact.summary);
    if (!name || !summary) continue;
    results.push({
      id: fact.id,
      kind: fact.kind,
      name,
      summary,
      ...(fact.introducedOnTurnId
        ? { introducedOnTurnId: fact.introducedOnTurnId }
        : {}),
      ...(fact.provenance ? { provenance: fact.provenance } : {}),
    });
  }
  return results;
}

function projectKnownPeople(
  session: AdventureSession,
  visibleFactIds: ReadonlySet<string>,
  activeCharsHere: readonly StateFact[],
  mentionsInCorpus: (term: string) => boolean,
  guard: TextGuard,
): SoloPlayerPerson[] {
  const activeIds = new Set(
    activeCharsHere.flatMap((fact) => (fact.personId ? [fact.personId] : [])),
  );
  const activeText = activeCharsHere
    .map((fact) => fact.text.toLowerCase())
    .join("\n");
  const result: SoloPlayerPerson[] = [];

  for (const person of session.people ?? []) {
    const name = guard.safeText(person.name);
    if (!name) continue;
    const linkedFactIds = person.linkedFactIds.filter((id) =>
      visibleFactIds.has(id),
    );
    const hasVisibleFact = linkedFactIds.length > 0;
    const mentionedInPlay = activeIds.has(person.id) || mentionsInCorpus(name);
    if (!hasVisibleFact && !mentionedInPlay) continue;
    const aliases = person.aliases
      .map((alias) => guard.safeText(alias))
      .filter(
        (alias): alias is string => alias !== null && mentionsInCorpus(alias),
      );
    result.push({
      id: person.id,
      name,
      aliases,
      linkedFactIds,
      ...(person.sourceRecordId
        ? { sourceRecordId: person.sourceRecordId }
        : {}),
      presentHere: activeIds.has(person.id) || mentionsToken(activeText, name),
    });
  }
  return result;
}

function collectAllowedPlaceIds(
  session: AdventureSession,
  mentionsInCorpus: (term: string) => boolean,
): Set<string> {
  const allowed = new Set<string>();
  if (session.currentPlaceId) allowed.add(session.currentPlaceId);
  const stateFacts = [
    ...(session.visibleState.location ? [session.visibleState.location] : []),
    ...session.visibleState.activeCharacters,
    ...session.visibleState.knownFacts,
  ];
  for (const fact of stateFacts) {
    if (fact.placeId) allowed.add(fact.placeId);
  }
  for (const place of session.places ?? []) {
    if (mentionsInCorpus(place.name)) allowed.add(place.id);
  }
  return allowed;
}

function projectKnownPlaces(
  session: AdventureSession,
  allowedIds: ReadonlySet<string>,
  mentionsInCorpus: (term: string) => boolean,
  guard: TextGuard,
): SoloPlayerPlace[] {
  const places: SoloPlayerPlace[] = [];
  for (const place of session.places ?? []) {
    if (!allowedIds.has(place.id)) continue;
    const name = guard.safeText(place.name);
    if (!name) continue;
    const relation = guard.safeText(place.relation) ?? undefined;
    const aliases = (place.aliases ?? [])
      .map((alias) => guard.safeText(alias))
      .filter(
        (alias): alias is string => alias !== null && mentionsInCorpus(alias),
      );
    places.push({
      id: place.id,
      name,
      ...(relation ? { relation } : {}),
      aliases,
      isCurrent: session.currentPlaceId === place.id,
      ...(place.sourceRecordId ? { sourceRecordId: place.sourceRecordId } : {}),
    });
  }
  return places;
}

function projectStateFacts(
  facts: readonly StateFact[],
  guard: TextGuard,
): Array<{ id: string; text: string }> {
  const out: Array<{ id: string; text: string }> = [];
  for (const fact of facts) {
    const text = guard.safeText(fact.text);
    if (text) out.push({ id: fact.id, text });
  }
  return out;
}

function projectTranscript(
  turns: readonly CommittedAdventureTurn[],
  guard: TextGuard,
): SoloPlayerTurn[] {
  return turns.map((turn) => {
    const safeCause = guard.safeText(turn.timeAdvance?.cause);
    const timeAdvance =
      turn.timeAdvance && safeCause
        ? { minutes: turn.timeAdvance.minutes, cause: safeCause }
        : undefined;
    const suggestedActions = (turn.suggestedActions ?? [])
      .map((action) => guard.safeText(action))
      .filter((action): action is string => action !== null);
    const hasNarration =
      typeof turn.narration === "string" && Boolean(turn.narration.trim());
    const narration = hasNarration
      ? (guard.safeText(turn.narration) ?? SAFE_TURN_REDACTED_NARRATION)
      : "";
    return {
      sequence: turn.sequence,
      playerAction: turn.playerAction,
      narration,
      committedAt: turn.committedAt,
      ...(timeAdvance ? { timeAdvance } : {}),
      suggestedActions,
    };
  });
}

function projectSingleOocExchange(
  exchange: NonNullable<AdventureSession["oocExchanges"]>[number],
  guard: TextGuard,
): SoloPlayerOocExchange {
  const safeConflict = guard.safeText(exchange.conflictNotice) ?? undefined;
  if (exchange.status === "failed") {
    return {
      id: exchange.id,
      question: exchange.question,
      status: "failed",
      afterTurnCount: exchange.afterTurnCount,
      ...(safeConflict ? { conflictNotice: safeConflict } : {}),
      errorMessage: SAFE_OOC_FAILED_MESSAGE,
    };
  }
  if (exchange.status === "pending") {
    return {
      id: exchange.id,
      question: exchange.question,
      status: "pending",
      afterTurnCount: exchange.afterTurnCount,
    };
  }
  const hasAnswer =
    typeof exchange.answer === "string" && Boolean(exchange.answer.trim());
  const answer = hasAnswer
    ? (guard.safeText(exchange.answer) ?? SAFE_OOC_REDACTED_ANSWER)
    : undefined;
  return {
    id: exchange.id,
    question: exchange.question,
    ...(answer ? { answer } : {}),
    status: "answered",
    afterTurnCount: exchange.afterTurnCount,
    ...(safeConflict ? { conflictNotice: safeConflict } : {}),
  };
}

function projectOocExchanges(
  session: AdventureSession,
  guard: TextGuard,
): SoloPlayerOocExchange[] {
  return (session.oocExchanges ?? []).map((exchange) =>
    projectSingleOocExchange(exchange, guard),
  );
}

function projectDiscoveries(
  sourcePackage: AdventureJsonV1 | null | undefined,
  session: AdventureSession,
  guard: TextGuard,
): SoloPlayerDiscovery[] {
  if (!sourcePackage) return [];
  const progress = projectPlayerPackageProgress(
    sourcePackage,
    session.packageProgress,
  );
  const out: SoloPlayerDiscovery[] = [];
  const scenes = [
    ...(progress.currentScene ? [progress.currentScene] : []),
    ...progress.visitedScenes,
  ];
  for (const scene of scenes) {
    const title = guard.safeText(scene.title) ?? undefined;
    const text = guard.safeText(scene.summary) ?? title;
    if (text) out.push({ id: scene.id, kind: "scene", text, title });
  }
  for (const clue of progress.foundClues) {
    const text = guard.safeText(clue.text);
    if (text) out.push({ id: clue.id, kind: "clue", text });
  }
  return out;
}

function projectSingleLead(
  raw: {
    id: string;
    source: "scenario" | "emergent";
    title: string;
    goal?: string;
    status: string;
    focused: boolean;
    note?: string;
  },
  guard: TextGuard,
): SoloPlayerLead | null {
  const title = guard.safeText(raw.title);
  if (!title) return null;
  const goal = guard.safeText(raw.goal) ?? undefined;
  const note = guard.safeText(raw.note) ?? undefined;
  return {
    id: raw.id,
    source: raw.source,
    title,
    ...(goal ? { goal } : {}),
    status: raw.status,
    focused: raw.focused,
    ...(note ? { note } : {}),
  };
}

function projectLeads(
  recap: ReturnType<typeof buildAdventureRecap>,
  guard: TextGuard,
): SoloPlayerLead[] {
  const rawLeads = [
    ...(recap.knownLeads ?? []).map((lead) => ({
      id: lead.id,
      source: "scenario" as const,
      title: lead.lead,
      goal: lead.goal,
      status: lead.status,
      focused: lead.focused,
      note: lead.lastUpdate,
    })),
    ...(recap.emergentLeads ?? []).map((lead) => ({
      id: lead.id,
      source: "emergent" as const,
      title: lead.title,
      goal: lead.goal,
      status: lead.status,
      focused: lead.focused,
      note: lead.openQuestion,
    })),
  ];
  return rawLeads
    .map((lead) => projectSingleLead(lead, guard))
    .filter((lead): lead is SoloPlayerLead => lead !== null);
}

function addBlockedTerm(raw: unknown, out: Set<string>): void {
  if (typeof raw !== "string") return;
  const norm = raw.trim().toLowerCase();
  if (norm.length >= MIN_PACKAGE_PHRASE_LEN) out.add(norm);
}

function collectBlockedPlaceTerms(
  places: AdventureSession["places"],
  allowedPlaceIds: ReadonlySet<string>,
  mentionsInCorpus: (term: string) => boolean,
  out: Set<string>,
): void {
  for (const place of places ?? []) {
    const allowed = allowedPlaceIds.has(place.id);
    if (!allowed) addBlockedTerm(place.name, out);
    for (const alias of place.aliases ?? []) {
      if (!allowed || !mentionsInCorpus(alias)) {
        addBlockedTerm(alias, out);
      }
    }
  }
}

function collectBlockedPersonAliases(
  people: AdventureSession["people"],
  mentionsInCorpus: (term: string) => boolean,
  out: Set<string>,
): void {
  for (const person of people ?? []) {
    for (const alias of person.aliases ?? []) {
      if (!mentionsInCorpus(alias)) addBlockedTerm(alias, out);
    }
  }
}

function collectBlockedFactNames(
  facts: AdventureSession["provisionalFacts"],
  out: Set<string>,
): void {
  for (const fact of facts ?? []) {
    if (
      !isExplicitlyPlayerVisible((fact as { visibility?: unknown }).visibility)
    ) {
      addBlockedTerm(fact.name, out);
    }
  }
}

function collectBlockedTerms(
  session: AdventureSession,
  allowedPlaceIds: ReadonlySet<string>,
  mentionsInCorpus: (term: string) => boolean,
): string[] {
  const blocked = new Set<string>();
  collectBlockedPlaceTerms(
    session.places,
    allowedPlaceIds,
    mentionsInCorpus,
    blocked,
  );
  collectBlockedPersonAliases(session.people, mentionsInCorpus, blocked);
  collectBlockedFactNames(session.provisionalFacts, blocked);
  return [...blocked];
}

function isArtworkTextSafe(
  value: unknown,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): string | null {
  const safe = guard.safeText(value);
  if (!safe) return null;
  return matchesBlockedTerm(safe) ? null : safe;
}

function sanitizeArtworkSelection(
  selection: SoloPlayerArtworkSelection,
  safeName: string,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerArtworkSelection {
  const raw = selection as Record<string, unknown>;
  const safeAlt =
    isArtworkTextSafe(raw.alt, matchesBlockedTerm, guard) ?? safeName;
  const cleaned: Record<string, unknown> = { ...raw, alt: safeAlt };
  // Never pass unvetted freeform entity descriptions into solo artwork metadata.
  delete cleaned.description;
  if ("name" in raw) {
    cleaned.name =
      isArtworkTextSafe(raw.name, matchesBlockedTerm, guard) ?? safeName;
  }
  return cleaned as SoloPlayerArtworkSelection;
}

function isAllowedName(
  candidate: string,
  allowedNamesLower: ReadonlySet<string>,
  turnCorpusLower: string,
): boolean {
  const norm = candidate.trim().toLowerCase();
  return (
    Boolean(norm) &&
    (allowedNamesLower.has(norm) || mentionsToken(turnCorpusLower, norm))
  );
}

function projectCharacterArtworkList(
  entries: NonNullable<TurnArtworkReveal["npcs"]>,
  kind: "npc" | "monster",
  allowedCharacterNames: ReadonlySet<string>,
  turnCorpusLower: string,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerArtworkItem[] {
  const out: SoloPlayerArtworkItem[] = [];
  for (const entry of entries) {
    const name = guard.safeText(entry.name);
    if (!name) continue;
    if (!isAllowedName(name, allowedCharacterNames, turnCorpusLower)) continue;
    const selection = sanitizeArtworkSelection(
      entry.selection,
      name,
      matchesBlockedTerm,
      guard,
    );
    const alt =
      isArtworkTextSafe(
        (selection as { alt?: unknown }).alt,
        matchesBlockedTerm,
        guard,
      ) ?? name;
    out.push({ id: entry.id, kind, name, alt, title: name, selection });
  }
  return out;
}

function buildAllowedArtworkNames(
  session: AdventureSession,
  knownPeople: readonly SoloPlayerPerson[],
  knownPlaces: readonly SoloPlayerPlace[],
): { places: Set<string>; people: Set<string> } {
  const places = new Set(
    knownPlaces.flatMap((place) => [
      place.name.toLowerCase(),
      ...place.aliases.map((alias) => alias.toLowerCase()),
    ]),
  );
  const people = new Set(
    knownPeople.flatMap((person) => [
      person.name.toLowerCase(),
      ...person.aliases.map((alias) => alias.toLowerCase()),
    ]),
  );
  for (const fact of session.visibleState.activeCharacters) {
    const label = fact.text
      .split(/[,(—–]|\s+-\s+/)[0]
      ?.trim()
      .toLowerCase();
    if (label) people.add(label);
  }
  return { places, people };
}

function projectLocationArtwork(
  sequence: number,
  reveal: TurnArtworkReveal["location"],
  allowedPlaces: ReadonlySet<string>,
  turnCorpusLower: string,
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerArtworkItem | undefined {
  if (!reveal) return undefined;
  const placeName = guard.safeText(reveal.name);
  if (!placeName || !isAllowedName(placeName, allowedPlaces, turnCorpusLower)) {
    return undefined;
  }
  const selection = sanitizeArtworkSelection(
    reveal.selection,
    placeName,
    matchesBlockedTerm,
    guard,
  );
  const alt =
    isArtworkTextSafe(
      (selection as { alt?: unknown }).alt,
      matchesBlockedTerm,
      guard,
    ) ?? placeName;
  return {
    id: `location:${sequence}`,
    kind: "location",
    name: placeName,
    alt,
    title: placeName,
    selection,
  };
}

function projectTurnArtwork(
  sequence: number,
  reveal: TurnArtworkReveal,
  turn: CommittedAdventureTurn,
  allowed: { places: ReadonlySet<string>; people: ReadonlySet<string> },
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): SoloPlayerTurnArtwork | null {
  const turnCorpusLower =
    `${turn.playerAction}\n${turn.narration}`.toLowerCase();
  const location = projectLocationArtwork(
    sequence,
    reveal.location,
    allowed.places,
    turnCorpusLower,
    matchesBlockedTerm,
    guard,
  );
  const npcs = projectCharacterArtworkList(
    reveal.npcs,
    "npc",
    allowed.people,
    turnCorpusLower,
    matchesBlockedTerm,
    guard,
  );
  const monsters = projectCharacterArtworkList(
    reveal.monsters ?? [],
    "monster",
    allowed.people,
    turnCorpusLower,
    matchesBlockedTerm,
    guard,
  );
  if (!location && npcs.length === 0 && monsters.length === 0) return null;
  return { ...(location ? { location } : {}), npcs, monsters };
}

function projectArtworkByTurn(
  session: AdventureSession,
  artworkReveals: ReadonlyMap<number, TurnArtworkReveal> | null | undefined,
  knownPeople: readonly SoloPlayerPerson[],
  knownPlaces: readonly SoloPlayerPlace[],
  matchesBlockedTerm: (text: string) => boolean,
  guard: TextGuard,
): Record<number, SoloPlayerTurnArtwork> {
  const output: Record<number, SoloPlayerTurnArtwork> = {};
  if (!artworkReveals || artworkReveals.size === 0) return output;
  const turnBySeq = new Map(session.turns.map((turn) => [turn.sequence, turn]));
  const allowed = buildAllowedArtworkNames(session, knownPeople, knownPlaces);
  for (const [sequence, reveal] of artworkReveals.entries()) {
    const turn = turnBySeq.get(sequence);
    if (!turn) continue;
    const projected = projectTurnArtwork(
      sequence,
      reveal,
      turn,
      allowed,
      matchesBlockedTerm,
      guard,
    );
    if (projected) output[sequence] = projected;
  }
  return output;
}

function projectCompletion(
  session: AdventureSession,
  guard: TextGuard,
): SoloPlayerCompletion | null {
  const hasOocFinishIntent = Boolean(
    session.oocExchanges?.some(
      (exchange) =>
        exchange.status === "answered" &&
        exchange.lifecycleIntent === "finish-arc",
    ),
  );
  const pending = selectPendingAdventureCompletion(session, {
    includeUnacknowledged: hasOocFinishIntent,
  });
  if (!pending) return null;
  const heading = guard.safeText(pending.heading);
  const epilogue = guard.safeText(pending.epilogue);
  if (!heading || !epilogue) return null;
  const worldImpacts = pending.worldImpacts
    .map((item) => guard.safeText(item))
    .filter((item): item is string => item !== null);
  const unresolvedConsequences = pending.unresolvedConsequences
    .map((item) => guard.safeText(item))
    .filter((item): item is string => item !== null);
  const continuations = selectAdventureContinuationCandidates(session, {
    sourceOutcomeId: pending.eventId,
  })
    .candidates.map((candidate) => {
      const playerSafeTitle = guard.safeText(candidate.playerSafeTitle);
      const playerSafePremise = guard.safeText(candidate.playerSafePremise);
      const uncertainty = guard.safeText(candidate.uncertainty);
      if (!playerSafeTitle || !playerSafePremise || !uncertainty) return null;
      return {
        id: candidate.id,
        anchorType: candidate.anchorType,
        playerSafeTitle,
        playerSafePremise,
        uncertainty,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  return {
    eventId: pending.eventId,
    result: pending.result,
    heading,
    epilogue,
    worldImpacts,
    unresolvedConsequences,
    continuations,
  };
}

function projectPlayerCharacter(
  character: PlayerCharacter,
  guard: TextGuard,
): SoloPlayerCharacterView {
  const name = guard.safeText(character.name) ?? "Adventurer";
  if (character.kind === "canonical") {
    return {
      kind: "canonical",
      name,
      sourceRecordId: character.recordId,
    };
  }
  const description = guard.safeText(character.description) ?? undefined;
  return {
    kind: "provisional",
    name,
    ...(description ? { description } : {}),
  };
}

/**
 * Single fail-closed player-visibility projection shared across solo surfaces.
 * Never reads `hiddenState`, `worldTime.events`, `causalCommitments`,
 * `turn.hiddenPatch`, `turn.generation`, `turn.dropped`, `contextDiagnostics`,
 * `retrievalFailure`, or raw `ooc.errorMessage`.
 */
export function deriveSoloPlayerView(
  input: DeriveSoloPlayerViewInput,
): SoloPlayerView {
  const { session, sourcePackage = null, artworkReveals = null } = input;
  const guard = buildTextGuard(session, sourcePackage);
  const recap = buildAdventureRecap(session);

  const provisionalFacts = projectProvisionalFacts(session, guard);
  const visibleFactIds = new Set(provisionalFacts.map((fact) => fact.id));
  const corpusLower = buildCommittedCorpus(session, provisionalFacts, guard);
  const mentionsInCorpus = createTokenMatcher(corpusLower);
  const knownPeople = projectKnownPeople(
    session,
    visibleFactIds,
    recap.activeCharacters,
    mentionsInCorpus,
    guard,
  );
  const allowedPlaceIds = collectAllowedPlaceIds(session, mentionsInCorpus);
  const knownPlaces = projectKnownPlaces(
    session,
    allowedPlaceIds,
    mentionsInCorpus,
    guard,
  );
  const blockedTerms = collectBlockedTerms(
    session,
    allowedPlaceIds,
    mentionsInCorpus,
  );
  const matchesBlockedTerm = createSubstringMatcher(blockedTerms);

  const headerTitle = guard.safeText(session.title) ?? DEFAULT_HEADER_TITLE;
  const location = guard.safeText(
    recap.location?.text ?? session.visibleState.location?.text,
  );
  const situation = guard.safeText(recap.situation?.text);
  const elapsedMinutes =
    typeof session.worldTime?.elapsedMinutes === "number"
      ? session.worldTime.elapsedMinutes
      : null;

  return {
    headerTitle,
    pageTitle: `${headerTitle} | Codex Cryptica`,
    accessibleName: location ? `${headerTitle} — ${location}` : headerTitle,
    status: session.status,
    location,
    situation,
    elapsedMinutes,
    elapsedLabel:
      elapsedMinutes !== null
        ? formatWorldElapsedMinutes(elapsedMinutes)
        : null,
    playerCharacter: projectPlayerCharacter(session.playerCharacter, guard),
    transcript: projectTranscript(session.turns, guard),
    oocExchanges: projectOocExchanges(session, guard),
    knownPeople,
    knownPlaces,
    knownFacts: projectStateFacts(session.visibleState.knownFacts, guard),
    factsHere: projectStateFacts(recap.knownFacts, guard),
    activeCharactersHere: projectStateFacts(recap.activeCharacters, guard),
    objectives: projectStateFacts(recap.objectives, guard),
    provisionalFacts,
    discoveries: projectDiscoveries(sourcePackage, session, guard),
    leads: projectLeads(recap, guard),
    artworkByTurn: projectArtworkByTurn(
      session,
      artworkReveals,
      knownPeople,
      knownPlaces,
      matchesBlockedTerm,
      guard,
    ),
    completion: projectCompletion(session, guard),
  };
}
