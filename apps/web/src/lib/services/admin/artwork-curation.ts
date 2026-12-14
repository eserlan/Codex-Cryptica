import {
  isMoodCue,
  isNpcFeatureCue,
  isSettingCue,
  isTimeCue,
  parseCatalogue,
  type ArtworkAsset,
  type CandidateSource,
  type IntendedPortraitComposition,
  type NpcVisualIdentityProvenance,
} from "@codex/adventure-artwork-engine";
import {
  assembleNpcPortraitPrompt,
  buildNpcSubjectText,
  curationIdentity,
  type ArtProposal,
  type CurationReviewState,
  type DemandOpportunity,
  type NpcVisualIdentity,
  type PortraitCompositionPlan,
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

/**
 * Operator artwork curation (docs/plans/admin-world-console.mini-spec.md and
 * docs/plans/admin-artwork-curation.mini-spec.md): the client for
 * `/api/admin/artwork/*` plus the pure helpers the studio needs — the house
 * prompt, the next free catalogue id and the catalogue entry the studio adds
 * to the vocabulary draft.
 */

export type ArtworkQuality = "medium" | "high";

export interface PublishedVariant {
  key: string;
  url: string;
  sha256: string;
  bytes: number;
  width: number;
  height: number;
  existed: boolean;
}

const ARTWORK_MODEL = "gpt-image-2";
/** Exceeds the Worker's 85 s upstream timeout so Worker 504 JSON wins normally, while bounding stalled fetches below Cloudflare's ~100 s cut-off. */
export const GENERATE_CLIENT_TIMEOUT_MS = 95_000;
/** Exceeds the Worker's 30 s identity timeout so Worker 200 fallback JSON wins cleanly. */
export const IDENTITY_CLIENT_TIMEOUT_MS = 35_000;

const ID_PREFIX: Record<ArtProposal["type"], string> = {
  npc: "npc",
  location: "loc",
  scene: "scene",
  atmosphere: "atmo",
  monster: "monster",
};

export function orientationFor(type: ArtProposal["type"]): ArtworkOrientation {
  return type === "npc" || type === "monster" ? "portrait" : "landscape";
}

/** The subject line: required facets first, then the common context. */
function proposalSubject(proposal: ArtProposal): string {
  return buildNpcSubjectText(proposal);
}

/** Concise default alt text seeded from the proposal; the operator can edit it freely. */
export function suggestedAlt(proposal: ArtProposal): string {
  const subject = proposalSubject(proposal).trim();
  const genre = proposal.genre.replaceAll("-", " ").trim();
  if (!subject) return "";
  const prefix =
    orientationFor(proposal.type) === "portrait" ? "Portrait of" : "Scene of";
  const body = genre ? `${genre} ${subject}` : subject;
  return `${prefix} ${body}.`;
}

export interface HousePromptOptions {
  readonly catalogue?: readonly ArtworkAsset[];
  readonly variantIndex?: number;
  readonly seed?: string;
  readonly identity?: NpcVisualIdentity | null;
  readonly composition?: Required<IntendedPortraitComposition>;
}

/** Plans an NPC house prompt together with its intended 8-axis composition and optional visual identity. */
export function planNpcHousePrompt(
  proposal: ArtProposal,
  options: HousePromptOptions = {},
): { prompt: string; plan: PortraitCompositionPlan } {
  return assembleNpcPortraitPrompt(
    proposal,
    proposalSubject(proposal),
    options,
  );
}

/** The house prompt format from `.agent/skills/adventure-artwork/SKILL.md`. */
export function housePrompt(
  proposal: ArtProposal,
  options: HousePromptOptions = {},
): string {
  if (proposal.type === "npc") {
    return planNpcHousePrompt(proposal, options).prompt;
  }
  const palette = `cohesive ${proposal.genre.replaceAll("-", " ")} palette`;
  const tail = `Atmospheric lighting, ${palette}. No text, watermarks, borders or UI.`;
  if (proposal.type === "monster") {
    return `Painterly tabletop RPG creature illustration, vertical 3:4 portrait, clear full-body silhouette: ${proposalSubject(proposal)}. ${tail}`;
  }
  return `Painterly tabletop RPG environment illustration, wide 16:9 scene: ${proposalSubject(proposal)}. ${tail}`;
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** `<prefix>-<genre>-<archetype>-NN`, the first number not already taken. */
export function nextFreeId(
  proposal: Pick<ArtProposal, "type" | "genre" | "archetype">,
  existingIds: ReadonlySet<string>,
): string {
  const base = [
    ID_PREFIX[proposal.type],
    slug(proposal.genre),
    slug(proposal.archetype) || "artwork",
  ].join("-");
  for (let n = 1; n < 100; n++) {
    const id = `${base}-${String(n).padStart(2, "0")}`;
    if (!existingIds.has(id)) return id;
  }
  throw new Error("No free artwork id");
}

export interface CatalogueEntryInput {
  proposal: ArtProposal;
  id: string;
  alt: string;
  prompt: string;
  model?: string;
  intendedComposition?: IntendedPortraitComposition;
  visualIdentity?: NpcVisualIdentityProvenance;
  date: string;
  preview: PublishedVariant;
  display: PublishedVariant;
  vocabulary?: ArtworkVocabulary;
}

const variantOf = (published: PublishedVariant) => ({
  url: published.url,
  mime: "image/webp" as const,
  width: published.width,
  height: published.height,
  bytes: published.bytes,
  sha256: published.sha256,
});

/** The catalogue entry for a published image, as the next release will carry it. */
export function catalogueEntry(input: CatalogueEntryInput): ArtworkAsset {
  const build = (): ArtworkAsset => {
    const { proposal } = input;
    const optional = proposal.optionalCues;
    const featureCues =
      proposal.type === "npc"
        ? [...new Set(optional.filter(isNpcFeatureCue))].slice(0, 4)
        : [];
    const intendedComposition =
      proposal.type === "npc" ? input.intendedComposition : undefined;
    const visualIdentity =
      proposal.type === "npc" ? input.visualIdentity : undefined;
    const model =
      typeof input.model === "string" && input.model.trim()
        ? input.model.trim()
        : ARTWORK_MODEL;
    return {
      id: input.id,
      version: 1,
      type: proposal.type,
      genres: [proposal.genre],
      primaryCues: [...proposal.requiredPrimary],
      ...(proposal.type === "npc"
        ? { demographicCues: [...proposal.requiredDemographic] }
        : {}),
      ...(featureCues.length ? { featureCues } : {}),
      settingCues: optional.filter(isSettingCue),
      moodCues: optional.filter(isMoodCue),
      timeCues: optional.filter(isTimeCue),
      excludes: [],
      alt: input.alt.trim(),
      variants: {
        preview: variantOf(input.preview),
        display: variantOf(input.display),
      },
      origin: "team-generated-ai",
      provenance: {
        tool: "OpenAI image generation",
        model,
        generatedAt: input.date,
        prompt: input.prompt,
        creator: "Codex Cryptica Team",
        distributionBasis: "First-party team-generated artwork",
        referencePermissions: "None required",
        attribution: "Codex Cryptica Team (AI-assisted)",
        ...(intendedComposition ? { intendedComposition } : {}),
        ...(visualIdentity ? { visualIdentity } : {}),
      },
      review: {
        status: "approved",
        reviewer: "Codex Cryptica Team",
        date: input.date,
        notes: "Reviewed in the admin artwork console.",
      },
    };
  };
  return input.vocabulary
    ? withArtworkVocabulary(input.vocabulary, build)
    : build();
}

/**
 * Validates the entry the way the app will: inside the whole catalogue, so a
 * clashing id or a full catalogue shows up before the Worker is asked.
 */
export function checkCatalogueEntry(
  entry: ArtworkAsset,
  catalogue: readonly ArtworkAsset[],
  vocabulary?: ArtworkVocabulary,
): string | null {
  try {
    const validate = () => parseCatalogue([...catalogue, entry]);
    if (vocabulary) withArtworkVocabulary(vocabulary, validate);
    else validate();
    return null;
  } catch (cause) {
    const issues = (cause as { issues?: { message: string }[] }).issues;
    if (issues?.length) {
      return [...new Set(issues.map((issue) => issue.message))].join("; ");
    }
    return cause instanceof Error ? cause.message : "Invalid catalogue entry";
  }
}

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
    if (options.environment && options.environment !== "all") {
      params.set("environment", options.environment);
    }
    if (options.requestedGenre && options.requestedGenre !== "all") {
      params.set("requestedGenre", options.requestedGenre);
    }
    if (options.facet && options.facet !== "all") {
      params.set("facet", options.facet);
    }
    if (options.outcomeBucket && options.outcomeBucket !== "all") {
      params.set("outcomeBucket", options.outcomeBucket);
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
