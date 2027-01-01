import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { SessionEntity } from "generator-engine/session-hub-helpers";
import { sessionHubStore } from "#lib/stores/session-hub.svelte.js";
import {
  trackPublicGeneratorAction,
  type PublicGeneratorCtaMetadata,
} from "#lib/services/analytics/zaraz-analytics.js";
import {
  trackSaveToCodex,
  countRelatedEntities,
} from "#lib/services/analytics/generator-save-tracking.js";
import {
  saveGeneratorOutput,
  saveSessionHubEntities,
} from "#lib/components/seo/generator-save-flow.js";
import { InvalidGeneratorOutputError } from "#lib/components/seo/generator-save.js";
import {
  classifyStorageError,
  formatStagingStorageError,
  writePendingStorage,
} from "#lib/services/seo/storage-errors.js";
import type { getGeneratorDocumentLayout } from "#lib/components/seo/generator-document-layout.js";
import { countStructuredAdventureItems } from "#lib/components/seo/structured-adventure-count.js";

type DocumentLayout = ReturnType<typeof getGeneratorDocumentLayout>;

const DEFAULT_INLINE_SAVE_CTA: PublicGeneratorCtaMetadata = {
  placement: "draft_actions",
  variant: "inline_save",
};

const SESSION_HUB_SAVE_CTA: PublicGeneratorCtaMetadata = {
  placement: "session_hub",
  variant: "hub_batch",
};

function trackSaveIntent(
  generatorType: string,
  cta: PublicGeneratorCtaMetadata,
  isHubBatch: boolean,
  itemCount: number,
) {
  trackPublicGeneratorAction("save_to_codex", {
    generator_type: generatorType,
    placement: cta.placement,
    variant: cta.variant,
    is_hub_batch: isHubBatch,
    item_count: itemCount,
  });
}

function countSavedItems(
  data: GeneratorOutput,
  selectedNodeIds: string[] | undefined,
): number {
  if (data.magicSystem) return 3;
  const adventureCount = countStructuredAdventureItems(data);
  if (adventureCount !== null) return adventureCount;
  if (!data.pointCrawl) return 1;
  return (selectedNodeIds?.length ?? data.pointCrawl.nodes.length) + 1;
}

function isBatchSaveOutput(data: GeneratorOutput): boolean {
  return Boolean(
    data.pointCrawl ||
    data.magicSystem ||
    data.oneShot ||
    data.adventureScenario,
  );
}

function formatSingleSaveError(error: unknown): string {
  if (error instanceof InvalidGeneratorOutputError) {
    return error.message;
  }
  if (
    error instanceof Error &&
    error.name === "PendingAdventurePayloadTooLargeError"
  ) {
    return "This adventure is too large for browser handoff (over 1 MiB). Copy the Markdown below instead.";
  }
  return formatStagingStorageError(classifyStorageError(error));
}

/** Hands generated drafts to the Codex app through localStorage. */
export function useGeneratorSave(deps: {
  getGeneratorType: () => string;
  getGeneratedData: () => GeneratorOutput | null;
  isGenerationInProgress?: () => boolean;
  getDocumentLayout: () => DocumentLayout;
  exportDiagramImage: () => Promise<string | undefined>;
  getSelectedNodeIds?: () => string[] | undefined;
  setError: (message: string) => void;
  navigate?: (href: string) => unknown;
}) {
  const navigate = deps.navigate ?? ((href: string) => goto(href));
  let isSaving = $state(false);
  let saveError = $state<string | null>(null);

  const storage = {
    store: (key: string, value: string) => writePendingStorage(key, value),
    track: trackSaveToCodex,
    countRelatedEntities,
  };

  function continueToCodex(redirectQuery: string) {
    trackPublicGeneratorAction("open_codex", {
      generator_type: deps.getGeneratorType(),
      source: "save_confirmation",
    });
    // Stay "saving" while the page leaves; only a failed navigation resets it.
    void Promise.resolve()
      .then(() => navigate(resolve("") + redirectQuery))
      .catch(() => {
        isSaving = false;
      });
  }

  function trackHeaderOpenCodex() {
    trackPublicGeneratorAction("open_codex", {
      generator_type: deps.getGeneratorType(),
      source: "header",
    });
  }

  function handleSaveHubToCodex(entitiesToSave: SessionEntity[]) {
    if (isSaving || entitiesToSave.length === 0) return;
    isSaving = true;
    saveError = null;
    const generatorType = deps.getGeneratorType();
    trackSaveIntent(
      generatorType,
      SESSION_HUB_SAVE_CTA,
      true,
      entitiesToSave.length,
    );
    try {
      const redirectQuery = saveSessionHubEntities(
        entitiesToSave,
        sessionHubStore.provenance,
        sessionHubStore.entities,
        generatorType,
        storage,
      );
      continueToCodex(redirectQuery);
    } catch (error) {
      isSaving = false;
      const message = formatStagingStorageError(classifyStorageError(error), {
        isHubBatch: true,
      });
      saveError = message;
      deps.setError(message);
    }
  }

  async function handleSaveToCodex(
    cta: PublicGeneratorCtaMetadata = DEFAULT_INLINE_SAVE_CTA,
  ) {
    if (isSaving || deps.isGenerationInProgress?.()) return;
    const generatedData = deps.getGeneratedData();
    if (!generatedData) return;
    isSaving = true;
    saveError = null;
    const generatorType = deps.getGeneratorType();
    const selectedNodeIds = deps.getSelectedNodeIds?.();
    const itemCount = countSavedItems(generatedData, selectedNodeIds);
    trackSaveIntent(
      generatorType,
      cta,
      isBatchSaveOutput(generatedData),
      itemCount,
    );

    try {
      const redirectQuery = await saveGeneratorOutput(
        generatedData,
        deps.getDocumentLayout(),
        generatorType,
        storage,
        deps.exportDiagramImage,
        selectedNodeIds,
      );
      continueToCodex(redirectQuery);
    } catch (error) {
      isSaving = false;
      const message = formatSingleSaveError(error);
      saveError = message;
      deps.setError(message);
    }
  }

  return {
    trackHeaderOpenCodex,
    handleSaveHubToCodex,
    handleSaveToCodex,
    clearSaveError() {
      saveError = null;
    },
    clearSavingState() {
      isSaving = false;
    },
    get saveError() {
      return saveError;
    },
    get isSaving() {
      return isSaving;
    },
  };
}
