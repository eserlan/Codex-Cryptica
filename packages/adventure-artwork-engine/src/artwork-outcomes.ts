import type { ArtworkAsset } from "./catalogue";
import type { ArtworkGenre, ArtworkMatchEvidence } from "./matching";
import { hasUnrequestedNpcAncestry } from "./matching";
import type { ArtworkSelectionReason } from "./subject-resolution";
import { isCreatureAnchor } from "./creature-cues";
import { isNpcAncestryCue, isNpcGenericRoleCue } from "./cues";
import { classifyMonsterCue, isOpenMonsterCue } from "./monster-anatomy";

/** Deterministic assessment of reviewed metadata, never a probability or image inspection. */
export const ARTWORK_OUTCOMES = [
  "exact",
  "partial",
  "fallback",
  "catalogue-gap",
  "vocabulary-gap",
  "detection-failure",
  "private",
  "saved-override",
  "unavailable",
  "disabled",
  "dismissed",
] as const;
export type ArtworkOutcome = (typeof ARTWORK_OUTCOMES)[number];
export type ArtworkSubjectType = ArtworkAsset["type"];
export const ARTWORK_CANDIDATE_QUALITIES = [
  "exact",
  "partial",
  "fallback",
  "none",
] as const;
export type ArtworkCandidateQuality =
  (typeof ARTWORK_CANDIDATE_QUALITIES)[number];
export const ARTWORK_SELECTION_SOURCES = [
  "none",
  "catalogue",
  "private",
  "override",
] as const;
export type ArtworkSelectionSource = (typeof ARTWORK_SELECTION_SOURCES)[number];
export const ARTWORK_DISPLAY_STATUSES = [
  "not-observed",
  "pending",
  "loaded",
  "failed",
] as const;
export type ArtworkDisplayStatus = (typeof ARTWORK_DISPLAY_STATUSES)[number];

export type ArtworkOutcomeSelection =
  | { source: "none" | "private"; assetType?: ArtworkAsset["type"] }
  | {
      source: "catalogue" | "override";
      assetType: ArtworkAsset["type"];
      evidence: ArtworkMatchEvidence | null;
    };

export interface ArtworkOutcomeInput {
  type: ArtworkSubjectType;
  genre: ArtworkGenre;
  primaryCues: readonly string[];
  /** Presence of unresolved explicit semantic labels; never transmit the labels. */
  unmapped: boolean;
  reason?: ArtworkSelectionReason;
  candidateEvidence?: ArtworkMatchEvidence | null;
  selection: ArtworkOutcomeSelection;
  catalogueStatus?: "loading" | "failed" | "ready" | "disabled";
  displayStatus?: ArtworkDisplayStatus;
}

export interface ArtworkCoverage {
  requiredMatched: readonly string[];
  requiredMissing: readonly string[];
  optionalMatched: readonly string[];
  optionalMissing: readonly string[];
}

export interface ArtworkAssessment {
  outcome: ArtworkOutcome;
  gap: ArtworkGap;
  candidateQuality: ArtworkCandidateQuality;
  selectionSource: ArtworkSelectionSource;
  selectedAssetType: ArtworkAsset["type"] | null;
  displayStatus: ArtworkDisplayStatus;
  coverage: ArtworkCoverage | null;
  reason:
    | ArtworkSelectionReason
    | "unknown-genre"
    | "catalogue-unavailable"
    | "unreviewed-vocabulary"
    | "no-required-cues"
    | "cross-type"
    | "required-missing"
    | "neutral-genre"
    | "optional-missing"
    | "complete";
}

/** All explicit identity/subject and demographic cues are required; setting,
 * mood, time, and monster preferred traits are optional except when projected as atmosphere anchors. */
export function qualityOfEvidence(
  evidence: ArtworkMatchEvidence | null | undefined,
): ArtworkCandidateQuality {
  if (!evidence) return "none";
  if (
    evidence.missingPrimary.length ||
    evidence.missingDemographic.length ||
    evidence.genre === "neutral-fallback"
  )
    return "fallback";
  return evidence.coverage === "complete" ? "exact" : "partial";
}

