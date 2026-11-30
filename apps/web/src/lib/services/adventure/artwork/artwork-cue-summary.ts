import { type Place, type StateFact } from "@codex/adventure-engine";
import {
  currentVisualContextCues,
  type VisibleArtworkContext,
  CUE_SYNONYMS,
  isArtworkCue,
  applyCurrentVisualContext,
  isArtworkDemandOutcome,
  matchArtworkWithEvidence,
  extractVisualCueTokens,
  partitionVisualCues,
  type ArtworkMatchEvidence,
  type ArtworkGenre,
  normalizeArtworkCues,
  resolveSceneWithAtmosphere,
  type ArtworkAsset,
  type ArtworkCues,
  type ArtworkSelectionReason,
  type ArtworkSubjectResolution,
} from "@codex/adventure-artwork-engine";
import {
  artworkGenreForTheme,
  describeVisiblePerson,
} from "./artwork-resolver";
import {
  resolveCurrentPlaceArtwork,
  type ArtworkPlaceEntity,
  type ArtworkPlaceSession,
} from "./current-place-selection";
import {
  filterHereCharacters,
  resolvePresentNpcArtwork,
  type NpcArtworkResolution,
  type ArtworkNpcEntity,
  type ArtworkNpcSession,
} from "./npc-portrait-selection";

const SAFE_RAW_CUE_PATTERN = /^[a-z0-9]+(?:[ -][a-z0-9]+)*$/;

function normalizeSafeStructuredCue(raw: string): string | null {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized.length > 0 &&
    normalized.length <= 32 &&
    SAFE_RAW_CUE_PATTERN.test(normalized)
    ? normalized
    : null;
}

function isPrivateOrArtworkCue(
  normalized: string,
  entityNames: ReadonlySet<string>,
): boolean {
  if (isArtworkCue(CUE_SYNONYMS[normalized] ?? normalized)) return true;
  const cueWords = ` ${normalized.replace(/[^a-z0-9]+/g, " ").trim()} `;
  return [...entityNames].some((visibleText) => {
    const visibleWords = ` ${visibleText.replace(/[^a-z0-9]+/g, " ").trim()} `;
    return visibleWords.includes(cueWords);
  });
}

function collectUnmappedStructuredCues(
  rawCues: readonly string[] | undefined,
  entityNames: ReadonlySet<string>,
): string[] {
  const unmapped = (rawCues ?? [])
    .map(normalizeSafeStructuredCue)
    .filter((cue): cue is string => cue !== null)
    .filter((cue) => !isPrivateOrArtworkCue(cue, entityNames));
  return [...new Set(unmapped)].sort();
}

const MONSTER_CUES = new Set<string>([
  "monster",
  "creature",
  "beast",
  "undead",
  "aberration",
  "fiend",
  "dragon",
]);

interface ResolutionDetails {
  subjectKey?: string;
  candidateId?: string | null;
  candidateEvidence?: ArtworkMatchEvidence | null;
  reason?: ArtworkSelectionReason;
}

export interface CueSummarySlot extends ResolutionDetails {
  cues: readonly string[];
  unmappedCues: readonly string[];
  match: string | null;
}

export interface ArtworkCueIndicator {
  catalogueStatus?: "loading" | "failed" | "ready" | "disabled";
  genre: string;
  reportingDisabled?: true;
  place:
    | ({
        name: string;
        cues: readonly string[];
        unmappedCues?: readonly string[];
        match: string | null;
      } & ResolutionDetails)
    | null;
  npcs: Array<
    {
      name: string;
      cues: readonly string[];
      unmappedCues?: readonly string[];
      demographicCues?: readonly string[];
      settingCues?: readonly string[];
      match: string | null;
    } & ResolutionDetails
  >;
  scene?: CueSummarySlot | null;
  atmosphere?: CueSummarySlot | null;
  monsters?: Array<{
    name: string;
    cues: readonly string[];
    unmappedCues: readonly string[];
    match: string | null;
  }>;
}

