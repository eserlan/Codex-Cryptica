import type { ArtworkAssessment } from "./artwork-outcomes";
import type { NpcIdentityDemand } from "./vocabulary/identity-demand";
import {
  ARTWORK_MATCHER_VERSION,
  effectiveResolutionStatus,
  isCatalogueVersion,
  isDemandGenre,
  assessmentFields,
  classifiedPublicCues,
  isReportableArtworkOutcome,
  validClassifiedDemand,
  type ArtworkCatalogueReadiness,
  type ArtworkDemandGenre,
  type ClassifiedArtworkDemand,
} from "./demand-telemetry";

export type ReadyArtworkCatalogue = Extract<
  ArtworkCatalogueReadiness,
  { status: "ready" }
>;
type ReadyCatalogue = ReadyArtworkCatalogue;
type ReportSlot = {
  cues: readonly string[];
  demographicCues?: readonly string[];
  match: string | null;
  candidateId?: string | null;
  settingCues?: readonly string[];
  moodCues?: readonly string[];
  timeCues?: readonly string[];
  assessment?: ArtworkAssessment;
  npcIdentity?: NpcIdentityDemand;
};

interface ArtworkDemandSummary {
  genre: string;
  reportingDisabled?: true;
  catalogueStatus?: ArtworkCatalogueReadiness["status"];
  place: ReportSlot | null;
  npcs: readonly ReportSlot[];
  scene?: ReportSlot | null;
  atmosphere?: ReportSlot | null;
  monsters?: readonly ReportSlot[];
}

function normalizeMatch(
  match: string | null,
  catalogue: ReadyCatalogue,
): string | null | undefined {
  if (match === null) return null;
  if (match.startsWith("vault:") || match.startsWith("snapshot:"))
    return "vault-custom";
  if (catalogue.publicAssetIds.has(match)) return match;
  return undefined; // Invalid/private ID: abstain, do not transform it into a miss.
}

function optionalSlotNpcIdentity(
  type: ClassifiedArtworkDemand["type"],
  displayStatus: ArtworkAssessment["displayStatus"],
  slot: ReportSlot,
) {
  return type === "npc" && displayStatus === "not-observed" && slot.npcIdentity
    ? { npcIdentity: slot.npcIdentity }
    : {};
}

function buildPayload(
  type: ClassifiedArtworkDemand["type"],
  genre: ArtworkDemandGenre,
  slot: ReportSlot,
  catalogue: ReadyCatalogue,
): ClassifiedArtworkDemand | null {
  const assessment = slot.assessment;
  if (!assessment || !isReportableArtworkOutcome(assessment.outcome))
    return null;
  const matchedAssetId = normalizeMatch(slot.match, catalogue);
  if (matchedAssetId === undefined) return null;
  const knownCues = classifiedPublicCues(type, [
    ...slot.cues,
    ...(slot.settingCues ?? []),
    ...(slot.moodCues ?? []),
    ...(slot.timeCues ?? []),
  ]);
  const demographicCues = classifiedPublicCues(
    type,
    slot.demographicCues,
    true,
  );
  const payload: ClassifiedArtworkDemand = {
    type,
    genre,
    knownCues,
    demographicCues,
    unmappedCues: [],
    matchedAssetId,
    catalogueVersion: catalogue.catalogueVersion,
    matcherVersion: ARTWORK_MATCHER_VERSION,
    resolutionStatus: effectiveResolutionStatus(matchedAssetId),
    ...assessmentFields(assessment),
    // Only a non-bundled vocabulary is named, so bundled payloads stay as before.
    ...(catalogue.vocabularyVersion
      ? { vocabularyVersion: catalogue.vocabularyVersion }
      : {}),
    ...optionalSlotNpcIdentity(type, assessment.displayStatus, slot),
  };
  const asset = matchedAssetId
    ? catalogue.publicAssets?.get(matchedAssetId)
    : undefined;
  return validClassifiedDemand(payload, asset) ? payload : null;
}

export function getArtworkDemandSlots(summary: ArtworkDemandSummary): Array<{
  type: ClassifiedArtworkDemand["type"];
  slot: ReportSlot | null | undefined;
}> {
  return [
    { type: "location", slot: summary.place },
    { type: "scene", slot: summary.scene },
    { type: "atmosphere", slot: summary.atmosphere },
    ...summary.npcs.map((slot) => ({ type: "npc" as const, slot })),
    ...(summary.monsters ?? []).map((slot) => ({
      type: "monster" as const,
      slot,
    })),
  ];
}

/** Shared public projection for live reporting and offline diagnostics.
 * No local names, subject keys, paths, raw cues or evidence leave this boundary. */
export function collectArtworkDemandPayloads(
  summary: ArtworkDemandSummary | null,
  catalogue: ArtworkCatalogueReadiness,
): ClassifiedArtworkDemand[] {
  if (!summary || summary.reportingDisabled || catalogue.status !== "ready")
    return [];
  if (summary.catalogueStatus && summary.catalogueStatus !== "ready") return [];
  if (
    !isCatalogueVersion(catalogue.catalogueVersion) ||
    !isDemandGenre(summary.genre)
  )
    return [];
  const genre = summary.genre;
  const payloads = getArtworkDemandSlots(summary).flatMap(({ type, slot }) =>
    slot ? slotPayloads(type, genre, slot, catalogue) : [],
  );
  return [
    ...new Map(
      payloads.map((payload) => [JSON.stringify(payload), payload]),
    ).values(),
  ];
}

function slotPayloads(
  type: ClassifiedArtworkDemand["type"],
  genre: ArtworkDemandGenre,
  slot: ReportSlot,
  catalogue: ReadyCatalogue,
): ClassifiedArtworkDemand[] {
  if (!slot.assessment) return [];
  const semantic = buildPayload(
    type,
    genre,
    {
      ...slot,
      assessment: { ...slot.assessment, displayStatus: "not-observed" },
    },
    catalogue,
  );
  const display =
    slot.assessment.displayStatus === "loaded" ||
    slot.assessment.displayStatus === "failed"
      ? buildPayload(type, genre, slot, catalogue)
      : null;
  return [semantic, display].filter(
    (item): item is ClassifiedArtworkDemand => item !== null,
  );
}