function distinct(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function coverageOfEvidence(
  evidence: ArtworkMatchEvidence | null | undefined,
): ArtworkCoverage | null {
  if (!evidence) return null;
  const requiredMatched = distinct([
    ...evidence.matchedPrimary,
    ...evidence.matchedDemographic,
  ]);
  const requiredMissing = distinct([
    ...evidence.missingPrimary,
    ...evidence.missingDemographic,
  ]);
  const required = new Set([...requiredMatched, ...requiredMissing]);
  return {
    requiredMatched,
    requiredMissing,
    optionalMatched: distinct([
      ...(evidence.matchedPreferred ?? []),
      ...evidence.matchedSetting,
      ...evidence.matchedMood,
      ...evidence.matchedTime,
    ]).filter((cue) => !required.has(cue)),
    optionalMissing: distinct([
      ...(evidence.missingPreferred ?? []),
      ...evidence.missingSetting,
      ...evidence.missingMood,
      ...evidence.missingTime,
    ]).filter((cue) => !required.has(cue)),
  };
}

const broadPlace = new Set([
  "town",
  "village",
  "city",
  "interior",
  "exterior",
  "urban",
  "rural",
  "wilderness",
]);
function hasSubjectAnchor(input: ArtworkOutcomeInput): boolean {
  if (input.type === "monster")
    return input.primaryCues.some(
      (cue) =>
        (cue !== "creature" && isCreatureAnchor(cue)) ||
        (isOpenMonsterCue(cue) && classifyMonsterCue(cue) === "required"),
    );
  if (!input.unmapped) return input.primaryCues.length > 0;
  // A settlement or generic role may be context for an unresolved explicit
  // concept (e.g. an unknown building type or profession), not its identity.
  return input.primaryCues.some((cue) =>
    input.type === "npc"
      ? !isNpcGenericRoleCue(cue) && !isNpcAncestryCue(cue)
      : !broadPlace.has(cue),
  );
}

type Verdict = Pick<ArtworkAssessment, "outcome" | "reason">;

const sourceProblems = new Set<ArtworkSelectionReason>([
  "missing-source",
  "invalid-source",
  "invalid-association",
  "saved-asset-unavailable",
  "scene-priority",
]);

function nonAutomaticVerdict(input: ArtworkOutcomeInput): Verdict | null {
  const { reason, selection } = input;
  if (reason === "disabled" || reason === "dismissed")
    return { outcome: reason, reason };
  if (reason && sourceProblems.has(reason))
    return { outcome: "unavailable", reason };
  if (selection.source === "private" && selection.assetType === undefined)
    return {
      outcome: "private",
      reason: reason === "snapshot" ? "snapshot" : "vault-image",
    };
  if (selection.source === "override")
    return { outcome: "saved-override", reason: "saved-override" };
  return null;
}

function assessSelected(
  evidence: ArtworkMatchEvidence | null,
  type: ArtworkSubjectType,
): Verdict {
  const quality = qualityOfEvidence(evidence);
  if (quality === "none" || quality === "fallback") {
    return {
      outcome: "fallback",
      reason:
        evidence?.genre === "neutral-fallback"
          ? "neutral-genre"
          : "required-missing",
    };
  }
  if (
    quality === "exact" &&
    type === "npc" &&
    evidence &&
    hasUnrequestedNpcAncestry(evidence)
  ) {
    return { outcome: "partial", reason: "optional-missing" };
  }
  return {
    outcome: quality,
    reason: quality === "exact" ? "complete" : "optional-missing",
  };
}

function automaticUnavailable(input: ArtworkOutcomeInput): Verdict | null {
  if (input.catalogueStatus && input.catalogueStatus !== "ready")
    return { outcome: "unavailable", reason: "catalogue-unavailable" };
  if (input.genre === "unknown" || input.genre === "unsupported")
    return { outcome: "unavailable", reason: "unknown-genre" };
  return null;
}

function unresolvedVisualSubject(input: ArtworkOutcomeInput): boolean {
  return (
    (input.type === "atmosphere" || input.type === "monster") &&
    !!input.unmapped
  );
}

function unresolvedVerdict(input: ArtworkOutcomeInput): Verdict | null {
  if (unresolvedVisualSubject(input))
    return input.selection.source === "none"
      ? { outcome: "vocabulary-gap", reason: "unreviewed-vocabulary" }
      : { outcome: "fallback", reason: "unreviewed-vocabulary" };
  if (!hasSubjectAnchor(input))
    return input.unmapped
      ? { outcome: "vocabulary-gap", reason: "unreviewed-vocabulary" }
      : { outcome: "detection-failure", reason: "no-required-cues" };
  return null;
}

function assessAutomatic(input: ArtworkOutcomeInput): Verdict {
  const { selection } = input;
  if (selection.source !== "none" && selection.assetType !== input.type)
    return { outcome: "fallback", reason: "cross-type" };
  const unresolved = unresolvedVerdict(input);
  if (unresolved) return unresolved;
  if (selection.source === "none")
    return { outcome: "catalogue-gap", reason: "no-match" };
  return assessSelected(
    "evidence" in selection ? selection.evidence : null,
    input.type,
  );
}

export const ARTWORK_GAPS = [
  "none",
  "catalogue-gap",
  "vocabulary-gap",
  "detection-failure",
  "not-evaluable",
] as const;
export type ArtworkGap = (typeof ARTWORK_GAPS)[number];

function fallbackGap(input: ArtworkOutcomeInput): ArtworkGap {
  if (unresolvedVisualSubject(input)) return "vocabulary-gap";
  if (hasSubjectAnchor(input)) return "catalogue-gap";
  return input.unmapped ? "vocabulary-gap" : "detection-failure";
}

function gapFor(
  input: ArtworkOutcomeInput,
  outcome: ArtworkOutcome,
): ArtworkGap {
  switch (outcome) {
    case "exact":
    case "partial":
      return "none";
    case "catalogue-gap":
    case "vocabulary-gap":
    case "detection-failure":
      return outcome;
    case "fallback":
      return fallbackGap(input);
    default:
      return "not-evaluable";
  }
}

export function classifyArtworkOutcome(
  input: ArtworkOutcomeInput,
): ArtworkAssessment {
  const selection = input.selection;
  const verdict =
    nonAutomaticVerdict(input) ??
    automaticUnavailable(input) ??
    assessAutomatic(input);
  return {
    ...verdict,
    gap: gapFor(input, verdict.outcome),
    candidateQuality: qualityOfEvidence(input.candidateEvidence),
    selectionSource: selection.source,
    selectedAssetType: selection.assetType ?? null,
    displayStatus: input.displayStatus ?? "not-observed",
    coverage: coverageOfEvidence(
      "evidence" in selection && selection.assetType === input.type
        ? selection.evidence
        : null,
    ),
  };
}
