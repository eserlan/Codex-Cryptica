import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { SessionEntity } from "generator-engine/session-hub-helpers";
import { generatorShareService } from "#lib/services/sharing/GeneratorShareService.js";
import { recordSharedGeneratorInStorage } from "#lib/services/my-stuff/local-shares-storage.js";
import { browserStorage, systemClock } from "#lib/utils/runtime-deps.js";
import {
  trackGeneratorShareCreated,
  trackGeneratorShareLinkCopied,
  trackGeneratorShareCompleted,
  trackGeneratorShareClicked,
  type GeneratorShareSource,
} from "#lib/services/sharing/generator-share-tracking.js";
import {
  createGeneratorPageSharing,
  type GeneratorSharePrepareOptions,
} from "#lib/components/seo/generator-page-sharing.js";
import type { getGeneratorDocumentLayout } from "#lib/components/seo/generator-document-layout.js";

type DocumentLayout = ReturnType<typeof getGeneratorDocumentLayout>;

/** Share-link preparation and analytics for the output card and hub details. */
export function useGeneratorSharing(deps: {
  getGeneratorType: () => string;
  getGeneratorTitle?: () => string | undefined;
  getTheme: () => string;
  getWorldTheme: () => string;
  getCanonicalPath: () => string | undefined;
  getOgImage: () => string;
  getGeneratedData: () => GeneratorOutput | null;
  /** Cues from the form choices behind the current result. */
  getGeneratedCues?: () => readonly string[];
  getDocumentLayout: () => DocumentLayout;
}) {
  const pageSharing = createGeneratorPageSharing({
    getGeneratorType: deps.getGeneratorType,
    getGeneratorTitle: () => deps.getGeneratorTitle?.(),
    getTheme: deps.getTheme,
    getWorldTheme: deps.getWorldTheme,
    getCanonicalPath: deps.getCanonicalPath,
    getOgImage: deps.getOgImage,
    createShare: (input) => generatorShareService.create(input),
    revokeShare: (shareId) => generatorShareService.revoke(shareId),
    onShareCreated: trackGeneratorShareCreated,
    onRecordShare: (item) =>
      recordSharedGeneratorInStorage(browserStorage, systemClock, item),
  });

  function tracking(source: GeneratorShareSource) {
    const event = () => ({ generatorType: deps.getGeneratorType(), source });
    return {
      onShareClicked: () => trackGeneratorShareClicked(event()),
      onShareCompleted: () => trackGeneratorShareCompleted(event()),
      onShareLinkCopied: () => trackGeneratorShareLinkCopied(event()),
    };
  }

  function prepareCurrentOutputShare(options?: GeneratorSharePrepareOptions) {
    const generatedData = deps.getGeneratedData();
    if (!generatedData)
      throw new Error("There is no generated result to share.");
    const documentLayout = deps.getDocumentLayout();
    const baseDocument = {
      title: generatedData.title,
      summary: generatedData.summary,
      labels: generatedData.labels,
      visualCues: generatedData.visualCues,
      visualCueGroups: generatedData.visualCueGroups,
      curatedCues: [...(deps.getGeneratedCues?.() ?? [])],
      content: documentLayout.content,
      lore: documentLayout.lore,
      type: generatedData.type === "character" ? "character" : undefined,
    };
    const hasTopologyInput = Boolean(
      generatedData.adventureScenario || generatedData.adventureGraph,
    );
    if (!hasTopologyInput) {
      return pageSharing.prepareCurrentOutputShare(baseDocument, options);
    }
    return import("generator-engine/adventure-share-topology")
      .then((mod) =>
        mod.toShareAdventureTopology({
          adventureScenario: generatedData.adventureScenario,
          adventureGraph: generatedData.adventureGraph,
        }),
      )
      .catch(() => null)
      .then((adventureTopology) =>
        pageSharing.prepareCurrentOutputShare(
          {
            ...baseDocument,
            ...(adventureTopology ? { adventureTopology } : {}),
          },
          options,
        ),
      );
  }

  function prepareSessionEntityShare(
    entity: SessionEntity,
    options?: GeneratorSharePrepareOptions,
  ) {
    return pageSharing.prepareSessionEntityShare(entity, options);
  }

  return {
    prepareCurrentOutputShare,
    prepareSessionEntityShare,
    currentOutputTracking: tracking("current_output"),
    sessionDetailTracking: tracking("session_hub_detail"),
  };
}
