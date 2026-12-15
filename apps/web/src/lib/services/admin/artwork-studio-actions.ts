import type { ReviewedPortraitIdentity } from "@codex/adventure-artwork-engine";
import type {
  NpcVisualIdentity,
  PortraitCompositionPlan,
} from "@codex/adventure-artwork-engine/curation";
import type { OpenCatalogueAsset } from "@codex/adventure-artwork-engine/gaps-contract";
import type {
  AdminArtworkPromptMeta,
  AdminNpcVisualIdentityMeta,
} from "schema";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import type { ArtworkCatalogueService } from "./artwork-catalogue";
import type { ArtworkGapsService } from "./artwork-gaps";
import type {
  ArtworkQuality,
  ArtworkStudioService,
  ObjectUrlTracker,
  StudioGeneratedMeta,
  StudioGenerationOutcome,
} from "./artwork-studio";
import {
  formatAdminFailure,
  formatGenerationFailure,
} from "./artwork-studio-errors";
import {
  runStudioGeneration,
  runStudioPromptEnhancement,
} from "./artwork-studio-prompt";
import { executeStudioPublish } from "./artwork-studio-publish";
import type { StudioSeed } from "./artwork-studio-seed";
import type { EncodedVariant } from "./webp-variants";

export interface StudioActionsDeps {
  readonly studioService: ArtworkStudioService;
  readonly catalogueService: ArtworkCatalogueService;
  readonly gapsService: ArtworkGapsService;
  readonly identityStorage: StorageLike | null | undefined;
  readonly tracker: ObjectUrlTracker;
  readonly isDisposed: () => boolean;
}

export interface StudioActionsSnapshot {
  readonly token: string;
  readonly seed: StudioSeed;
  readonly catalogue: readonly OpenCatalogueAsset[];
  readonly quality: ArtworkQuality;
  readonly reviewer: string;
  readonly prompt: string;
  readonly promptDirty: boolean;
  readonly promptMeta: AdminArtworkPromptMeta | null;
  readonly plan: PortraitCompositionPlan | null;
  readonly acceptedIdentity: NpcVisualIdentity | null;
  readonly identityMeta: AdminNpcVisualIdentityMeta | null;
  readonly id: string;
  readonly alt: string;
  readonly cropX: string;
  readonly cropY: string;
  readonly variants: Record<"preview" | "display", EncodedVariant> | null;
  readonly meta: StudioGeneratedMeta | null;
  readonly identityReview: ReviewedPortraitIdentity | null;
  readonly existingIds: ReadonlySet<string>;
  readonly busy: boolean;
  readonly canPublish: boolean;
}

export interface StudioActionsCallbacks {
  readonly setBusy: (patch: {
    generating?: boolean;
    publishing?: boolean;
    promptEnhancing?: boolean;
  }) => void;
  readonly setFeedback: (error: string, notice: string) => void;
  readonly clearGenerated: () => void;
  readonly onPromptEnhanced: (res: {
    prompt: string | null;
    meta: AdminArtworkPromptMeta;
    notice: string;
  }) => void;
  readonly onGenerated: (
    outcome: StudioGenerationOutcome,
    notice: string,
  ) => void;
  readonly onPublished: (
    asset: OpenCatalogueAsset,
    gapResolved: boolean,
    notice: string,
  ) => Promise<void>;
}

/** Coordinates cancellable enhance, generate, and publish actions for ArtworkStudioView. */
export function createArtworkStudioActions(
  getDeps: () => StudioActionsDeps,
  getSnapshot: () => StudioActionsSnapshot,
  cb: StudioActionsCallbacks,
) {
  let generateController: AbortController | null = null;
  let promptController: AbortController | null = null;

  function cancelPromptEnhance() {
    promptController?.abort();
    promptController = null;
    cb.setBusy({ promptEnhancing: false });
  }

  function cancelGenerate() {
    generateController?.abort();
  }

  function abortAll() {
    generateController?.abort();
    promptController?.abort();
    generateController = null;
    promptController = null;
    cb.setBusy({ promptEnhancing: false });
  }

  async function enhancePrompt() {
    const deps = getDeps();
    const snap = getSnapshot();
    if (snap.busy || snap.seed.type === "npc") return;
    promptController?.abort();
    const req = new AbortController();
    promptController = req;
    cb.setBusy({ promptEnhancing: true });
    cb.setFeedback("", "");
    try {
      const outcome = await runStudioPromptEnhancement({
        service: deps.studioService,
        token: snap.token,
        seed: snap.seed,
        currentPrompt: snap.prompt,
        promptDirty: snap.promptDirty,
        reviewer: snap.reviewer,
        signal: req.signal,
      });
      if (outcome && !deps.isDisposed() && !req.signal.aborted) {
        cb.onPromptEnhanced({
          prompt: outcome.status === "ready" ? outcome.prompt : null,
          meta: outcome.meta,
          notice: outcome.notice,
        });
      }
    } finally {
      if (promptController === req) {
        cb.setBusy({ promptEnhancing: false });
        promptController = null;
      }
    }
  }

  async function generate() {
    const deps = getDeps();
    const snap = getSnapshot();
    if (snap.busy || !snap.prompt.trim()) return;
    cb.clearGenerated();
    cb.setBusy({ generating: true });
    cb.setFeedback("", "");
    const req = new AbortController();
    generateController = req;
    try {
      const result = await runStudioGeneration({
        service: deps.studioService,
        storage: deps.identityStorage,
        tracker: deps.tracker,
        isDisposed: deps.isDisposed,
        token: snap.token,
        seed: snap.seed,
        catalogue: snap.catalogue,
        quality: snap.quality,
        reviewer: snap.reviewer,
        prompt: snap.prompt,
        promptDirty: snap.promptDirty,
        promptMeta: snap.promptMeta,
        plan: snap.plan,
        acceptedIdentity: snap.acceptedIdentity,
        identityMeta: snap.identityMeta,
        signal: req.signal,
      });
      if (result) cb.onGenerated(result.outcome, result.notice);
    } catch (cause) {
      cb.setFeedback(formatGenerationFailure(cause), "");
    } finally {
      if (generateController === req) {
        cb.setBusy({ generating: false });
        generateController = null;
      }
    }
  }

  async function publish() {
    const deps = getDeps();
    const snap = getSnapshot();
    if (!snap.canPublish || !snap.variants || !snap.meta) return;
    cb.setBusy({ publishing: true });
    cb.setFeedback("", "");
    try {
      const res = await executeStudioPublish({
        studioService: deps.studioService,
        catalogueService: deps.catalogueService,
        gapsService: deps.gapsService,
        identityStorage: deps.identityStorage,
        token: snap.token,
        seed: snap.seed,
        id: snap.id,
        alt: snap.alt,
        cropX: snap.cropX,
        cropY: snap.cropY,
        variants: snap.variants,
        meta: snap.meta,
        identityReview: snap.identityReview,
        reviewer: snap.reviewer,
        existingIds: snap.existingIds,
      });
      if (!res.ok) {
        if (res.error) cb.setFeedback(res.error, "");
        return;
      }
      await cb.onPublished(res.asset, res.gapResolved, res.notice);
    } catch (cause) {
      cb.setFeedback(
        formatAdminFailure(cause, "Could not publish artwork to catalogue."),
        "",
      );
    } finally {
      cb.setBusy({ publishing: false });
    }
  }

  return {
    enhancePrompt,
    generate,
    publish,
    cancelPromptEnhance,
    cancelGenerate,
    abortAll,
  };
}
