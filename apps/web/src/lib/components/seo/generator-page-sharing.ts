import {
  resolveAdventureCover,
  resolveLibraryArt,
} from "#lib/services/library-artwork";
import {
  GENERATOR_SHARE_LIMITS,
  isAllowedPortraitAssetUrl,
  isAllowedPublicAssetUrl,
  type GeneratorShareAdventureTopology,
} from "schema";
import { ADVENTURE_COVER_SLUGS } from "./generator-adventure-cover";

import type { SessionEntity } from "generator-engine/session-hub-helpers";
import type {
  CreatedGeneratorShare,
  GeneratorShareCreateInput,
} from "#lib/services/sharing/GeneratorShareService.js";
import {
  buildGeneratorMarkdown,
  type GeneratorCopyDocument,
} from "./generator-copy";
import { resultArtworkCues } from "./result-artwork-cues";
import type { GeneratorShareSource } from "#lib/services/sharing/generator-share-tracking.js";
import type { SharedGeneratorItem } from "#lib/services/my-stuff/types.js";

export type GeneratorShareDocument = GeneratorCopyDocument & {
  /** Entity type used to select the share preview silhouette or portrait. */
  type?: string;
  /** Ephemeral visual cues used for character portrait matching only. */
  visualCues?: string[];
  visualCueGroups?: SessionEntity["visualCueGroups"];
  curatedCues?: string[];
  /** Optional spoiler-free topology for /share/[shareId] map & badges (#6421). */
  adventureTopology?: GeneratorShareAdventureTopology;
};

export interface GeneratorSharePrepareOptions {
  isPublic?: boolean;
}

export interface GeneratorPageSharingDeps {
  getGeneratorType: () => string;
  getGeneratorTitle?: () => string | undefined;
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
  onRecordShare?: (item: SharedGeneratorItem) => void;
}

function validDimension(value: number): number | undefined {
  return Number.isInteger(value) && value >= 1 && value <= 4096
    ? value
    : undefined;
}

type LibraryAsset = Awaited<ReturnType<typeof resolveLibraryArt>>["asset"];
type ShareImageFields = Partial<GeneratorShareCreateInput["metadata"]>;
type DisplayVariant = NonNullable<LibraryAsset>["variants"]["display"];

function variantImageFields(variant: DisplayVariant): ShareImageFields {
  const imageWidth = validDimension(variant.width);
  const imageHeight = validDimension(variant.height);
  return {
    imageUrl: variant.url,
    ...(imageWidth ? { imageWidth } : {}),
    ...(imageHeight ? { imageHeight } : {}),
  };
}

function resolvePortraitFields(
  asset: LibraryAsset,
): ShareImageFields | undefined {
  if (asset?.type !== "npc") return undefined;
  const variant = asset.variants.display;
  if (!isAllowedPortraitAssetUrl(variant.url)) return undefined;
  const portraitAlt = asset.alt.trim().slice(0, 240);
  return {
    ...variantImageFields(variant),
    portraitUrl: variant.url,
    ...(portraitAlt ? { portraitAlt } : {}),
  };
}

/** Adventure covers (#6072): non-NPC art as the share image, never a portrait. */
function resolveCoverFields(asset: LibraryAsset): ShareImageFields | undefined {
  if (!asset || asset.type === "npc") return undefined;
  const variant = asset.variants.display;
  return isAllowedPublicAssetUrl(variant.url)
    ? variantImageFields(variant)
    : undefined;
}

function resolveShareImageFields(
  asset: LibraryAsset,
  rawOgImage: string,
  useCoverArt: boolean,
): ShareImageFields {
  return (
    resolvePortraitFields(asset) ??
    (useCoverArt ? resolveCoverFields(asset) : undefined) ?? {
      imageUrl: isAllowedPublicAssetUrl(rawOgImage) ? rawOgImage : undefined,
    }
  );
}

