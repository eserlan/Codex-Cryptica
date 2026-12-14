import type {
  ArtworkAsset,
  IntendedPortraitComposition,
  IntendedPortraitIdentity,
  NpcVisualIdentityProvenance,
  ReviewedPortraitIdentity,
} from "@codex/adventure-artwork-engine";
import type {
  ArtProposal,
  NpcVisualIdentity,
  PortraitCompositionChip,
  PortraitCompositionPlan,
} from "@codex/adventure-artwork-engine/curation";
import {
  ARTWORK_ID_PATTERN,
  type AdminNpcVisualIdentityMeta,
  type ArtworkOrientation,
} from "schema";
import {
  base64ToBlob,
  catalogueEntry,
  housePrompt,
  planNpcHousePrompt,
  type ArtworkCurationService,
  type ArtworkQuality,
  type PublishedVariant,
} from "./artwork-curation.js";
import {
  clearStoredStudioIdentity,
  defaultIdentityReview,
  toIntendedIdentityProvenance,
  toNpcIdentityCandidate,
  toVisualIdentityProvenance,
  writeStoredStudioIdentity,
} from "./artwork-studio-identity.js";
import { formatAdminFailure } from "./artwork-studio-errors.js";
import type { ArtworkVocabularyService } from "./artwork-vocabulary.js";
import { encodeVariants, type EncodedVariant } from "./webp-variants.js";
import type { StorageLike } from "#lib/utils/runtime-deps.js";

/**
 * Side-effect helpers for ArtworkStudio object URLs, image generation/encoding,
 * variant uploads, and draft catalogue commits (Constitution XIV).
 */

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

export interface ExecuteStudioGenerationOptions {
  readonly service: Pick<ArtworkCurationService, "generate">;
  readonly storage: StorageLike | null | undefined;
  readonly tracker: ObjectUrlTracker;
  readonly isDisposed: () => boolean;
  readonly token: string;
  readonly proposal: ArtProposal;
  readonly orientation: ArtworkOrientation;
  readonly quality: ArtworkQuality;
  readonly reviewer: string;
  readonly prompt: string;
  readonly promptDirty: boolean;
  readonly composition: Required<IntendedPortraitComposition> | null;
  readonly chips: readonly PortraitCompositionChip[] | null;
  readonly identity: NpcVisualIdentity | null;
  readonly identityMeta: AdminNpcVisualIdentityMeta | null;
  readonly inlineCandidate: ReturnType<typeof toNpcIdentityCandidate> | null;
  readonly signal: AbortSignal;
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
  readonly variants: Record<"preview" | "display", EncodedVariant>;
  readonly variantUrls: Record<"preview" | "display", string> | null;
  readonly meta: StudioGeneratedMeta;
}

function syncReturnedIdentity(
  opts: ExecuteStudioGenerationOptions,
  result: Awaited<ReturnType<ArtworkCurationService["generate"]>>,
): StudioGenerationOutcome["resolvedIdentity"] {
  if (!opts.composition || !result.identityMeta) return undefined;
  const nextIdentity = result.visualIdentity ?? null;
  const nextStatus =
    result.identityMeta.source === "llm" ? "ready" : "fallback";
  writeStoredStudioIdentity(
    opts.storage,
    opts.proposal.key,
    opts.composition,
    {
      status: nextStatus,
      identity: nextIdentity,
      meta: result.identityMeta,
    },
    opts.proposal.identityContext,
  );
  return {
    identity: nextIdentity,
    meta: result.identityMeta,
    status: nextStatus,
  };
}

function buildGeneratePayload(opts: ExecuteStudioGenerationOptions) {
  const actor = opts.reviewer.trim();
  return {
    prompt: opts.prompt.trim(),
    orientation: opts.orientation,
    quality: opts.quality,
    proposalKey: opts.proposal.key,
    ...(actor ? { reviewer: actor } : {}),
    ...(opts.inlineCandidate ? { npcCandidate: opts.inlineCandidate } : {}),
    ...(opts.identity ? { visualIdentity: opts.identity } : {}),
    ...(opts.identityMeta ? { visualIdentityMeta: opts.identityMeta } : {}),
  };
}

function trackEncodedVariantUrls(
  tracker: ObjectUrlTracker,
  variants: Record<"preview" | "display", EncodedVariant>,
): Record<"preview" | "display", string> | null {
  const previewUrl = tracker.track(variants.preview.blob);
  const displayUrl = tracker.track(variants.display.blob);
  return previewUrl && displayUrl
    ? { preview: previewUrl, display: displayUrl }
    : null;
}