type CueSession = ArtworkPlaceSession &
  ArtworkNpcSession & {
    visibleState?: NonNullable<ArtworkNpcSession["visibleState"]> & {
      situation?: StateFact;
    };
    places?: readonly Place[];
  };

function collectVisibleEntityNames(
  session: CueSession,
  facts: readonly StateFact[],
  entities: Readonly<
    Record<
      string,
      ArtworkPlaceEntity & { title?: string; aliases?: readonly string[] }
    >
  >,
): Set<string> {
  const names = new Set<string>();
  addPlaceNames(names, session.places);
  for (const person of session.people ?? []) {
    addNormalizedName(names, person.name);
    for (const alias of person.aliases) addNormalizedName(names, alias);
    const entity = person.sourceRecordId
      ? entities[person.sourceRecordId]
      : undefined;
    if (entity?.id === person.sourceRecordId) addEntityNames(names, entity);
  }
  addFactNames(names, facts, entities);
  return names;
}

function addNormalizedName(names: Set<string>, name: string | undefined): void {
  const normalized = name?.trim().toLowerCase().replace(/\s+/g, " ");
  if (normalized) names.add(normalized);
}

function addPlaceNames(
  names: Set<string>,
  places: readonly Place[] | undefined,
): void {
  for (const place of places ?? []) addNormalizedName(names, place.name);
}

function addFactNames(
  names: Set<string>,
  facts: readonly StateFact[],
  entities: Readonly<
    Record<
      string,
      ArtworkPlaceEntity & { title?: string; aliases?: readonly string[] }
    >
  >,
): void {
  for (const fact of facts) {
    const entity = fact.sourceRecordId
      ? entities[fact.sourceRecordId]
      : undefined;
    addEntityNames(names, entity);
    const firstPart = fact.text.split(/[.,:—–-]/, 1)[0];
    addNormalizedName(names, firstPart);
    addNormalizedName(names, fact.text);
  }
}

function addEntityNames(
  names: Set<string>,
  entity:
    | (ArtworkPlaceEntity & { title?: string; aliases?: readonly string[] })
    | undefined,
): void {
  addNormalizedName(names, entity?.title);
  for (const alias of entity?.aliases ?? []) addNormalizedName(names, alias);
}

/** Keep local identity and catalogue candidate separate from the effective match. */
function summarizeResolution<T extends { kind: string; asset?: ArtworkAsset }>(
  resolution: ArtworkSubjectResolution<T>,
): ResolutionDetails & { match: string | null } {
  const selection = resolution.selection;
  return {
    subjectKey: resolution.subjectKey,
    candidateId: resolution.candidate?.id ?? null,
    candidateEvidence: resolution.candidateEvidence,
    reason: resolution.reason,
    match: selection
      ? (selection.asset?.id ?? `${selection.kind}:custom`)
      : null,
  };
}

function summarizeNpc(
  resolution: NpcArtworkResolution,
  entityNames: ReadonlySet<string>,
) {
  const rawCues = resolution.facts.flatMap((fact) => fact.cues ?? []);
  return {
    name: resolution.name,
    cues: resolution.projection.primaryCues,
    unmappedCues: collectUnmappedStructuredCues(rawCues, entityNames),
    demographicCues: resolution.projection.demographicCues ?? [],
    ...(resolution.projection.settingCues
      ? { settingCues: resolution.projection.settingCues }
      : {}),
    ...summarizeResolution(resolution),
  };
}

function isMonsterFact(
  fact: StateFact,
  entities: Readonly<
    Record<
      string,
      ArtworkPlaceEntity & {
        type?: string;
        title?: string;
        aliases?: readonly string[];
      }
    >
  >,
): boolean {
  const entityType = fact.sourceRecordId
    ? entities[fact.sourceRecordId]?.type
    : undefined;
  if (entityType === "creature") return true;
  return (fact.cues ?? []).some((cue) =>
    MONSTER_CUES.has(cue.trim().toLowerCase()),
  );
}

