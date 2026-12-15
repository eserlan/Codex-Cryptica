import type {
  IntendedPortraitComposition,
  IntendedPortraitIdentity,
  NpcVisualIdentityProvenance,
  ReviewedPortraitIdentity,
} from "@codex/adventure-artwork-engine";
import {
  buildPortraitCollectionSummary,
  type NpcVisualIdentity,
  type PortraitCompositionChip,
  type PortraitCompositionPlan,
} from "@codex/adventure-artwork-engine/curation";
import type { OpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
import {
  normalizeAdminActor,
  type AdminNpcVisualIdentityMeta,
  type ArtworkIdentityRequest,
  type ArtworkOrientation,
  type ArtworkVariantName,
  type NpcIdentityCandidateInput,
} from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import { AdminConsoleService, type Audited } from "./admin-console";
import type { ArtworkCatalogueService } from "./artwork-catalogue";
import type { ArtworkGapsService } from "./artwork-gaps";
import {
  clearStoredStudioIdentity,
  defaultIdentityReview,
  toIntendedIdentityProvenance,
  toNpcIdentityCandidate,
  toVisualIdentityProvenance,
  writeStoredStudioIdentity,
} from "./artwork-studio-identity";
import {
  buildStudioCatalogueAsset,
  checkStudioAsset,
  orientationFor,
  studioSeedToProposal,
  type PublishedVariant,
  type StudioSeed,
} from "./artwork-studio-seed";
import { encodeVariants, type EncodedVariant } from "./webp-variants";

export * from "./artwork-studio-seed";

export type ArtworkQuality = "medium" | "high";

const GENERATE_CLIENT_TIMEOUT_MS = 95_000;
const IDENTITY_CLIENT_TIMEOUT_MS = 35_000;
const REVIEWER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 .'-]{0,63}$/;
const REVIEWER_KEY = "codex-admin-reviewer-name";

export interface StudioGeneratedMeta {
  readonly prompt: string;
  readonly model: string | null;
  readonly composition: Required<IntendedPortraitComposition> | null;
  readonly chips: readonly PortraitCompositionChip[] | null;
  readonly visualIdentity: NpcVisualIdentityProvenance | null;
  readonly intendedIdentity: IntendedPortraitIdentity | null;
}

export interface StudioGenerationOutcome {
  readonly auditFailed: boolean;
  readonly resolvedIdentity?: {
    readonly identity: NpcVisualIdentity | null;
    readonly meta: AdminNpcVisualIdentityMeta;
    readonly status: "ready" | "fallback";
  };
  readonly defaultReview: ReviewedPortraitIdentity | null;
  readonly updatedPrompt?: string;
  readonly sourceUrl: string;
  readonly variants: Record<ArtworkVariantName, EncodedVariant>;
  readonly variantUrls: Record<ArtworkVariantName, string> | null;
  readonly meta: StudioGeneratedMeta;
}

export interface ObjectUrlTracker {
  track(blob: Blob): string | null;
  revokeAll(): void;
}

export function createObjectUrlTracker(
  isDisposed: () => boolean,
): ObjectUrlTracker {
  let urls: string[] = [];
  return {
    track(blob: Blob): string | null {
      const url = URL.createObjectURL(blob);
      if (isDisposed()) {
        URL.revokeObjectURL(url);
        return null;
      }
      urls.push(url);
      return url;
    },
    revokeAll(): void {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls = [];
    },
  };
}

const isReviewerName = (value: string): boolean =>
  REVIEWER_PATTERN.test(value.trim());

export function readReviewerName(storage: StorageLike | null): string {
  try {
    return storage?.getItem(REVIEWER_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveReviewerName(
  storage: StorageLike | null,
  value: string,
): boolean {
  const name = value.trim();
  if (!isReviewerName(name)) return false;
  try {
    storage?.setItem(REVIEWER_KEY, name);
  } catch {
    // Private browsing: name still works for this session.
  }
  return true;
}

function base64ToBlob(base64: string, type = "image/png"): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

function actorHeaders(actor?: string): Record<string, string> | undefined {
  const normalized = normalizeAdminActor(actor);
  return normalized ? { "X-Admin-Actor": normalized } : undefined;
}

export class ArtworkStudioService extends AdminConsoleService {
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
        prompt: string | null;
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
      promptEdited?: boolean;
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

  uploadVariant(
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

export function validateStudioDraftForPublish(opts: {
  readonly seed: StudioSeed;
  readonly id: string;
  readonly alt: string;
  readonly variants: Record<ArtworkVariantName, EncodedVariant>;
  readonly meta: StudioGeneratedMeta;
  readonly identityReview: ReviewedPortraitIdentity | null;
  readonly crop?: { x: number; y: number };
  readonly reviewer: string;
  readonly existingIds: ReadonlySet<string>;
}): string | null {
  const placeholder = (
    name: ArtworkVariantName,
    v: EncodedVariant,
  ): PublishedVariant => ({
    key: `adventure-artwork/${opts.id}-${name}-000000000000.webp`,
    url: `https://assets.codexcryptica.com/adventure-artwork/${opts.id}-${name}-000000000000.webp`,
    sha256: "0".repeat(64),
    bytes: v.bytes,
    width: v.width,
    height: v.height,
    existed: false,
  });
  return checkStudioAsset(
    buildStudioCatalogueAsset({
      seed: opts.seed,
      id: opts.id,
      alt: opts.alt,
      prompt: opts.meta.prompt,
      model: opts.meta.model,
      reviewer: opts.reviewer,
      date: new Date().toISOString().slice(0, 10),
      preview: placeholder("preview", opts.variants.preview),
      display: placeholder("display", opts.variants.display),
      crop: opts.crop,
      intendedComposition: opts.meta.composition,
      visualIdentity: opts.meta.visualIdentity,
      identityReview: opts.identityReview,
    }),
    opts.existingIds,
  );
}

export interface ExecuteStudioGenerationOptions {
  readonly service: Pick<ArtworkStudioService, "generate">;
  readonly storage: StorageLike | null | undefined;
  readonly tracker: ObjectUrlTracker;
  readonly isDisposed: () => boolean;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly catalogue?: readonly OpenCatalogueAsset[];
  readonly quality: ArtworkQuality;
  readonly reviewer: string;
  readonly prompt: string;
  readonly promptDirty: boolean;
  readonly composition: Required<IntendedPortraitComposition> | null;
  readonly chips: readonly PortraitCompositionChip[] | null;
  readonly identity: NpcVisualIdentity | null;
  readonly identityMeta: AdminNpcVisualIdentityMeta | null;
  readonly planClauses?: PortraitCompositionPlan["clauses"] | null;
  readonly signal: AbortSignal;
}

function syncGeneratedIdentity(
  opts: ExecuteStudioGenerationOptions,
  identity: NpcVisualIdentity | null | undefined,
  meta: AdminNpcVisualIdentityMeta | undefined,
  prompt: string | null | undefined,
): StudioGenerationOutcome["resolvedIdentity"] {
  if (!opts.composition || !meta) return undefined;
  const nextIdentity = identity ?? null;
  const status = meta.source === "llm" ? "ready" : "fallback";
  writeStoredStudioIdentity(
    opts.storage,
    opts.seed.key,
    opts.composition,
    {
      status,
      prompt: status === "ready" ? (prompt ?? null) : null,
      identity: nextIdentity,
      meta,
    },
    opts.seed.identityContext,
  );
  return { identity: nextIdentity, meta, status };
}

function buildGeneratedMeta(
  opts: ExecuteStudioGenerationOptions,
  sentPrompt: string,
  model: string | undefined,
  identity: NpcVisualIdentity | null | undefined,
  identityMeta: AdminNpcVisualIdentityMeta | null | undefined,
): StudioGeneratedMeta {
  return {
    prompt: sentPrompt,
    model: typeof model === "string" ? model.trim() || null : null,
    composition: opts.composition,
    chips: opts.chips,
    visualIdentity:
      toVisualIdentityProvenance(identity ?? null, identityMeta ?? null) ??
      null,
    intendedIdentity:
      opts.seed.type === "npc"
        ? (toIntendedIdentityProvenance(opts.seed.identityContext) ?? null)
        : null,
  };
}

function canAttachStudioNpcCandidate(
  opts: ExecuteStudioGenerationOptions,
): boolean {
  if (opts.seed.type !== "npc" || !opts.composition) return false;
  if (opts.identityMeta?.source === "fallback") return false;
  return Boolean(opts.identity) || !opts.promptDirty;
}

function buildStudioNpcCandidate(
  opts: ExecuteStudioGenerationOptions,
): NpcIdentityCandidateInput | undefined {
  if (!opts.composition || !canAttachStudioNpcCandidate(opts)) return undefined;
  const proposal = studioSeedToProposal(opts.seed);
  const collectionSummary = opts.identity
    ? undefined
    : buildPortraitCollectionSummary(opts.catalogue ?? [], proposal);
  return {
    ...toNpcIdentityCandidate(proposal, opts.composition, opts.planClauses),
    ...(collectionSummary ? { collectionSummary } : {}),
  };
}

function buildStudioGeneratePayload(opts: ExecuteStudioGenerationOptions) {
  const npcCandidate = buildStudioNpcCandidate(opts);
  const actor = opts.reviewer.trim();
  return {
    prompt: opts.prompt.trim(),
    ...(opts.promptDirty ? { promptEdited: true } : {}),
    orientation: orientationFor(opts.seed.type),
    quality: opts.quality,
    proposalKey: opts.seed.key,
    ...(actor ? { reviewer: actor } : {}),
    ...(npcCandidate ? { npcCandidate } : {}),
    ...(opts.identity ? { visualIdentity: opts.identity } : {}),
    ...(opts.identityMeta ? { visualIdentityMeta: opts.identityMeta } : {}),
  };
}

export async function executeStudioGeneration(
  opts: ExecuteStudioGenerationOptions,
): Promise<StudioGenerationOutcome | null> {
  const result = await opts.service.generate(
    opts.token,
    buildStudioGeneratePayload(opts),
    opts.signal,
  );
  if (opts.isDisposed()) return null;

  const source = base64ToBlob(result.image);
  const sourceUrl = opts.tracker.track(source);
  if (!sourceUrl) return null;
  const variants = await encodeVariants(source, orientationFor(opts.seed.type));
  if (opts.isDisposed()) return null;

  const updatedPrompt =
    result.prompt && !opts.promptDirty ? result.prompt : undefined;
  const sentPrompt = updatedPrompt ?? opts.prompt.trim();
  const effectiveIdentity = result.visualIdentity ?? opts.identity;
  const effectiveMeta = result.identityMeta ?? opts.identityMeta;
  const previewUrl = opts.tracker.track(variants.preview.blob);
  const displayUrl = opts.tracker.track(variants.display.blob);

  return {
    auditFailed: Boolean(result.auditFailed),
    resolvedIdentity: syncGeneratedIdentity(
      opts,
      result.visualIdentity,
      result.identityMeta,
      result.prompt ?? sentPrompt,
    ),
    defaultReview:
      opts.seed.type === "npc"
        ? defaultIdentityReview(
            effectiveIdentity ?? null,
            opts.composition,
            opts.promptDirty,
          )
        : null,
    updatedPrompt,
    sourceUrl,
    variants,
    variantUrls:
      previewUrl && displayUrl
        ? { preview: previewUrl, display: displayUrl }
        : null,
    meta: buildGeneratedMeta(
      opts,
      sentPrompt,
      result.model,
      effectiveIdentity,
      effectiveMeta,
    ),
  };
}

export interface PublishToCatalogueOptions {
  readonly studioService: Pick<ArtworkStudioService, "uploadVariant">;
  readonly catalogueService: Pick<ArtworkCatalogueService, "save">;
  readonly gapsService?: Pick<ArtworkGapsService, "setStatus">;
  readonly identityStorage?: StorageLike | null;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly id: string;
  readonly alt: string;
  readonly variants: Record<ArtworkVariantName, EncodedVariant>;
  readonly meta: StudioGeneratedMeta;
  readonly identityReview: ReviewedPortraitIdentity | null;
  readonly crop?: { x: number; y: number };
  readonly reviewer: string;
  readonly date?: string;
}

export async function publishStudioToCatalogue(
  opts: PublishToCatalogueOptions,
) {
  const actor = opts.reviewer.trim() || "Codex Cryptica Team";
  const [preview, display] = await Promise.all([
    opts.studioService.uploadVariant(
      opts.token,
      opts.id,
      "preview",
      opts.variants.preview.blob,
      actor,
    ),
    opts.studioService.uploadVariant(
      opts.token,
      opts.id,
      "display",
      opts.variants.display.blob,
      actor,
    ),
  ]);
  const asset = buildStudioCatalogueAsset({
    seed: opts.seed,
    id: opts.id,
    alt: opts.alt,
    prompt: opts.meta.prompt,
    model: opts.meta.model,
    reviewer: actor,
    date: opts.date ?? new Date().toISOString().slice(0, 10),
    preview,
    display,
    ...(opts.crop ? { crop: opts.crop } : {}),
    intendedComposition: opts.meta.composition,
    visualIdentity: opts.meta.visualIdentity,
    identityReview: opts.identityReview,
  });
  const saved = await opts.catalogueService.save(opts.token, asset, {
    reviewer: actor,
  });
  if (opts.seed.type === "npc" && opts.meta.composition) {
    clearStoredStudioIdentity(
      opts.identityStorage,
      opts.seed.key,
      opts.meta.composition,
      opts.seed.identityContext,
    );
  }
  let gapResolved = false;
  if (opts.seed.gapKey && opts.gapsService) {
    await opts.gapsService.setStatus(
      opts.token,
      opts.seed.gapKey,
      "resolved",
      actor,
    );
    gapResolved = true;
  }
  return {
    asset,
    revision: saved.revision,
    gapResolved,
    auditFailed: Boolean(
      preview.auditFailed || display.auditFailed || saved.auditFailed,
    ),
  };
}