export async function executeStudioGeneration(
  opts: ExecuteStudioGenerationOptions,
): Promise<StudioGenerationOutcome | null> {
  const result = await opts.service.generate(
    opts.token,
    buildGeneratePayload(opts),
    opts.signal,
  );
  if (opts.isDisposed()) return null;

  const source = base64ToBlob(result.image);
  const sourceUrl = opts.tracker.track(source);
  if (!sourceUrl) return null;
  const variants = await encodeVariants(source, opts.orientation);
  if (opts.isDisposed()) return null;

  const updatedPrompt =
    result.prompt && !opts.promptDirty ? result.prompt : undefined;
  const sentPrompt = updatedPrompt ?? opts.prompt.trim();
  const effectiveIdentity =
    result.visualIdentity !== undefined ? result.visualIdentity : opts.identity;
  const effectiveMeta = result.identityMeta ?? opts.identityMeta;

  const resolvedIdentity = syncReturnedIdentity(opts, result);
  const defaultReview =
    opts.proposal.type === "npc"
      ? defaultIdentityReview(
          effectiveIdentity ?? null,
          opts.composition,
          opts.promptDirty,
        )
      : null;

  return {
    auditFailed: Boolean(result.auditFailed),
    resolvedIdentity,
    defaultReview,
    updatedPrompt,
    sourceUrl,
    variants,
    variantUrls: trackEncodedVariantUrls(opts.tracker, variants),
    meta: {
      prompt: sentPrompt,
      model:
        typeof result.model === "string" ? result.model.trim() || null : null,
      composition: opts.composition,
      chips: opts.chips,
      visualIdentity:
        toVisualIdentityProvenance(effectiveIdentity, effectiveMeta) ?? null,
      intendedIdentity:
        opts.proposal.type === "npc"
          ? (toIntendedIdentityProvenance(opts.proposal.identityContext) ??
            null)
          : null,
    },
  };
}

async function commitStudioCatalogueAsset(options: {
  readonly vocabularyService: Pick<ArtworkVocabularyService, "addAsset">;
  readonly identityStorage: StorageLike | null | undefined;
  readonly token: string;
  readonly proposal: ArtProposal;
  readonly asset: ArtworkAsset;
  readonly reviewer: string;
  readonly generatedComposition: IntendedPortraitComposition | null;
}): Promise<{ auditFailed: boolean }> {
  const result = await options.vocabularyService.addAsset(
    options.token,
    options.asset,
    { reviewer: options.reviewer.trim() },
  );
  if (options.proposal.type === "npc" && options.generatedComposition) {
    clearStoredStudioIdentity(
      options.identityStorage,
      options.proposal.key,
      options.generatedComposition as Required<IntendedPortraitComposition>,
      options.proposal.identityContext,
    );
  }
  return { auditFailed: Boolean(result.auditFailed) };
}

export async function attemptStudioCommit(options: {
  readonly vocabularyService: Pick<ArtworkVocabularyService, "addAsset">;
  readonly identityStorage: StorageLike | null | undefined;
  readonly token: string;
  readonly proposal: ArtProposal;
  readonly asset: ArtworkAsset;
  readonly reviewer: string;
  readonly generatedComposition: IntendedPortraitComposition | null;
}): Promise<
  { ok: true; auditFailed: boolean } | { ok: false; message: string }
> {
  try {
    const result = await commitStudioCatalogueAsset(options);
    return { ok: true, auditFailed: result.auditFailed };
  } catch (cause) {
    return {
      ok: false,
      message: formatAdminFailure(
        cause,
        "Could not add the artwork to the catalogue draft.",
      ),
    };
  }
}

export async function uploadStudioVariants(
  service: Pick<ArtworkCurationService, "upload">,
  token: string,
  publishId: string,
  variants: Record<"preview" | "display", EncodedVariant>,
  reviewer: string | undefined,
): Promise<{
  published: Record<"preview" | "display", PublishedVariant>;
  auditFailed: boolean;
}> {
  const display = await service.upload(
    token,
    publishId,
    "display",
    variants.display.blob,
    reviewer,
  );
  const preview = await service.upload(
    token,
    publishId,
    "preview",
    variants.preview.blob,
    reviewer,
  );
  return {
    published: { display, preview },
    auditFailed: Boolean(display.auditFailed || preview.auditFailed),
  };
}