function summarizeMonsterFact(
  fact: StateFact,
  theme: string | undefined,
  entityNames: ReadonlySet<string>,
): {
  name: string;
  cues: readonly string[];
  unmappedCues: readonly string[];
  match: string | null;
} {
  const firstPart = fact.text.split(/[.,:—–-]/, 1)[0];
  const name = firstPart ? firstPart.trim() : fact.text;
  const cues = describeVisiblePerson(
    { id: fact.id, name, aliases: [], sourceRecordId: fact.sourceRecordId },
    theme,
    { facts: [fact.text], structuredCues: fact.cues },
  );
  const unmappedCues = collectUnmappedStructuredCues(fact.cues, entityNames);
  return {
    name,
    cues: cues ? cues.primaryCues : [],
    unmappedCues,
    match: null,
  };
}

function summarizeAtmosphereSlot(
  normalized: readonly string[],
  genre: ArtworkGenre,
  catalogue: readonly ArtworkAsset[],
): CueSummarySlot | undefined {
  const typed = partitionVisualCues("atmosphere", normalized);
  if (!typed.primaryCues.length) return undefined;
  const result = matchArtworkWithEvidence(catalogue, {
    type: "atmosphere",
    genre,
    ...typed,
  });
  return {
    cues: typed.primaryCues,
    unmappedCues: [],
    match: result?.asset.id ?? null,
    candidateEvidence: result?.evidence ?? null,
  };
}

function summarizeSceneSlot(
  normalized: readonly string[],
  place: Place | null,
  entityNames: ReadonlySet<string>,
  genre: ArtworkGenre,
  atmoMatch: string | null,
  placeMatch: string | null,
  catalogue: readonly ArtworkAsset[],
): CueSummarySlot | undefined {
  if (normalized.length === 0) return undefined;
  const typed = partitionVisualCues("scene", normalized);
  const candidate = matchArtworkWithEvidence(catalogue, {
    type: "scene",
    genre,
    ...typed,
  });
  const sceneAsset = candidate?.asset;
  const resolved = resolveSceneWithAtmosphere({
    hasExplicitCommittedScene: true,
    sceneSelection: sceneAsset
      ? { kind: "catalogue", assetId: sceneAsset.id }
      : { kind: "none" },
    atmosphereMatch: atmoMatch,
    locationSelection: placeMatch
      ? { kind: "catalogue", assetId: placeMatch }
      : { kind: "none" },
  });
  return {
    cues: normalized,
    unmappedCues: collectUnmappedStructuredCues(
      place ? place.cues : undefined,
      entityNames,
    ),
    match: resolved.kind === "catalogue" ? resolved.assetId : null,
    candidateEvidence: candidate?.evidence ?? null,
  };
}

function collectSceneCues(
  place: Place | null,
  situation: StateFact | null | undefined,
  context: readonly string[] | undefined,
): string[] {
  const tokens = extractVisualCueTokens([
    ...(place?.cues ?? []),
    place?.name,
    ...(situation?.cues ?? []),
    situation?.text,
  ]);
  return normalizeArtworkCues(applyCurrentVisualContext(tokens, context));
}

function currentSituation(
  placeId: string | undefined,
  fact: StateFact | undefined,
): StateFact | undefined {
  return fact && (!fact.placeId || fact.placeId === placeId) ? fact : undefined;
}

