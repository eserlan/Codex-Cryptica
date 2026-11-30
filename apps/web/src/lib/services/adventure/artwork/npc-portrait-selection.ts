import {
  isHere,
  type AdventurePerson,
  type Place,
  type StateFact,
} from "@codex/adventure-engine";
import {
  resolveSubjectArtwork,
  type ArtworkDecision,
  type ArtworkSubjectResolution,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  describeVisiblePerson,
  type VisiblePersonEntity,
} from "./artwork-resolver";

export interface ArtworkNpcEntity extends VisiblePersonEntity {
  id: string;
  image?: string;
}

export interface ArtworkNpcSession {
  vaultId: string;
  currentPlaceId?: string;
  places?: readonly Place[];
  people?: readonly AdventurePerson[];
  visibleState?: {
    activeCharacters?: readonly StateFact[];
    knownFacts?: readonly StateFact[];
  };
}

export type NpcPortraitSelection =
  | {
      kind: "vault";
      name: string;
      image: string;
      alt: string;
      description?: string;
      subjectKey: string;
    }
  | {
      kind: "catalogue";
      name: string;
      asset: ArtworkAsset;
      alt: string;
      aiLabel: string;
      credits: string;
      description?: string;
      subjectKey: string;
    };

/** In-world description from a visible fact, minus a leading "Name," prefix. */
function describePersonFact(
  factText: string,
  name: string,
): string | undefined {
  const text = factText.trim();
  const lowerName = name.trim().toLowerCase();
  let result = text;
  if (lowerName && text.toLowerCase().startsWith(lowerName)) {
    const rest = text.slice(lowerName.length);
    const match = /^\s*[,:;—–-]/.exec(rest);
    if (match) result = rest.slice(match[0].length).trim();
  }
  if (!result || result.toLowerCase() === lowerName) return undefined;
  return result;
}

function factMentionsPerson(
  factText: string,
  person: Pick<AdventurePerson, "name" | "aliases">,
): boolean {
  const lower = factText.toLowerCase();
  const candidates = [person.name, ...person.aliases];
  return candidates.some((candidate) => {
    const trimmed = candidate.trim().toLowerCase();
    return trimmed.length > 0 && lower.includes(trimmed);
  });
}

function factMatchesPerson(fact: StateFact, person: AdventurePerson): boolean {
  if (fact.sourceRecordId && person.sourceRecordId)
    return fact.sourceRecordId === person.sourceRecordId;
  if (fact.personId) return fact.personId === person.id;
  if (fact.sourceRecordId) return false;
  if (person.linkedFactIds.includes(fact.id)) return true;
  return factMentionsPerson(fact.text, person);
}

function findMatchingPerson(
  fact: StateFact,
  people: readonly AdventurePerson[],
): AdventurePerson | undefined {
  if (fact.personId)
    return people.find((person) => person.id === fact.personId);
  if (fact.sourceRecordId) {
    return (
      people.find((person) => person.sourceRecordId === fact.sourceRecordId) ??
      people.find(
        (person) =>
          !person.sourceRecordId && person.linkedFactIds.includes(fact.id),
      )
    );
  }
  return (
    people.find((person) => person.linkedFactIds.includes(fact.id)) ??
    people.find((person) => factMentionsPerson(fact.text, person))
  );
}

function resolvePersonEntity(
  person: AdventurePerson,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
): { ok: true; entity?: ArtworkNpcEntity } | { ok: false } {
  if (!person.sourceRecordId) return { ok: true, entity: undefined };
  const entity = entities[person.sourceRecordId];
  if (entity && entity.id !== person.sourceRecordId) return { ok: false };
  return { ok: true, entity };
}

function collectPersonFacts(
  person: AdventurePerson,
  hereCharacters: readonly StateFact[],
  hereFacts: readonly StateFact[],
): string[] {
  const texts: string[] = [];
  for (const fact of hereCharacters) {
    texts.push(fact.text, ...(fact.cues ?? []));
  }
  for (const fact of hereFacts) {
    if (factMatchesPerson(fact, person)) {
      texts.push(fact.text, ...(fact.cues ?? []));
    }
  }
  return texts;
}

function selectPersonPortrait(
  person: AdventurePerson,
  entity: ArtworkNpcEntity | undefined,
  asset: ArtworkAsset | null,
  subjectKey: string,
  description: string | undefined,
): NpcPortraitSelection | null {
  if (entity?.image) {
    return {
      kind: "vault",
      name: person.name,
      image: entity.image,
      alt: `Portrait of ${person.name}`,
      description,
      subjectKey,
    };
  }
  if (!asset) return null;
  return {
    kind: "catalogue",
    name: person.name,
    asset,
    alt: asset.alt || `Portrait of ${person.name}`,
    aiLabel: "AI illustration",
    credits: asset.provenance.attribution,
    description,
    subjectKey,
  };
}

