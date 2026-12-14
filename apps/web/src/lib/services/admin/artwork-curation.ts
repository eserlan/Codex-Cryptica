import type { CandidateSource } from "@codex/adventure-artwork-engine";
import {
  curationIdentity,
  type ArtProposal,
  type CurationReviewState,
  type DemandOpportunity,
  type NpcVisualIdentity,
} from "@codex/adventure-artwork-engine/curation";
import {
  isDemandGenre,
  isDemandType,
  type ArtworkDemandGenre,
} from "@codex/adventure-artwork-engine/demand";
import type {
  IdentityDemandExport,
  IdentityDemandFacet,
  IdentityDemandOutcomeBucket,
} from "@codex/adventure-artwork-engine/demand-identity";
import {
  withArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import {
  normalizeAdminActor,
  type AdminNpcVisualIdentityMeta,
  type ArtworkIdentityRequest,
  type ArtworkOrientation,
  type ArtworkVariantName,
  type NpcIdentityCandidateInput,
} from "schema";
import { AdminConsoleService, type Audited } from "./admin-console";
import type { PublishedVariant } from "./artwork-studio-catalogue";

export {
  catalogueEntry,
  checkCatalogueEntry,
  housePrompt,
  nextFreeId,
  orientationFor,
  planNpcHousePrompt,
  suggestedAlt,
  type PublishedVariant,
} from "./artwork-studio-catalogue";

/**
 * Operator artwork curation (docs/plans/admin-world-console.mini-spec.md and
 * docs/plans/admin-artwork-curation.mini-spec.md): the client for
 * `/api/admin/artwork/*` plus the pure helpers the studio needs — the house
 * prompt, the next free catalogue id and the catalogue entry the studio adds
 * to the vocabulary draft.
 */

export type ArtworkQuality = "medium" | "high";

/** Exceeds the Worker's 85 s upstream timeout so Worker 504 JSON wins normally, while bounding stalled fetches below Cloudflare's ~100 s cut-off. */
export const GENERATE_CLIENT_TIMEOUT_MS = 95_000;
/** Exceeds the Worker's 30 s identity timeout so Worker 200 fallback JSON wins cleanly. */
export const IDENTITY_CLIENT_TIMEOUT_MS = 35_000;

export function base64ToBlob(base64: string, type = "image/png"): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * Converts an unmet priority row into an `ArtProposal` for `ArtworkStudio`,
 * returning `null` when the row lacks an actionable identity or subject.
 */
export function opportunityToProposal(
  opportunity: DemandOpportunity,
  vocabulary?: ArtworkVocabulary,
): ArtProposal | null {
  if (
    !Number.isFinite(opportunity.unmetObservations) ||
    opportunity.unmetObservations <= 0
  ) {
    return null;
  }
  if (!isDemandType(opportunity.type)) return null;
  const genre = isDemandGenre(opportunity.requestedGenre)
    ? opportunity.requestedGenre
    : isDemandGenre(opportunity.genre)
      ? opportunity.genre
      : null;
  if (!genre) return null;

  const type = opportunity.type;
  const resolve = () => curationIdentity(type, opportunity.cues, []);
  const identity = vocabulary
    ? withArtworkVocabulary(vocabulary, resolve)
    : resolve();
  if (!identity) return null;

  const canonicalKey = [
    type,
    genre,
    identity.archetype,
    identity.requiredPrimary.join("+"),
    identity.requiredDemographic.join("+") || "any",
  ].join(":");
  const key = (opportunity.key.trim() || canonicalKey).slice(0, 512);
  const existingArchetypeAssetIds = opportunity.candidateId
    ? [opportunity.candidateId]
    : [];

  return {
    key,
    type,
    genre,
    archetype: identity.archetype,
    action: existingArchetypeAssetIds.length ? "vary" : "generate",
    review: "approved",
    unmetObservations: opportunity.unmetObservations,
    coverableObservations: opportunity.unmetObservations,
    remainingObservations: 0,
    distinctSignatures: 1,
    lastSeenAt: null,
    requiredPrimary: identity.requiredPrimary,
    requiredDemographic: identity.requiredDemographic,
    optionalCues: identity.optionalCues,
    evidenceSignatures: [],
    existingArchetypeAssetIds,
    variantSearchLimited: false,
    brief: null,
  };
}

export {
  loadVocabularyTarget,
  resolveVocabularyTarget,
} from "./artwork-vocabulary-target";

/** Server totals over every stored row, before the export bound. */
export interface ArtworkDemandTotals {
  generated: number;
  encountered: number;
  unknown: number;
  attributed: number;
  /** Attributed image loads/failures, outside the demand counts. Absent from older Workers. */
  delivered?: number;
}

export type CandidateView = "open" | "ignored" | "added";
export type CandidateEnvironment = "all" | "production" | "staging";
export type CandidateSourceFilter = "all" | "structured" | CandidateSource;
export type CandidateDecision = "ignored" | "added" | null;

export interface CandidateWord {
  word: string;
  source?: CandidateSource;
  runs: number;
  days: number;
  firstSeenDay: string;
  lastSeenDay: string;
  decision: CandidateDecision;
  slices: {
    type: string;
    genre: string;
    environment: string;
    source?: CandidateSource;
    runs: number;
  }[];
}

export interface CandidateWordsResponse {
  threshold: { minRuns: number; minDays: number };
  structuredThreshold?: { minRuns: number; minDays: number };
  retentionDays: number;
  items: CandidateWord[];
  truncated: boolean;
}

function actorHeaders(actor?: string): Record<string, string> | undefined {
  const normalized = normalizeAdminActor(actor);
  return normalized ? { "X-Admin-Actor": normalized } : undefined;
}

export class ArtworkCurationService extends AdminConsoleService {
  candidates(
    token: string,
    options: {
      view: CandidateView;
      environment: CandidateEnvironment;
      source?: CandidateSourceFilter;
    },
  ) {
    const params = new URLSearchParams({
      view: options.view,
      environment: options.environment,
    });
    if (options.source && options.source !== "all") {
      params.set("source", options.source);
    }
    return this.call<CandidateWordsResponse>(
      `/api/admin/artwork/candidates?${params.toString()}`,
      token,
    );
  }

  decideCandidate(token: string, word: string, decision: CandidateDecision) {
    return this.call<{ word: string; decision: CandidateDecision } & Audited>(
      "/api/admin/artwork/candidates/decision",
      token,
      { method: "PUT", body: { word, decision } },
    );
  }

  demand(token: string) {
    return this.call<{
      items: unknown[];
      truncated: boolean;
      unmetTruncated?: boolean;
      totals?: ArtworkDemandTotals;
      identityDemand?: IdentityDemandExport;
    }>("/api/admin/artwork/demand", token);
  }

  identityDemand(
    token: string,
    options: {
      environment?: "all" | "production" | "staging";
      requestedGenre?: "all" | ArtworkDemandGenre;
      facet?: "all" | IdentityDemandFacet;
      outcomeBucket?: "all" | IdentityDemandOutcomeBucket;
    } = {},
  ) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) {
      if (value && value !== "all") params.set(key, value);
    }
    const query = params.toString();
    return this.call<IdentityDemandExport>(
      `/api/admin/artwork/demand/identity${query ? `?${query}` : ""}`,
      token,
    );
  }

  reviews(token: string) {
    return this.call<{
      reviews: Record<string, CurationReviewState>;
      damaged?: true;
    }>("/api/admin/artwork/reviews", token);
  }

  saveReviews(
    token: string,
    reviews: Record<string, CurationReviewState>,
    baseReviews: Record<string, CurationReviewState> = {},
  ) {
    return this.call<{ reviews: Record<string, CurationReviewState> }>(
      "/api/admin/artwork/reviews",
      token,
      { method: "PUT", body: { reviews, baseReviews } },
    );
  }

  enrichIdentity(
    token: string,
    input: ArtworkIdentityRequest,
    signal?: AbortSignal,
    actor?: string,
  ) {
    const headers = actorHeaders(actor ?? input.reviewer);
    return this.call<
      {
        status: "ready" | "fallback";
        identity: NpcVisualIdentity | null;
        meta: AdminNpcVisualIdentityMeta;
      } & Audited
    >("/api/admin/artwork/identity", token, {
      method: "POST",
      body: input,
      ...(headers ? { headers } : {}),
      signal,
      timeoutMs: IDENTITY_CLIENT_TIMEOUT_MS,
    });
  }

  generate(
    token: string,
    input: {
      prompt: string;
      orientation: ArtworkOrientation;
      quality: ArtworkQuality;
      proposalKey: string;
      reviewer?: string;
      npcCandidate?: NpcIdentityCandidateInput;
      visualIdentity?: NpcVisualIdentity;
      visualIdentityMeta?: AdminNpcVisualIdentityMeta;
    },
    signal?: AbortSignal,
    actor?: string,
  ) {
    const headers = actorHeaders(actor ?? input.reviewer);
    return this.call<
      {
        image: string;
        model?: string;
        visualIdentity?: NpcVisualIdentity | null;
        identityMeta?: AdminNpcVisualIdentityMeta;
        prompt?: string;
      } & Audited
    >("/api/admin/artwork/generate", token, {
      method: "POST",
      body: input,
      ...(headers ? { headers } : {}),
      signal,
      timeoutMs: GENERATE_CLIENT_TIMEOUT_MS,
    });
  }

  upload(
    token: string,
    id: string,
    variant: ArtworkVariantName,
    blob: Blob,
    actor?: string,
  ) {
    const headers = actorHeaders(actor);
    return this.call<PublishedVariant & Audited>(
      `/api/admin/artwork/assets/${encodeURIComponent(id)}/${variant}`,
      token,
      { method: "PUT", raw: blob, ...(headers ? { headers } : {}) },
    );
  }
}
