import type { ArtworkAsset } from "./catalogue";
import {
  matchArtworkWithEvidence,
  type ArtworkCues,
  type ArtworkMatchEvidence,
} from "./matching";

/** A local, player-visible projection. The subject ID is never a telemetry field. */
export interface ArtworkSubjectCues extends ArtworkCues {
  subject: { kind: "entity" | "person" | "place"; id: string };
}

export type ArtworkSelectionReason =
  | "catalogue"
  | "saved-automatic"
  | "saved-override"
  | "vault-image"
  | "snapshot"
  | "no-match"
  | "insufficient-cues"
  | "scene-priority"
  | "disabled"
  | "dismissed"
  | "missing-source"
  | "invalid-source"
  | "invalid-association"
  | "saved-asset-unavailable";

export interface ArtworkDecision<T> {
  selection: T | null;
  reason: ArtworkSelectionReason;
}

export interface ArtworkSubjectResolution<T> extends ArtworkDecision<T> {
  projection: ArtworkSubjectCues;
  subjectKey: string;
  /** Best catalogue candidate, even when the effective choice differs. */
  candidate: ArtworkAsset | null;
  candidateEvidence: ArtworkMatchEvidence | null;
}

/** Selection is a local intent, not evidence that the image loaded. */
export function resolveSubjectArtwork<T>(
  projection: ArtworkSubjectCues,
  catalogue: readonly ArtworkAsset[],
  decide: (
    candidate: ArtworkAsset | null,
    subjectKey: string,
  ) => ArtworkDecision<T>,
): ArtworkSubjectResolution<T> {
  const subjectKey = `${projection.subject.kind}:${projection.subject.id}`;
  const match = matchArtworkWithEvidence(catalogue, projection);
  const candidate = match?.asset ?? null;
  const decision = decide(candidate, subjectKey);
  return {
    projection,
    subjectKey,
    candidate,
    candidateEvidence: match?.evidence ?? null,
    ...decision,
    reason:
      decision.reason === "no-match" && !projection.primaryCues.length
        ? "insufficient-cues"
        : decision.reason,
  };
}

/** Operational abstentions are not catalogue gaps. */
export function isArtworkDemandOutcome(
  reason: ArtworkSelectionReason,
): boolean {
  return (
    reason === "no-match" ||
    reason === "catalogue" ||
    reason === "saved-automatic" ||
    reason === "saved-override" ||
    reason === "vault-image" ||
    reason === "snapshot"
  );
}
