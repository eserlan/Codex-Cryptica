import {
  NpcVisualIdentityProvenanceSchema,
  NpcVisualIdentitySchema,
  type IntendedPortraitComposition,
} from "@codex/adventure-artwork-engine";
import type {
  ArtProposal,
  NpcVisualIdentity,
  NpcVisualIdentityProvenance,
  PortraitCompositionPlan,
} from "@codex/adventure-artwork-engine/curation";
import {
  AdminNpcVisualIdentityMetaSchema,
  type AdminNpcVisualIdentityMeta,
  type NpcIdentityCandidateInput,
} from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

/**
 * Session persistence and candidate-mapping helpers for NPC visual identity in
 * ArtworkStudio, kept outside the Svelte component to preserve Constitution XIV bounds.
 */

const IDENTITY_STORAGE_PREFIX = "codex-admin-studio-identity:";

export interface StoredStudioIdentity {
  readonly status: "ready" | "fallback";
  readonly identity: NpcVisualIdentity | null;
  readonly meta: AdminNpcVisualIdentityMeta;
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
): string {
  return `${IDENTITY_STORAGE_PREFIX}${proposalKey}:${compositionKey(composition)}`;
}

export function readStoredStudioIdentity(
  storage: StorageLike | null | undefined,
  proposalKey: string,
  composition: Required<IntendedPortraitComposition>,
): StoredStudioIdentity | null {
  if (!storage) return null;
  const raw = storage.getItem(identityStorageKey(proposalKey, composition));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      status?: unknown;
      identity?: unknown;
      meta?: unknown;
    };
    const meta = AdminNpcVisualIdentityMetaSchema.safeParse(parsed?.meta);
    if (!meta.success) return null;
    if (meta.data.source === "llm") {
      const identity = NpcVisualIdentitySchema.safeParse(parsed?.identity);
      if (!identity.success) return null;
      return { status: "ready", identity: identity.data, meta: meta.data };
    }
    return { status: "fallback", identity: null, meta: meta.data };
  } catch {
    return null;
  }
}

export function writeStoredStudioIdentity(
  storage: StorageLike | null | undefined,
  proposalKey: string,
  composition: Required<IntendedPortraitComposition>,
  value: StoredStudioIdentity,
): void {
  if (!storage) return;
  storage.setItem(
    identityStorageKey(proposalKey, composition),
    JSON.stringify(value),
  );
}

export function clearStoredStudioIdentity(
  storage: StorageLike | null | undefined,
  proposalKey: string,
  composition: Required<IntendedPortraitComposition>,
): void {
  if (!storage) return;
  storage.removeItem(identityStorageKey(proposalKey, composition));
}

/** Extracts ONLY controlled candidate cues and composition axes (zero vault/campaign/operator text). */
export function toNpcIdentityCandidate(
  proposal: Pick<
    ArtProposal,
    | "key"
    | "genre"
    | "archetype"
    | "requiredPrimary"
    | "requiredDemographic"
    | "optionalCues"
  >,
  composition: Required<IntendedPortraitComposition>,
  clauses?: PortraitCompositionPlan["clauses"] | null,
): NpcIdentityCandidateInput {
  return {
    proposal: {
      key: proposal.key,
      genre: proposal.genre,
      archetype: proposal.archetype,
      requiredPrimary: [...proposal.requiredPrimary],
      requiredDemographic: [...proposal.requiredDemographic],
      optionalCues: [...proposal.optionalCues],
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
            lightingMood: clauses.lightingMood?.trim() || null,
          },
        }
      : {}),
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
  readonly service: Pick<
    import("./artwork-curation.js").ArtworkCurationService,
    "enrichIdentity"
  >;
  readonly storage: StorageLike | null | undefined;
  readonly token: string;
  readonly proposal: Pick<
    ArtProposal,
    | "key"
    | "genre"
    | "archetype"
    | "requiredPrimary"
    | "requiredDemographic"
    | "optionalCues"
  >;
  readonly composition: Required<IntendedPortraitComposition>;
  readonly reviewer?: string;
  readonly forceRoll?: boolean;
  readonly previousSummary?: string;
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
    );
    if (cached) return cached;
  }
  const actor = options.reviewer?.trim();
  try {
    const res = await options.service.enrichIdentity(
      options.token,
      {
        ...toNpcIdentityCandidate(options.proposal, options.composition),
        ...(options.previousSummary
          ? { previousIdentitySummary: options.previousSummary }
          : {}),
        ...(actor ? { reviewer: actor } : {}),
      },
      options.signal,
    );
    if (options.signal.aborted) return null;
    const resolved: StoredStudioIdentity = {
      status: res.status,
      identity: res.identity,
      meta: res.meta,
    };
    writeStoredStudioIdentity(
      options.storage,
      options.proposal.key,
      options.composition,
      resolved,
    );
    return resolved;
  } catch {
    if (options.signal.aborted) return null;
    return {
      status: "fallback",
      identity: null,
      meta: {
        schemaVersion: 1,
        promptVersion: 1,
        source: "fallback",
        fallbackReason: "upstream-error",
      },
    };
  }
}
