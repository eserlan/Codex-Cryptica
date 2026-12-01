import { type Place, type StateFact } from "@codex/adventure-engine";
import {
  CUE_SYNONYMS,
  MAX_FACT_VISUAL_CUE_CHARS,
  isArtworkCue,
  normalizeCreatureCue,
  matchArtworkWithEvidence,
  type ArtworkMatchEvidence,
  type ArtworkAsset,
  type ArtworkAssessment,
  type ArtworkCues,
  type ArtworkSelectionReason,
  type ArtworkSubjectResolution,
} from "@codex/adventure-artwork-engine";
import { assessArtworkSummary } from "./artwork-cue-assessment";
import { artworkGenreForTheme } from "./artwork-resolver";
import {
  resolveEnvironmentArtwork,
  type EnvironmentArtworkResolution,
} from "./environment-artwork";
import {
  resolveCurrentPlaceArtwork,
  type ArtworkPlaceEntity,
  type ArtworkPlaceSession,
} from "./current-place-selection";
import {
  filterHereCharacters,
  presentCharacterSubjects,
  type PresentCharacterSubject,
  resolvePresentNpcArtwork,
  type NpcArtworkResolution,
  type ArtworkNpcEntity,
  type ArtworkNpcSession,
} from "./npc-portrait-selection";

const SAFE_RAW_CUE_PATTERN = /^[a-z0-9]+(?:[ -][a-z0-9]+)*$/;

function normalizeSafeStructuredCue(raw: string): string | null {
  const normalized = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized.length > 0 &&
    normalized.length <= MAX_FACT_VISUAL_CUE_CHARS &&
    SAFE_RAW_CUE_PATTERN.test(normalized)
    ? normalized
    : null;
}

function isPrivateOrArtworkCue(
  normalized: string,
  entityNames: ReadonlySet<string>,
): boolean {
  if (
    isArtworkCue(CUE_SYNONYMS[normalized] ?? normalized) ||
    normalizeCreatureCue(normalized).length
  )
    return true;
  const cueWords = ` ${normalized.replace(/[^a-z0-9]+/g, " ").trim()} `;
  return [...entityNames].some((visibleText) => {
    const visibleWords = ` ${visibleText.replace(/[^a-z0-9]+/g, " ").trim()} `;
    return visibleWords.includes(cueWords);
  });
}

