import {
  isPortraitExpressionCue,
  type IntendedPortraitComposition,
  type IntendedPortraitIdentity,
  type NpcVisualIdentityProvenance,
  type ReviewedPortraitIdentity,
} from "@codex/adventure-artwork-engine";
import {
  toIntendedPortraitIdentity,
  type NpcVisualIdentity,
  type PortraitCompositionPlan,
  type PortraitProposalInput,
} from "@codex/adventure-artwork-engine/curation";
import {
  AdminNpcVisualIdentityMetaSchema,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  ProposalIdentityContextSchema,
  type AdminNpcVisualIdentityMeta,
  type ArtworkIdentityRequest,
  type NpcIdentityCandidateInput,
  type ProposalIdentityContextData,
} from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

export type StudioIdentityProposal = PortraitProposalInput & {
  readonly key: string;
};

/**
 * Session persistence, candidate-mapping, and review-default helpers for NPC
 * visual identity in ArtworkStudio, kept outside the Svelte component to
 * preserve Constitution XIV bounds.
 */

const IDENTITY_STORAGE_PREFIX = "codex-admin-studio-identity:";

export interface StoredStudioIdentity {
  readonly status: "ready" | "fallback";
  readonly prompt?: string | null;
  readonly identity: NpcVisualIdentity | null;
  readonly meta: AdminNpcVisualIdentityMeta;
}

function digestDjb2Hex(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = Math.imul(hash, 33) ^ value.charCodeAt(i);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

import {
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
} from "@codex/adventure-artwork-engine";

function identityContextDigest(
  identityContext: ProposalIdentityContextData | undefined,
): string {
  return identityContext
    ? digestDjb2Hex(JSON.stringify(identityContext))
    : "none";
}

function compositionKey(
  composition: Required<IntendedPortraitComposition>,
): string {
  return [
    composition.pose,
    composition.framing,
    composition.cameraAngle,
    composition.expression,
    composition.age,
    composition.physique,
    composition.genderPresentation,
    composition.lightingMood,
  ].join("|");
}

function identityStorageKey(
  proposalKey: string,
  composition: Required<IntendedPortraitComposition>,
  identityContext?: ProposalIdentityContextData,
): string {
  return `${IDENTITY_STORAGE_PREFIX}${proposalKey}:${compositionKey(composition)}:${identityContextDigest(identityContext)}`;
}

export function readStoredStudioIdentity(
  storage: StorageLike | null | undefined,
  proposalKey: string,
  composition: Required<IntendedPortraitComposition>,
  identityContext?: ProposalIdentityContextData,
): StoredStudioIdentity | null {
  if (!storage) return null;
  const raw = storage.getItem(
    identityStorageKey(proposalKey, composition, identityContext),
  );
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      status?: unknown;
      prompt?: unknown;
      identity?: unknown;
      meta?: unknown;
    };
    const meta = AdminNpcVisualIdentityMetaSchema.safeParse(parsed?.meta);
    if (!meta.success) return null;
    if (meta.data.source === "llm") {
      const identity = NpcVisualIdentitySchema.safeParse(parsed?.identity);
      if (!identity.success) return null;
      const storedPrompt =
        typeof parsed?.prompt === "string" && parsed.prompt.trim().length > 0
          ? parsed.prompt.trim()
          : null;
      if (meta.data.promptVersion >= 3 && !storedPrompt) {
        return null;
      }
      return {
        status: "ready",
        prompt: storedPrompt,
        identity: identity.data,
        meta: meta.data,
      };
    }
    return {
      status: "fallback",
      prompt: null,
      identity: null,
      meta: meta.data,
    };
  } catch {
    return null;
  }
}

export function writeStoredStudioIdentity(
  storage: StorageLike | null | undefined,
  proposalKey: string,
  composition: Required<IntendedPortraitComposition>,
  value: StoredStudioIdentity,
  identityContext?: ProposalIdentityContextData,
): void {
  if (!storage) return;
  storage.setItem(
    identityStorageKey(proposalKey, composition, identityContext),
    JSON.stringify(value),
  );
}

