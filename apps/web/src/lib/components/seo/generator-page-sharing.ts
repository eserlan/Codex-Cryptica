import { resolveLibraryArt } from "#lib/services/library-artwork";
import { isAllowedPortraitAssetUrl, isAllowedPublicAssetUrl } from "schema";

import type { SessionEntity } from "generator-engine/session-hub-helpers";
import type {
  CreatedGeneratorShare,
  GeneratorShareCreateInput,
} from "#lib/services/sharing/GeneratorShareService.js";
import {
  buildGeneratorMarkdown,
  type GeneratorCopyDocument,
} from "./generator-copy";
import type { GeneratorShareSource } from "#lib/services/sharing/generator-share-tracking.js";

export type GeneratorShareDocument = GeneratorCopyDocument & {
  /** Entity type used to select the share preview silhouette or portrait. */
  type?: string;
  /** Ephemeral visual cues used for character portrait matching only. */
  visualCues?: string[];
};

export interface GeneratorPageSharingDeps {
  getGeneratorType: () => string;
  getTheme: () => string;
  getWorldTheme: () => string;
  getCanonicalPath: () => string | undefined;
  getOgImage: () => string;
  createShare: (
    input: GeneratorShareCreateInput,
  ) => Promise<CreatedGeneratorShare>;
  revokeShare: (shareId: string) => Promise<void>;
  onShareCreated: (input: {
    generatorType: string;
    source: GeneratorShareSource;
  }) => void;
}

function validDimension(value: number): number | undefined {
  return Number.isInteger(value) && value >= 1 && value <= 4096
    ? value
    : undefined;
}

function resolvePortraitShareFields(
  asset: Awaited<ReturnType<typeof resolveLibraryArt>>["asset"],
  rawOgImage: string,
): Partial<GeneratorShareCreateInput["metadata"]> {
  const safeOgImage = isAllowedPublicAssetUrl(rawOgImage)
    ? rawOgImage
    : undefined;
  const variant =
    asset?.type === "npc" &&
    isAllowedPortraitAssetUrl(asset.variants.display.url)
      ? asset.variants.display
      : undefined;
  if (!variant) return { imageUrl: safeOgImage };

  const portraitAlt = asset?.alt.trim().slice(0, 240);
  const imageWidth = validDimension(variant.width);
  const imageHeight = validDimension(variant.height);
  return {
    imageUrl: variant.url,
    portraitUrl: variant.url,
    ...(portraitAlt ? { portraitAlt } : {}),
    ...(imageWidth ? { imageWidth } : {}),
    ...(imageHeight ? { imageHeight } : {}),
  };
}

function buildShareDescription(document: GeneratorShareDocument): string {
  return (
    document.summary ||
    document.content
      .replace(/[#*_\n]/g, " ")
      .trim()
      .slice(0, 280)
  );
}

export function createGeneratorPageSharing(deps: GeneratorPageSharingDeps) {
  async function prepareShare(
    source: GeneratorShareSource,
    document: GeneratorShareDocument,
  ) {
    const generatorType = deps.getGeneratorType();
    const worldTheme = deps.getTheme() || deps.getWorldTheme();
    const subjectLabels = [
      ...new Set([...(document.labels ?? []), ...(document.visualCues ?? [])]),
    ];
    const { asset, glyph } = await resolveLibraryArt(
      {
        type: document.type || generatorType,
        title: document.title,
        labels: subjectLabels,
      },
      worldTheme,
      "illustrations-first",
    );
    const share = await deps.createShare({
      generatorId: generatorType,
      title: document.title,
      content: buildGeneratorMarkdown(document),
      metadata: {
        description: buildShareDescription(document),
        theme: worldTheme,
        labels: document.labels?.slice(0, 8),
        generatorPath: deps.getCanonicalPath() || "/generators",
        ...resolvePortraitShareFields(asset, deps.getOgImage()),
        silhouette: glyph?.id,
        ...(asset ? { illustrationId: asset.id } : {}),
      },
    });
    deps.onShareCreated({ generatorType, source });
    return {
      url: share.url,
      title: document.title,
      text: share.share.metadata.description || "Created with Codex Cryptica",
      cleanup: () => deps.revokeShare(share.share.shareId),
    };
  }

  return {
    prepareCurrentOutputShare: (document: GeneratorShareDocument) =>
      prepareShare("current_output", document),
    prepareSessionEntityShare: (entity: SessionEntity) =>
      prepareShare("session_hub_detail", {
        title: entity.title,
        summary: entity.summary,
        labels: entity.labels,
        visualCues: entity.visualCues,
        content: entity.content,
        lore: entity.lore,
        type: entity.type,
        summaryIncludedInContent: Boolean(
          entity.summary &&
          entity.content.trim().startsWith(`*${entity.summary.trim()}*`),
        ),
      }),
  };
}
