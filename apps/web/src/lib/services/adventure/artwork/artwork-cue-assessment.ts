import {
  classifyArtworkOutcome,
  matchArtworkWithEvidence,
  partitionVisualCues,
  type ArtworkAsset,
  type ArtworkAssessment,
  type ArtworkDisplayStatus,
  type ArtworkGenre,
  type ArtworkMatchEvidence,
  type ArtworkOutcomeSelection,
  type ArtworkSelectionReason,
  type ArtworkSubjectType,
} from "@codex/adventure-artwork-engine";

interface CueAssessmentSlot {
  cues: readonly string[];
  unmappedCues?: readonly string[];
  demographicCues?: readonly string[];
  settingCues?: readonly string[];
  match: string | null;
  candidateId?: string | null;
  selectedEvidence?: ArtworkMatchEvidence | null;
  candidateEvidence?: ArtworkMatchEvidence | null;
  reason?: ArtworkSelectionReason;
  /** Local only: preserve an explicit unresolved label even if it duplicates a name. */
  hasUnreviewedCue?: boolean;
  assessment?: ArtworkAssessment;
}

function isPrivateMatch(match: string): boolean {
  return match.startsWith("vault:") || match.startsWith("snapshot:");
}

function chosenEvidence(
  type: ArtworkSubjectType,
  genre: ArtworkGenre,
  slot: CueAssessmentSlot,
  asset: ArtworkAsset,
): ArtworkMatchEvidence | null {
  if (type !== asset.type) return null;
  if (slot.match === slot.candidateId) return slot.candidateEvidence ?? null;
  if (slot.selectedEvidence !== undefined) return slot.selectedEvidence;
  return (
    matchArtworkWithEvidence([asset], {
      type,
      genre,
      ...partitionVisualCues(type, [...slot.cues, ...(slot.settingCues ?? [])]),
      demographicCues: slot.demographicCues,
    })?.evidence ?? null
  );
}

function assessSelection(
  type: ArtworkSubjectType,
  genre: ArtworkGenre,
  slot: CueAssessmentSlot,
  asset: ArtworkAsset | undefined,
): ArtworkOutcomeSelection {
  if (!slot.match) return { source: "none" };
  if (isPrivateMatch(slot.match))
    return {
      source: "private",
      ...(type === "scene" ? { assetType: "location" as const } : {}),
    };
  if (!asset) return { source: "none" };
  const evidence = chosenEvidence(type, genre, slot, asset);
  return {
    source: slot.reason === "saved-override" ? "override" : "catalogue",
    assetType: asset.type,
    evidence,
  };
}

/** Re-evaluate the chosen asset, not just the best automatic candidate.
 * Private paths and local IDs never enter the assessment. */
function assessCueSlot(
  type: ArtworkSubjectType,
  genre: ArtworkGenre,
  slot: CueAssessmentSlot,
  catalogue: ReadonlyMap<string, ArtworkAsset>,
  catalogueStatus: "loading" | "failed" | "ready" | "disabled" = "ready",
): ArtworkAssessment {
  const selection = assessSelection(
    type,
    genre,
    slot,
    slot.match ? catalogue.get(slot.match) : undefined,
  );
  return classifyArtworkOutcome({
    type,
    genre,
    primaryCues:
      type === "monster"
        ? slot.cues
        : partitionVisualCues(type, slot.cues).primaryCues,
    unmapped: slot.hasUnreviewedCue ?? !!slot.unmappedCues?.length,
    reason: slot.reason,
    candidateEvidence: slot.candidateEvidence,
    selection,
    catalogueStatus,
  });
}

/** Availability and display are view-local observations, not cues. */
function contextualAssessment(
  assessment: ArtworkAssessment | undefined,
  catalogueStatus: "loading" | "failed" | "ready" | "disabled",
  displayStatus: ArtworkDisplayStatus = "not-observed",
): ArtworkAssessment | undefined {
  if (!assessment) return undefined;
  const operational =
    catalogueStatus !== "ready" &&
    ![
      "private",
      "saved-override",
      "disabled",
      "dismissed",
      "unavailable",
    ].includes(assessment.outcome);
  return {
    ...assessment,
    ...(operational
      ? {
          outcome: "unavailable" as const,
          gap: "not-evaluable" as const,
          reason: "catalogue-unavailable" as const,
        }
      : {}),
    displayStatus,
  };
}

import type { ArtworkCueIndicator } from "./artwork-cue-summary";

/** Attach assessments consistently for all subject types, with one catalogue index. */
export function assessArtworkSummary(
  summary: ArtworkCueIndicator,
  genre: ArtworkGenre,
  assets: readonly ArtworkAsset[],
  enabled: boolean,
): ArtworkCueIndicator {
  const catalogue = new Map(assets.map((asset) => [asset.id, asset]));
  const assess = (type: ArtworkSubjectType, slot: CueAssessmentSlot) =>
    assessCueSlot(
      type,
      genre,
      enabled ? slot : { ...slot, reason: "disabled", match: null },
      catalogue,
    );
  if (summary.place)
    summary.place.assessment = assess("location", summary.place);
  if (summary.scene) summary.scene.assessment = assess("scene", summary.scene);
  if (summary.atmosphere)
    summary.atmosphere.assessment = assess("atmosphere", summary.atmosphere);
  for (const npc of summary.npcs) npc.assessment = assess("npc", npc);
  for (const monster of summary.monsters ?? [])
    monster.assessment = assess("monster", monster);
  return summary;
}

export interface ArtworkDisplayObservation {
  subjectKey: string;
  match: string;
  status: ArtworkDisplayStatus;
}

export function contextualArtworkSummary(
  summary: ArtworkCueIndicator,
  catalogueStatus: NonNullable<ArtworkCueIndicator["catalogueStatus"]>,
  observations: readonly ArtworkDisplayObservation[],
): ArtworkCueIndicator {
  const contextualize = <T extends CueAssessmentSlot & { subjectKey?: string }>(
    slot: T,
  ): T => {
    const display = observations.find(
      (item) =>
        item.subjectKey === slot.subjectKey && item.match === slot.match,
    )?.status;
    return {
      ...slot,
      assessment: contextualAssessment(
        slot.assessment,
        catalogueStatus,
        display,
      ),
    };
  };
  return {
    ...summary,
    catalogueStatus,
    place: summary.place ? contextualize(summary.place) : null,
    npcs: summary.npcs.map(contextualize),
    ...(summary.monsters
      ? { monsters: summary.monsters.map(contextualize) }
      : {}),
    ...(summary.scene ? { scene: contextualize(summary.scene) } : {}),
    ...(summary.atmosphere
      ? { atmosphere: contextualize(summary.atmosphere) }
      : {}),
  };
}