export function clearStoredStudioIdentity(
  storage: StorageLike | null | undefined,
  proposalKey: string,
  composition: Required<IntendedPortraitComposition>,
  identityContext?: ProposalIdentityContextData,
): void {
  if (!storage) return;
  storage.removeItem(
    identityStorageKey(proposalKey, composition, identityContext),
  );
}

/**
 * The optional cues without the expression, posture and hands: those have
 * their own clauses in the prompt, so they are not repeated as details.
 */
export function detailCues(
  proposal: Pick<StudioIdentityProposal, "optionalCues" | "bearingCues">,
): string[] {
  return proposal.optionalCues.filter(
    (cue) =>
      !isPortraitExpressionCue(cue) && !proposal.bearingCues?.includes(cue),
  );
}

/** Extracts ONLY controlled candidate cues, identityContext, and composition axes (zero vault/campaign/operator text). */
export function toNpcIdentityCandidate(
  proposal: Pick<
    StudioIdentityProposal,
    | "key"
    | "genre"
    | "archetype"
    | "requiredPrimary"
    | "requiredDemographic"
    | "optionalCues"
    | "bearingCues"
    | "identityContext"
  >,
  composition: Required<IntendedPortraitComposition>,
  clauses?: PortraitCompositionPlan["clauses"] | null,
): NpcIdentityCandidateInput {
  const validatedContext = proposal.identityContext
    ? ProposalIdentityContextSchema.safeParse(proposal.identityContext)
    : null;
  return {
    proposal: {
      key: proposal.key,
      genre: proposal.genre,
      archetype: proposal.archetype,
      requiredPrimary: [...proposal.requiredPrimary],
      requiredDemographic: [...proposal.requiredDemographic],
      optionalCues: detailCues(proposal),
      ...(validatedContext?.success
        ? { identityContext: validatedContext.data }
        : {}),
    },
    composition: { ...composition },
    ...(clauses?.pose &&
    clauses?.framing &&
    clauses?.cameraAngle &&
    clauses?.expression
      ? {
          clauses: {
            pose: clauses.pose,
            framing: clauses.framing,
            cameraAngle: clauses.cameraAngle,
            expression: clauses.expression,
            ...(clauses.age !== undefined ? { age: clauses.age } : {}),
            ...(clauses.physique !== undefined
              ? { physique: clauses.physique }
              : {}),
            ...(clauses.genderPresentation !== undefined
              ? { genderPresentation: clauses.genderPresentation }
              : {}),
            lightingMood: clauses.lightingMood?.trim() || null,
          },
        }
      : {}),
  };
}

export function toIntendedIdentityProvenance(
  identityContext: ProposalIdentityContextData | undefined,
): IntendedPortraitIdentity | undefined {
  return toIntendedPortraitIdentity(identityContext);
}

/** Builds pre-publish observable review metadata; never asserts nationality or ethnicity. */
export function defaultIdentityReview(
  identity: NpcVisualIdentity | null,
  composition: Required<IntendedPortraitComposition> | null,
  promptDirty: boolean,
  existing?: ReviewedPortraitIdentity | null,
): ReviewedPortraitIdentity {
  const apparentAge =
    existing?.visibleFeatures.apparentAge ??
    (identity?.apparentAge.slice(0, 60) || composition?.age);
  const presentation =
    existing?.visibleFeatures.presentation ??
    (identity?.presentation.slice(0, 60) || composition?.genderPresentation);
  return {
    schemaVersion: 1,
    reviewState:
      existing?.reviewState ?? (promptDirty ? "adjusted" : "approved"),
    visibleFeatures: {
      ...(apparentAge ? { apparentAge } : {}),
      ...(presentation ? { presentation } : {}),
      ...(existing?.visibleFeatures.complexion
        ? { complexion: existing.visibleFeatures.complexion }
        : {}),
      ...(existing?.visibleFeatures.hairColour
        ? { hairColour: existing.visibleFeatures.hairColour }
        : {}),
      ...(existing?.visibleFeatures.hairTexture
        ? { hairTexture: existing.visibleFeatures.hairTexture }
        : {}),
    },
    ...(existing?.notes ? { notes: existing.notes } : {}),
  };
}