function summarizeSceneAndAtmosphere(
  place: Place | null,
  state: (VisibleArtworkContext & { situation?: StateFact }) | undefined,
  entityNames: ReadonlySet<string>,
  genre: ArtworkGenre,
  placeMatch: string | null,
  catalogue: readonly ArtworkAsset[],
): { scene?: CueSummarySlot; atmosphere?: CueSummarySlot } {
  const hereSituation = currentSituation(place?.id, state?.situation);
  const normalized = collectSceneCues(
    place,
    hereSituation,
    currentVisualContextCues(place?.id, state),
  );
  const atmosphere = summarizeAtmosphereSlot(normalized, genre, catalogue);
  if (!hereSituation?.text) return { atmosphere };

  const scene = summarizeSceneSlot(
    normalized,
    place,
    entityNames,
    genre,
    atmosphere ? atmosphere.match : null,
    placeMatch,
    catalogue,
  );
  return { scene, atmosphere };
}

function flattenVisualCues(cues: ArtworkCues): string[] {
  return [
    ...new Set([
      ...cues.primaryCues,
      ...(cues.settingCues ?? []),
      ...(cues.moodCues ?? []),
      ...(cues.timeCues ?? []),
    ]),
  ];
}

function summarizePlace(
  place: Place | null,
  resolution: ReturnType<typeof resolveCurrentPlaceArtwork>,
  entityNames: ReadonlySet<string>,
): ArtworkCueIndicator["place"] {
  if (!place || !resolution) return null;
  return {
    name: place.name,
    cues: flattenVisualCues(resolution.projection),
    unmappedCues: collectUnmappedStructuredCues(place.cues, entityNames),
    ...summarizeResolution(resolution),
  };
}

function suppressBlockedSceneFallback(
  scene: CueSummarySlot | undefined,
  place: ArtworkCueIndicator["place"],
): void {
  if (!scene || scene.match || !place?.candidateId || !place.reason) return;
  if (!isArtworkDemandOutcome(place.reason)) scene.reason = place.reason;
}

function summarizeCharacters(
  session: CueSession,
  entities: Readonly<Record<string, ArtworkPlaceEntity & ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
  hereCharacters: readonly StateFact[],
  entityNames: ReadonlySet<string>,
): Pick<ArtworkCueIndicator, "npcs" | "monsters"> {
  const monsterFacts = hereCharacters.filter((fact) =>
    isMonsterFact(fact, entities),
  );
  const npcs = [
    ...resolvePresentNpcArtwork(
      session,
      session.vaultId,
      entities,
      enabled,
      theme,
      catalogue,
    ),
  ]
    .filter(
      (resolution) =>
        !resolution.facts.some((fact) => isMonsterFact(fact, entities)),
    )
    .map((resolution) => summarizeNpc(resolution, entityNames));
  const monsters = monsterFacts.map((fact) =>
    summarizeMonsterFact(fact, theme, entityNames),
  );
  return { npcs, ...(monsters.length ? { monsters } : {}) };
}

export function summarizeArtworkCues(
  session: CueSession | null,
  activeVaultId: string | null | undefined,
  entities: Readonly<Record<string, ArtworkPlaceEntity & ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
): ArtworkCueIndicator | null {
  if (!session || session.vaultId !== activeVaultId) return null;
  const genre = artworkGenreForTheme(theme);
  const place =
    session.places?.find((item) => item.id === session.currentPlaceId) ?? null;
  const { hereCharacters } = filterHereCharacters(session);
  const entityNames = collectVisibleEntityNames(
    session,
    hereCharacters,
    entities,
  );
  const placeSummary = summarizePlace(
    place,
    resolveCurrentPlaceArtwork(
      session,
      activeVaultId,
      entities,
      enabled,
      catalogue,
      theme,
    ),
    entityNames,
  );
  const envSlots = summarizeSceneAndAtmosphere(
    place,
    session.visibleState,
    entityNames,
    genre,
    placeSummary?.match ?? null,
    catalogue,
  );
  suppressBlockedSceneFallback(envSlots.scene, placeSummary);
  return {
    genre,
    ...(!enabled ? { reportingDisabled: true as const } : {}),
    place: placeSummary,
    ...summarizeCharacters(
      session,
      entities,
      enabled,
      theme,
      catalogue,
      hereCharacters,
      entityNames,
    ),
    ...envSlots,
  };
}