/** The server rejects a share whose description is over the limit. */
function buildShareDescription(document: GeneratorShareDocument): string {
  const max = GENERATOR_SHARE_LIMITS.maxDescriptionLength;
  const text = (
    document.summary || document.content.replace(/[#*_\n]/g, " ")
  ).trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function createGeneratorPageSharing(deps: GeneratorPageSharingDeps) {
  async function prepareShare(
    source: GeneratorShareSource,
    document: GeneratorShareDocument,
    options?: GeneratorSharePrepareOptions,
  ) {
    const generatorType = deps.getGeneratorType();
    const worldTheme = deps.getTheme() || deps.getWorldTheme();
    const isPublic = Boolean(options?.isPublic);
    const subjectType = document.type || generatorType;
    const { asset: matched, glyph } = await resolveLibraryArt(
      {
        type: subjectType,
        title: document.title,
        ...resultArtworkCues({
          ...document,
          type: subjectType,
          labels: document.labels ?? [],
        }),
      },
      worldTheme,
      "illustrations-first",
    );
    const isAdventure = ADVENTURE_COVER_SLUGS.has(generatorType);
    // Adventures always get a wide cover: the matched art when it is one,
    // otherwise a fallback for the genre, so the link preview is never the
    // generic card (#6092).
    const asset = isAdventure
      ? ((await resolveAdventureCover(
          matched?.id,
          worldTheme,
          document.title,
        )) ?? matched)
      : matched;
    const metadata: GeneratorShareCreateInput["metadata"] = {
      description: buildShareDescription(document),
      theme: worldTheme,
      labels: document.labels
        ?.slice(0, GENERATOR_SHARE_LIMITS.maxLabels)
        .map((label) => label.slice(0, GENERATOR_SHARE_LIMITS.maxLabelLength)),
      generatorPath: deps.getCanonicalPath() || "/generators",
      ...resolveShareImageFields(asset, deps.getOgImage(), isAdventure),
      silhouette: glyph?.id,
    };
    if (asset) metadata.illustrationId = asset.id;
    if (document.adventureTopology) {
      metadata.adventureTopology = document.adventureTopology;
    }
    const share = await deps.createShare({
      generatorId: generatorType,
      title: document.title,
      content: buildGeneratorMarkdown(document),
      ...(options?.isPublic !== undefined ? { isPublic } : {}),
      metadata,
    });
    const resolvedIsPublic = share.share.isPublic ?? isPublic;
    const resolvedModerationStatus =
      share.share.moderationStatus ?? (isPublic ? "approved" : "none");
    deps.onShareCreated({ generatorType, source });
    deps.onRecordShare?.({
      shareId: share.share.shareId,
      title: share.share.title,
      generatorId: share.share.generatorId,
      generatorTitle: deps.getGeneratorTitle?.(),
      hasDescriptiveMetadata: true,
      createdAt: share.share.createdAt,
      url: share.url,
      excerpt: share.share.metadata.description,
      managementToken: share.managementToken,
      isPublic: resolvedIsPublic,
      moderationStatus: resolvedModerationStatus,
    });
    return {
      url: share.url,
      title: document.title,
      text: share.share.metadata.description || "Created with Codex Cryptica",
      isPublic: resolvedIsPublic,
      moderationStatus: resolvedModerationStatus,
      generatorId: share.share.generatorId,
      cleanup: () => deps.revokeShare(share.share.shareId),
    };
  }

  return {
    prepareCurrentOutputShare: (
      document: GeneratorShareDocument,
      options?: GeneratorSharePrepareOptions,
    ) => prepareShare("current_output", document, options),
    prepareSessionEntityShare: (
      entity: SessionEntity,
      options?: GeneratorSharePrepareOptions,
    ) =>
      prepareShare(
        "session_hub_detail",
        {
          title: entity.title,
          summary: entity.summary,
          labels: entity.labels,
          visualCues: entity.visualCues,
          visualCueGroups: entity.visualCueGroups,
          curatedCues: entity.curatedCues,
          content: entity.content,
          lore: entity.lore,
          type: entity.type,
          summaryIncludedInContent: Boolean(
            entity.summary &&
            entity.content.trim().startsWith(`*${entity.summary.trim()}*`),
          ),
        },
        options,
      ),
  };
}