export function toVisualIdentityProvenance(
  identity: NpcVisualIdentity | null,
  meta: AdminNpcVisualIdentityMeta | null,
): NpcVisualIdentityProvenance | undefined {
  if (!meta) return undefined;
  const candidate =
    meta.source === "llm"
      ? {
          schemaVersion: meta.schemaVersion,
          promptVersion: meta.promptVersion,
          source: meta.source,
          model: meta.model ?? "luna-fast",
          identity: identity ?? undefined,
        }
      : {
          schemaVersion: meta.schemaVersion,
          promptVersion: meta.promptVersion,
          source: meta.source,
          fallbackReason: meta.fallbackReason ?? "upstream-error",
        };
  const parsed = NpcVisualIdentityProvenanceSchema.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

export interface ResolveStudioIdentityOptions {
  readonly service: {
    enrichIdentity: (
      token: string,
      input: ArtworkIdentityRequest,
      signal?: AbortSignal,
      actor?: string,
    ) => Promise<{
      status: "ready" | "fallback";
      prompt?: string | null;
      identity: NpcVisualIdentity | null;
      meta: AdminNpcVisualIdentityMeta;
    }>;
  };
  readonly storage: StorageLike | null | undefined;
  readonly token: string;
  readonly proposal: StudioIdentityProposal;
  readonly composition: Required<IntendedPortraitComposition>;
  readonly clauses?: PortraitCompositionPlan["clauses"] | null;
  readonly reviewer?: string;
  readonly forceRoll?: boolean;
  readonly previousSummary?: string;
  readonly collectionSummary?: string;
  readonly preservedIdentity?: NpcVisualIdentity;
  readonly signal: AbortSignal;
}

export async function resolveStudioIdentity(
  options: ResolveStudioIdentityOptions,
): Promise<StoredStudioIdentity | null> {
  if (!options.forceRoll) {
    const cached = readStoredStudioIdentity(
      options.storage,
      options.proposal.key,
      options.composition,
      options.proposal.identityContext,
    );
    if (cached) return cached;
  }
  const actor = options.reviewer?.trim();
  try {
    const res = await options.service.enrichIdentity(
      options.token,
      {
        ...toNpcIdentityCandidate(
          options.proposal,
          options.composition,
          options.clauses,
        ),
        ...(options.previousSummary
          ? { previousIdentitySummary: options.previousSummary }
          : {}),
        ...(options.collectionSummary
          ? { collectionSummary: options.collectionSummary }
          : {}),
        ...(options.preservedIdentity
          ? { preservedIdentity: options.preservedIdentity }
          : {}),
        ...(actor ? { reviewer: actor } : {}),
      },
      options.signal,
    );
    if (options.signal.aborted) return null;
    const resolved: StoredStudioIdentity =
      res.status === "ready"
        ? {
            status: "ready",
            prompt: res.prompt ?? null,
            identity: res.identity,
            meta: res.meta,
          }
        : {
            status: "fallback",
            prompt: null,
            identity: null,
            meta: res.meta,
          };
    writeStoredStudioIdentity(
      options.storage,
      options.proposal.key,
      options.composition,
      resolved,
      options.proposal.identityContext,
    );
    return resolved;
  } catch {
    if (options.signal.aborted) return null;
    return {
      status: "fallback",
      prompt: null,
      identity: null,
      meta: {
        schemaVersion: NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
        promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
        source: "fallback",
        fallbackReason: "upstream-error",
      },
    };
  }
}

export async function resolveStudioCompositionVariation(
  options: Omit<
    ResolveStudioIdentityOptions,
    "forceRoll" | "previousSummary"
  > & {
    readonly preservedIdentity: NpcVisualIdentity;
  },
): Promise<StoredStudioIdentity | null> {
  return resolveStudioIdentity({
    ...options,
    forceRoll: true,
    preservedIdentity: options.preservedIdentity,
  });
}
