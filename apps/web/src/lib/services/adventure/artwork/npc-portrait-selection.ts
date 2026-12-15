import {
  isHere,
  type AdventurePerson,
  type Place,
  type StateFact,
} from "@codex/adventure-engine";
import {
  resolveSubjectArtwork,
  partitionVisualCues,
  normalizeCreatureCue,
  normalizeKnownArtworkCue,
  projectCreatureSubject,
  isNonPresentCharacterFact,
  type CreatureSubjectProjection,
  type ArtworkDecision,
  type ArtworkSubjectResolution,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import { ArtworkAssociationSchema, artworkDataUnchanged } from "schema";
import { readSubjectArtworkAssociation } from "./subject-artwork-association";
import {
  artworkGenreForTheme,
  describeVisiblePerson,
  type VisiblePersonEntity,
} from "./artwork-resolver";

export interface ArtworkNpcEntity extends VisiblePersonEntity {
  id: string;
  image?: string;
  adventureArtwork?: unknown;
}

export interface ArtworkNpcSession {
  vaultId: string;
  artwork?: unknown;
  currentPlaceId?: string;
  places?: readonly Place[];
  people?: readonly AdventurePerson[];
  visibleState?: {
    activeCharacters?: readonly StateFact[];
    knownFacts?: readonly StateFact[];
  };
}

export type NpcPortraitSelection = { subjectType?: "monster" } & (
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
    }
);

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
    const match = /^\s*[,:;—–]|^\s+-\s+/.exec(rest);
    if (match) result = rest.slice(match[0].length).trim();
  }
  if (!result || result.toLowerCase() === lowerName) return undefined;
  return result;
}