function hasUnreviewedCue(rawCues: readonly string[] | undefined): boolean {
  return (rawCues ?? []).some((cue) => {
    const normalized = normalizeSafeStructuredCue(cue);
    return (
      normalized !== null &&
      !isArtworkCue(CUE_SYNONYMS[normalized] ?? normalized) &&
      !normalizeCreatureCue(normalized).length
    );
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

interface ResolutionDetails {
  assessment?: ArtworkAssessment;
  hasUnreviewedCue?: boolean;
  subjectKey?: string;
  candidateId?: string | null;
  selectedEvidence?: ArtworkMatchEvidence | null;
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
  monsters?: Array<CueSummarySlot & { name: string }>;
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

function selectionEvidence<T extends { asset?: ArtworkAsset }>(
  resolution: ArtworkSubjectResolution<T>,
): ArtworkMatchEvidence | null {
  const asset = resolution.selection?.asset;
  if (!asset) return null;
  if (asset.id === resolution.candidate?.id)
    return resolution.candidateEvidence;
  return (
    matchArtworkWithEvidence([asset], resolution.projection)?.evidence ?? null
  );
}

function selectionMatch(
  selection: { kind: string; asset?: ArtworkAsset } | null,
): string | null {
  return selection ? (selection.asset?.id ?? `${selection.kind}:custom`) : null;
}

/** Keep local identity and catalogue candidate separate from the effective match. */
function summarizeResolution<T extends { kind: string; asset?: ArtworkAsset }>(
  resolution: ArtworkSubjectResolution<T>,
): ResolutionDetails & { match: string | null } {
  return {
    subjectKey: resolution.subjectKey,
    candidateId: resolution.candidate?.id ?? null,
    candidateEvidence: resolution.candidateEvidence,
    selectedEvidence: selectionEvidence(resolution),
    reason: resolution.reason,
    match: selectionMatch(resolution.selection),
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
    hasUnreviewedCue: hasUnreviewedCue(rawCues),
    demographicCues: resolution.projection.demographicCues ?? [],
    ...(resolution.projection.settingCues
      ? { settingCues: resolution.projection.settingCues }
      : {}),
    ...summarizeResolution(resolution),
  };
}

function summarizeMonsterSubject(
  subject: PresentCharacterSubject,
  enabled: boolean,
  entityNames: ReadonlySet<string>,
): (CueSummarySlot & { name: string }) | undefined {
  if (subject.category.kind !== "monster") return undefined;
  const hasImage =
    enabled && subject.entityState.ok && !!subject.entityState.entity?.image;
  return {
    subjectKey: subject.subjectKey,
    name: subject.person.name,
    cues: subject.category.cues,
    unmappedCues: collectUnmappedStructuredCues(
      subject.facts.flatMap((fact) => fact.cues ?? []),
      entityNames,
    ),
    hasUnreviewedCue: hasUnreviewedCue(
      subject.facts.flatMap((fact) => fact.cues ?? []),
    ),
    match: hasImage ? "vault:custom" : null,
    reason: !enabled
      ? "disabled"
      : !subject.entityState.ok
        ? "invalid-source"
        : hasImage
          ? "vault-image"
          : "no-match",
  };
}

function summarizeEnvironmentSlot(
  slot: NonNullable<
    | EnvironmentArtworkResolution["scene"]
    | EnvironmentArtworkResolution["atmosphere"]
  >,
  raw: readonly string[],
  entityNames: ReadonlySet<string>,
): CueSummarySlot {
  return {
    cues: flattenVisualCues(slot.projection.cues),
    unmappedCues: collectUnmappedStructuredCues(raw, entityNames),
    hasUnreviewedCue: hasUnreviewedCue(raw),
    match: selectionMatch(slot.selection),
    subjectKey: slot.subjectKey,
    candidateId: slot.candidate?.asset.id ?? null,
    candidateEvidence: slot.candidate?.evidence ?? null,
    reason: slot.reason,
  };
}
function summarizeEnvironment(
  result: EnvironmentArtworkResolution | null,
  entityNames: ReadonlySet<string>,
) {
  return {
    scene:
      result?.scene &&
      summarizeEnvironmentSlot(
        result.scene,
        result.scene.projection.unmappedCues,
        entityNames,
      ),
    atmosphere:
      result?.atmosphere &&
      summarizeEnvironmentSlot(
        result.atmosphere,
        result.atmosphere.projection.rawCues,
        entityNames,
      ),
  };
}

function flattenVisualCues(cues: Omit<ArtworkCues, "type">): string[] {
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
  place: Pick<Place, "name" | "cues"> | null,
  resolution: ReturnType<typeof resolveCurrentPlaceArtwork>,
  entityNames: ReadonlySet<string>,
): ArtworkCueIndicator["place"] {
  if (!place || !resolution) return null;
  return {
    name: place.name,
    cues: flattenVisualCues(resolution.projection),
    unmappedCues: collectUnmappedStructuredCues(place.cues, entityNames),
    hasUnreviewedCue: hasUnreviewedCue(place.cues),
    ...summarizeResolution(resolution),
  };
}

function summarizeCharacters(
  session: CueSession,
  entities: Readonly<Record<string, ArtworkPlaceEntity & ArtworkNpcEntity>>,
  enabled: boolean,
  theme: string | undefined,
  catalogue: readonly ArtworkAsset[],
  entityNames: ReadonlySet<string>,
): Pick<ArtworkCueIndicator, "npcs" | "monsters"> {
  const npcs = [
    ...resolvePresentNpcArtwork(
      session,
      session.vaultId,
      entities,
      enabled,
      theme,
      catalogue,
    ),
  ].map((resolution) => summarizeNpc(resolution, entityNames));
  const monsters = presentCharacterSubjects(session, entities)
    .map((subject) => summarizeMonsterSubject(subject, enabled, entityNames))
    .filter((slot): slot is NonNullable<typeof slot> => slot !== undefined);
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
  const environment = resolveEnvironmentArtwork(
    session,
    activeVaultId,
    entities,
    enabled,
    catalogue,
    theme,
  );
  const placeSummary = summarizePlace(
    place,
    environment?.place ?? null,
    entityNames,
  );
  const envSlots = summarizeEnvironment(environment, entityNames);
  const summary: ArtworkCueIndicator = {
    genre,
    ...(!enabled ? { reportingDisabled: true as const } : {}),
    place: placeSummary,
    ...summarizeCharacters(
      session,
      entities,
      enabled,
      theme,
      catalogue,
      entityNames,
    ),
    ...envSlots,
  };
  return assessArtworkSummary(summary, genre, catalogue, enabled);
}
