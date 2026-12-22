import type { AdventureSession, StateFact } from "@codex/adventure-engine";
import type {
  SoloPlayerFact,
  SoloPlayerPerson,
  SoloPlayerPlace,
} from "./solo-player-types.js";
import {
  isExplicitlyPlayerVisible,
  mentionsToken,
  type TextGuard,
} from "./solo-player-text.js";

const MIN_PACKAGE_PHRASE_LEN = 4;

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

function collectNonTurnCorpusValues(
  session: AdventureSession,
  visibleFacts: readonly SoloPlayerFact[],
): unknown[] {
  return [
    ...collectVisibleStateTexts(session.visibleState),
    ...visibleFacts.flatMap((fact) => [fact.name, fact.summary]),
    ...(session.oocExchanges ?? [])
      .filter((exchange) => exchange.status === "answered")
      .map((exchange) => exchange.answer),
  ];
}

export function buildCommittedCorpus(
  turnCorpusLower: string,
  session: AdventureSession,
  visibleFacts: readonly SoloPlayerFact[],
  guard: TextGuard,
): string {
  const nonTurnLower = collectNonTurnCorpusValues(session, visibleFacts)
    .map((value) => guard.safeText(value))
    .filter((safe): safe is string => safe !== null)
    .join("\n")
    .toLowerCase();
  if (turnCorpusLower && nonTurnLower) {
    return `${turnCorpusLower}\n${nonTurnLower}`;
  }
  return turnCorpusLower || nonTurnLower;
}

export function projectProvisionalFacts(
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

export function projectKnownPeople(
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

export function collectAllowedPlaceIds(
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

export function projectKnownPlaces(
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

export function projectStateFacts(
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

export function collectBlockedTerms(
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