function factMatchesPerson(fact: StateFact, person: AdventurePerson): boolean {
  if (fact.sourceRecordId && person.sourceRecordId)
    return fact.sourceRecordId === person.sourceRecordId;
  if (fact.personId) return fact.personId === person.id;
  if (fact.sourceRecordId) return false;
  if (person.linkedFactIds.includes(fact.id)) return true;
  const text = fact.text.trim().toLowerCase();
  return [person.name, ...person.aliases].some((name) => {
    const prefix = name.trim().toLowerCase();
    return (
      prefix.length > 0 &&
      text.startsWith(prefix) &&
      !/[\w'’]/.test(text.slice(prefix.length, prefix.length + 1))
    );
  });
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
    people.find((person) => factMatchesPerson(fact, person))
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
): StateFact[] {
  return [
    ...hereCharacters,
    ...hereFacts.filter((fact) => factMatchesPerson(fact, person)),
  ];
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
    name: fact.text.split(/[.,:—–]|\s+-\s+/, 1)[0]?.trim() || fact.text,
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

interface PresentCharacterSubject {
  person: AdventurePerson;
  facts: StateFact[];
  entityState: ReturnType<typeof resolvePersonEntity>;
  category: CreatureSubjectProjection;
  subjectKey: string;
}

function presentCharacterSubjects(
  session: ArtworkNpcSession,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
): PresentCharacterSubject[] {
  const { hereCharacters } = filterHereCharacters(session);
  const subjects = new Map<
    string,
    { person: AdventurePerson; facts: StateFact[] }
  >();
  for (const fact of hereCharacters) {
    if (isNonPresentCharacterFact(fact.text)) continue;
    const person = toNpcPerson(fact, session.people ?? []);
    const key = person.sourceRecordId
      ? `entity:${person.sourceRecordId}`
      : `person:${person.id}`;
    const existing = subjects.get(key);
    if (existing) existing.facts.push(fact);
    else subjects.set(key, { person, facts: [fact] });
  }
  return [...subjects].map(([subjectKey, { person, facts }]) => {
    const entityState = resolvePersonEntity(person, entities);
    const entity = entityState.ok ? entityState.entity : undefined;
    return {
      subjectKey,
      person,
      facts,
      entityState,
      category: projectCreatureSubject(facts, entity),
    };
  });
}

/** Only linked records relevant to the present player-visible subjects. */
export function presentCharacterSourceIds(
  session: ArtworkNpcSession,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
): string[] {
  return presentCharacterSubjects(session, entities).flatMap(({ person }) =>
    person.sourceRecordId ? [person.sourceRecordId] : [],
  );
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
  subject: PresentCharacterSubject,
  hereFacts: readonly StateFact[],
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
): NpcArtworkResolution | null {
  const { person, entityState, facts: matchedCharacters } = subject;
  const facts = collectPersonFacts(person, matchedCharacters, hereFacts);
  const projection = describeVisiblePerson(person, theme, {
    entity: entityState.ok ? entityState.entity : undefined,
    facts: facts.map((entry) => entry.text),
    structuredCues: facts.flatMap((entry) => entry.cues ?? []),
  });
  if (!projection) return null;
  const description = describePersonFact(
    matchedCharacters[0]!.text,
    person.name,
  );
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
  const hereFacts = presentKnownFacts(session);
  for (const subject of presentCharacterSubjects(session, entities)) {
    if (subject.category.kind !== "npc") continue;
    const resolution = resolveNpcSubject(
      subject,
      hereFacts,
      enabled,
      theme,
      catalogue,
    );
    if (resolution) yield resolution;
  }
}

function presentKnownFacts(session: ArtworkNpcSession): StateFact[] {
  const { placeScope } = filterHereCharacters(session);
  return (session.visibleState?.knownFacts ?? []).filter((fact) =>
    isHere(fact, placeScope),
  );
}

function creatureAssociationReason(
  session: ArtworkNpcSession,
  person: AdventurePerson,
  entity: ArtworkNpcEntity | undefined,
): ArtworkDecision<NpcPortraitSelection> | undefined {
  const result = readSubjectArtworkAssociation(
    session.artwork,
    "person",
    person.id,
    entity,
  );
  if (!result.ok) return { selection: null, reason: "invalid-association" };
  if (result.raw === undefined) return undefined;
  const parsed = ArtworkAssociationSchema.safeParse(result.raw);
  if (!parsed.success || !artworkDataUnchanged(parsed.data, result.raw))
    return { selection: null, reason: "invalid-association" };
  if (parsed.data.override?.kind === "dismissed")
    return { selection: null, reason: "dismissed" };
  // Do not display an incompatible saved portrait or snapshot as a creature.
  if (parsed.data.override)
    return { selection: null, reason: "saved-asset-unavailable" };
  return undefined;
}

function markCreatureSelection(
  selection: NpcPortraitSelection | null,
): NpcPortraitSelection | null {
  if (!selection) return null;
  return {
    ...selection,
    subjectType: "monster",
    alt:
      selection.kind === "vault"
        ? `Illustration of ${selection.name}`
        : selection.alt,
  };
}

function creatureSelectionReason(
  person: AdventurePerson,
  entity: ArtworkNpcEntity | undefined,
  selection: NpcPortraitSelection | null,
): ArtworkDecision<NpcPortraitSelection>["reason"] {
  if (person.sourceRecordId && !entity) return "missing-source";
  if (selection?.kind === "vault") return "vault-image";
  return selection ? "catalogue" : "no-match";
}

function resolveMonsterDecision(
  subject: PresentCharacterSubject,
  session: ArtworkNpcSession,
  candidate: ArtworkAsset | null,
  enabled: boolean,
): ArtworkDecision<NpcPortraitSelection> {
  if (!enabled) return { selection: null, reason: "disabled" };
  const { entityState, person, subjectKey, facts } = subject;
  if (
    !entityState.ok ||
    (entityState.entity && entityState.entity.type !== "creature")
  )
    return { selection: null, reason: "invalid-source" };
  const blocked = creatureAssociationReason(
    session,
    person,
    entityState.entity,
  );
  if (blocked) return blocked;
  const selection = selectPersonPortrait(
    person,
    entityState.entity,
    candidate,
    subjectKey,
    describePersonFact(facts[0]!.text, person.name),
  );
  return {
    selection: markCreatureSelection(selection),
    reason: creatureSelectionReason(person, entityState.entity, selection),
  };
}

function resolveMonsterSubject(
  subject: PresentCharacterSubject,
  session: ArtworkNpcSession,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
): NpcArtworkResolution | null {
  if (subject.category.kind !== "monster") return null;
  const { person, facts } = subject;
  const projection = {
    subject: person.sourceRecordId
      ? { kind: "entity" as const, id: person.sourceRecordId }
      : { kind: "person" as const, id: person.id },
    type: "monster" as const,
    genre: artworkGenreForTheme(theme),
    ...partitionVisualCues("monster", subject.category.cues),
    hasUnmappedCreatureCue: facts.some((fact) =>
      fact.cues?.some(
        (cue) =>
          !normalizeCreatureCue(cue).length && !normalizeKnownArtworkCue(cue),
      ),
    ),
  };
  return {
    ...resolveSubjectArtwork(projection, catalogue, (candidate) =>
      resolveMonsterDecision(subject, session, candidate, enabled),
    ),
    name: person.name,
    facts,
  };
}

export function* resolvePresentMonsterArtwork(
  session: ArtworkNpcSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[] = [],
): Generator<NpcArtworkResolution> {
  if (!session || session.vaultId !== activeVaultId) return;
  for (const subject of presentCharacterSubjects(session, entities)) {
    const resolution = resolveMonsterSubject(
      subject,
      session,
      enabled,
      theme,
      catalogue,
    );
    if (resolution) yield resolution;
  }
}

function selectSubjectPortrait(
  subject: PresentCharacterSubject,
  session: ArtworkNpcSession,
  hereFacts: readonly StateFact[],
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
): NpcPortraitSelection | null {
  if (subject.category.kind === "monster")
    return (
      resolveMonsterSubject(subject, session, true, theme, catalogue)
        ?.selection ?? null
    );
  if (subject.category.kind !== "npc") return null;
  return (
    resolveNpcSubject(subject, hereFacts, true, theme, catalogue)?.selection ??
    null
  );
}

/** Select the first available portrait, including exact linked creature images. */
export function selectPresentNpcPortrait(
  session: ArtworkNpcSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[] = [],
): NpcPortraitSelection | null {
  if (!enabled || !session || session.vaultId !== activeVaultId) return null;
  const hereFacts = presentKnownFacts(session);
  for (const subject of presentCharacterSubjects(session, entities)) {
    const selection = selectSubjectPortrait(
      subject,
      session,
      hereFacts,
      theme,
      catalogue,
    );
    if (selection) return selection;
  }
  return null;
}