export function resolveStudioNpcPrompt(options: {
  readonly proposal: ArtProposal;
  readonly catalogue: readonly ArtworkAsset[];
  readonly variantIndex: number;
  readonly composition: Required<IntendedPortraitComposition>;
  readonly identity: NpcVisualIdentity | null;
  readonly proceduralPrompt: string;
  readonly mode: "enriched" | "procedural";
}): string {
  if (options.mode !== "enriched" || !options.identity) {
    return options.proceduralPrompt;
  }
  return planNpcHousePrompt(options.proposal, {
    catalogue: options.catalogue,
    variantIndex: options.variantIndex,
    identity: options.identity,
    composition: options.composition,
  }).prompt;
}

export function computeStudioIdProblem(
  id: string,
  published: boolean,
  existingIds: ReadonlySet<string>,
): string {
  if (published) return "";
  if (!ARTWORK_ID_PATTERN.test(id)) {
    return "Use <prefix>-<genre>-<name>-NN, lower case.";
  }
  return existingIds.has(id) ? "That id is already in the catalogue." : "";
}

export function canPublishStudioAsset(options: {
  readonly reviewer: string;
  readonly hasVariants: boolean;
  readonly published: boolean;
  readonly publishing: boolean;
  readonly generating: boolean;
  readonly idProblem: string;
  readonly alt: string;
}): boolean {
  return (
    options.reviewer.trim().length > 0 &&
    options.hasVariants &&
    !options.published &&
    !options.publishing &&
    !options.generating &&
    !options.idProblem &&
    options.alt.trim().length > 0
  );
}

export interface StudioGeneratedMeta {
  readonly prompt: string;
  readonly model: string | null;
  readonly composition: Required<IntendedPortraitComposition> | null;
  readonly chips: readonly PortraitCompositionChip[] | null;
  readonly visualIdentity: NpcVisualIdentityProvenance | null;
  readonly intendedIdentity: IntendedPortraitIdentity | null;
}

export function buildStudioGenerateContext(options: {
  readonly proposal: ArtProposal;
  readonly plan: PortraitCompositionPlan | null;
  readonly identityLoading: boolean;
  readonly promptDirty: boolean;
  readonly promptMode: "enriched" | "procedural";
  readonly identity: NpcVisualIdentity | null;
  readonly identityMeta: AdminNpcVisualIdentityMeta | null;
}) {
  const composition = options.plan?.composition ?? null;
  const chips = options.plan?.chips ?? null;
  if (composition && options.identityLoading) {
    return {
      composition,
      chips,
      identity: null,
      identityMeta: null,
      inlineCandidate:
        options.promptDirty || options.promptMode === "procedural"
          ? null
          : toNpcIdentityCandidate(
              options.proposal,
              composition,
              options.plan?.clauses,
            ),
    };
  }
  return {
    composition,
    chips,
    identity: options.identity,
    identityMeta: options.identityMeta,
    inlineCandidate: null,
  };
}

export function initialStudioPrompt(
  proposal: ArtProposal,
  catalogue: readonly ArtworkAsset[],
): string {
  return proposal.type === "npc"
    ? planNpcHousePrompt(proposal, { catalogue, variantIndex: 0 }).prompt
    : housePrompt(proposal);
}

export function buildStudioCatalogueEntry(options: {
  readonly proposal: ArtProposal;
  readonly id: string;
  readonly alt: string;
  readonly meta: StudioGeneratedMeta;
  readonly identityReview?: ReviewedPortraitIdentity | null;
  readonly published: Record<"preview" | "display", PublishedVariant>;
  readonly vocabulary?: import("@codex/adventure-artwork-engine/vocabulary").ArtworkVocabulary;
}): ArtworkAsset {
  return catalogueEntry({
    proposal: options.proposal,
    id: options.id,
    alt: options.alt,
    prompt: options.meta.prompt,
    ...(options.meta.model ? { model: options.meta.model } : {}),
    ...(options.meta.composition
      ? { intendedComposition: options.meta.composition }
      : {}),
    ...(options.meta.intendedIdentity
      ? { intendedIdentity: options.meta.intendedIdentity }
      : {}),
    ...(options.meta.visualIdentity
      ? { visualIdentity: options.meta.visualIdentity }
      : {}),
    ...(options.identityReview
      ? { identityReview: options.identityReview }
      : {}),
    date: new Date().toISOString().slice(0, 10),
    preview: options.published.preview,
    display: options.published.display,
    ...(options.vocabulary ? { vocabulary: options.vocabulary } : {}),
  });
}
