import type {
  IntendedPortraitComposition,
  IntendedPortraitIdentity,
  NpcVisualIdentityProvenance,
  ReviewedPortraitIdentity,
} from "@codex/adventure-artwork-engine";
import type { PortraitCompositionChip } from "@codex/adventure-artwork-engine/curation";
import type { ArtworkVariantName } from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import type { Audited } from "./admin-console";
import type { ArtworkCatalogueService } from "./artwork-catalogue";
import type { ArtworkGapsService } from "./artwork-gaps";
import { clearStoredStudioIdentity } from "./artwork-studio-identity";
import {
  buildStudioCatalogueAsset,
  checkStudioAsset,
  parseStudioCrop,
  type PublishedVariant,
  type StudioSeed,
} from "./artwork-studio-seed";
import type { EncodedVariant } from "./webp-variants";

export interface StudioGeneratedMeta {
  readonly prompt: string;
  readonly model: string | null;
  readonly composition: Required<IntendedPortraitComposition> | null;
  readonly chips: readonly PortraitCompositionChip[] | null;
  readonly visualIdentity: NpcVisualIdentityProvenance | null;
  readonly intendedIdentity: IntendedPortraitIdentity | null;
}

export interface StudioVariantUploader {
  uploadVariant(
    token: string,
    id: string,
    variant: ArtworkVariantName,
    blob: Blob,
    actor?: string,
  ): Promise<PublishedVariant & Audited>;
}

function validateStudioDraftForPublish(opts: {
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

export interface PublishToCatalogueOptions {
  readonly studioService: StudioVariantUploader;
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

export async function executeStudioPublish(opts: {
  readonly studioService: StudioVariantUploader;
  readonly catalogueService: Pick<ArtworkCatalogueService, "save">;
  readonly gapsService: Pick<ArtworkGapsService, "setStatus">;
  readonly identityStorage: StorageLike | null | undefined;
  readonly token: string;
  readonly seed: StudioSeed;
  readonly id: string;
  readonly alt: string;
  readonly cropX: string;
  readonly cropY: string;
  readonly variants: Record<"preview" | "display", EncodedVariant> | null;
  readonly meta: StudioGeneratedMeta | null;
  readonly identityReview: ReviewedPortraitIdentity | null;
  readonly reviewer: string;
  readonly existingIds: ReadonlySet<string>;
  readonly busy?: boolean;
  readonly blocked?: boolean;
}): Promise<
  | { readonly ok: false; readonly error: string | null }
  | {
      readonly ok: true;
      readonly asset: import("@codex/adventure-artwork-engine/gaps-contract").OpenCatalogueAsset;
      readonly gapResolved: boolean;
      readonly notice: string;
    }
> {
  if (!opts.variants || !opts.meta || opts.busy || opts.blocked) {
    return { ok: false, error: null };
  }
  const crop = parseStudioCrop(opts.cropX, opts.cropY);
  const baseDraft = {
    seed: opts.seed,
    id: opts.id.trim(),
    alt: opts.alt.trim(),
    variants: opts.variants,
    meta: opts.meta,
    identityReview: opts.identityReview,
    crop,
    reviewer: opts.reviewer,
  };
  const problem = validateStudioDraftForPublish({
    ...baseDraft,
    existingIds: opts.existingIds,
  });
  if (problem) return { ok: false, error: problem };

  const result = await publishStudioToCatalogue({
    ...baseDraft,
    studioService: opts.studioService,
    catalogueService: opts.catalogueService,
    gapsService: opts.gapsService,
    identityStorage: opts.identityStorage,
    token: opts.token,
  });
  const notice = result.gapResolved
    ? `Published ${result.asset.id} to D1 catalogue and resolved gap.`
    : `Published ${result.asset.id} to D1 catalogue.`;
  return { ok: true, ...result, notice };
}
