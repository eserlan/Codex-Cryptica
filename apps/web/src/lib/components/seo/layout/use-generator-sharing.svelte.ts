import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { SessionEntity } from "generator-engine/session-hub-helpers";
import { generatorShareService } from "#lib/services/sharing/GeneratorShareService.js";
import { myStuffService } from "#lib/services/my-stuff/my-stuff-service.js";
import { GENERATOR_CATALOGUE } from "#lib/content/generator-catalogue.js";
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
  getDocumentLayout: () => DocumentLayout;
}) {
  const pageSharing = createGeneratorPageSharing({
    getGeneratorType: deps.getGeneratorType,
    getGeneratorTitle: () =>
      deps.getGeneratorTitle?.() ??
      GENERATOR_CATALOGUE.find(
        (entry) => entry.slug === deps.getGeneratorType(),
      )?.label,
    getTheme: deps.getTheme,
    getWorldTheme: deps.getWorldTheme,
    getCanonicalPath: deps.getCanonicalPath,
    getOgImage: deps.getOgImage,
    createShare: (input) => generatorShareService.create(input),
    revokeShare: (shareId) => generatorShareService.revoke(shareId),
    onShareCreated: trackGeneratorShareCreated,
    onRecordShare: (item) => myStuffService.recordSharedGenerator(item),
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
    return pageSharing.prepareCurrentOutputShare(
      {
        title: generatedData.title,
        summary: generatedData.summary,
        labels: generatedData.labels,
        visualCues: generatedData.visualCues,
        content: documentLayout.content,
        lore: documentLayout.lore,
        type: generatedData.type === "character" ? "character" : undefined,
      },
      options,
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