export function filterHereCharacters(
  session: Pick<
    ArtworkNpcSession,
    "currentPlaceId" | "places" | "visibleState"
  >,
): {
  placeScope: { currentPlaceId?: string; places?: Place[] };
  hereCharacters: readonly StateFact[];
} {
  const placeScope = {
    currentPlaceId: session.currentPlaceId,
    places: session.places ? [...session.places] : undefined,
  };
  const hereCharacters = (session.visibleState?.activeCharacters ?? []).filter(
    (fact) => isHere(fact, placeScope),
  );
  return { placeScope, hereCharacters };
}

function provisionalPerson(fact: StateFact): AdventurePerson {
  return {
    id: fact.personId ?? fact.id,
    name: fact.text.split(/[.,:—–-]/, 1)[0]?.trim() || fact.text,
    aliases: [],
    linkedFactIds: [fact.id],
    ...(fact.sourceRecordId ? { sourceRecordId: fact.sourceRecordId } : {}),
  };
}

function toNpcPerson(
  fact: StateFact,
  people: readonly AdventurePerson[],
): AdventurePerson {
  const matching = findMatchingPerson(fact, people);
  if (!matching) return provisionalPerson(fact);
  if (!fact.sourceRecordId) return matching;
  if (!matching.sourceRecordId)
    return { ...matching, sourceRecordId: fact.sourceRecordId };
  return fact.sourceRecordId === matching.sourceRecordId
    ? matching
    : provisionalPerson(fact);
}

export interface NpcArtworkResolution extends ArtworkSubjectResolution<NpcPortraitSelection> {
  name: string;
  facts: readonly StateFact[];
}

function resolveNpcDecision(
  person: AdventurePerson,
  entityState: ReturnType<typeof resolvePersonEntity>,
  candidate: ArtworkAsset | null,
  subjectKey: string,
  description: string | undefined,
  enabled: boolean,
): ArtworkDecision<NpcPortraitSelection> {
  if (!enabled) return { selection: null, reason: "disabled" };
  if (!entityState.ok) return { selection: null, reason: "invalid-source" };
  const selection = selectPersonPortrait(
    person,
    entityState.entity,
    candidate,
    subjectKey,
    description,
  );
  // Preserve the existing visible-fact fallback if a linked record is unavailable.
  if (person.sourceRecordId && !entityState.entity)
    return { selection, reason: "missing-source" };
  return {
    selection,
    reason:
      selection?.kind === "vault"
        ? "vault-image"
        : selection
          ? "catalogue"
          : "no-match",
  };
}

function resolveNpcSubject(
  person: AdventurePerson,
  fact: StateFact,
  hereCharacters: readonly StateFact[],
  hereFacts: readonly StateFact[],
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
): NpcArtworkResolution | null {
  const entityState = resolvePersonEntity(person, entities);
  const matchedCharacters = hereCharacters.filter((entry) =>
    factMatchesPerson(entry, person),
  );
  const facts = collectPersonFacts(person, matchedCharacters, hereFacts);
  const projection = describeVisiblePerson(person, theme, {
    entity: entityState.ok ? entityState.entity : undefined,
    facts,
  });
  if (!projection) return null;
  const description = describePersonFact(fact.text, person.name);
  return {
    ...resolveSubjectArtwork(projection, catalogue, (candidate, subjectKey) =>
      resolveNpcDecision(
        person,
        entityState,
        candidate,
        subjectKey,
        description,
        enabled,
      ),
    ),
    name: person.name,
    facts: matchedCharacters,
  };
}

/** Resolve every active, player-visible person once, using stable identity. */
export function* resolvePresentNpcArtwork(
  session: ArtworkNpcSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[] = [],
): Generator<NpcArtworkResolution> {
  if (!session || session.vaultId !== activeVaultId) return;
  const { placeScope, hereCharacters } = filterHereCharacters(session);
  const hereFacts = (session.visibleState?.knownFacts ?? []).filter((fact) =>
    isHere(fact, placeScope),
  );
  const seen = new Set<string>();
  for (const fact of hereCharacters) {
    const person = toNpcPerson(fact, session.people ?? []);
    const key = person.sourceRecordId
      ? `entity:${person.sourceRecordId}`
      : `person:${person.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const resolution = resolveNpcSubject(
      person,
      fact,
      hereCharacters,
      hereFacts,
      entities,
      enabled,
      theme,
      catalogue,
    );
    if (resolution) yield resolution;
  }
}

/** Resolve a portrait for the first active, player-visible NPC in the current scene. */
export function selectPresentNpcPortrait(
  session: ArtworkNpcSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[] = [],
): NpcPortraitSelection | null {
  if (!enabled) return null;
  for (const resolution of resolvePresentNpcArtwork(
    session,
    activeVaultId,
    entities,
    enabled,
    theme,
    catalogue,
  )) {
    if (resolution.selection) return resolution.selection;
  }
  return null;
}
