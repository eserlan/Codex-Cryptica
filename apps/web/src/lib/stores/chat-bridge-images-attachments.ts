import {
  isPlayerSafeEntity,
  type AddEntityImageInput,
  type EntityImageAttachment,
  type EntityImageProvenance,
  type EntityImageVisibility,
  type UpdateEntityImageInput,
} from "schema";
import type { StagedTransferPayload } from "chat-bridge-engine";
import type { SavedVaultImageResult } from "@codex/vault-engine";
import type { LocalEntity } from "./vault/types";
import type {
  VaultImageWriteTarget,
  VaultEntity,
} from "./chat-bridge-images-types";
import { sameAttachmentMetadata } from "./chat-bridge-images-state";

export function buildAttachment(params: {
  imageId: string;
  saved: SavedVaultImageResult;
  command: AddEntityImageInput;
  staged: StagedTransferPayload;
  visibility: EntityImageVisibility;
  now: number;
}): {
  attachment: EntityImageAttachment;
  mimeType: "image/webp" | "image/png" | "image/jpeg";
  width: number;
  height: number;
  sha256: string;
} {
  const mimeType = params.saved.mimeType ?? "image/webp";
  const width = params.saved.width ?? params.staged.asset.width;
  const height = params.saved.height ?? params.staged.asset.height;
  const sha256 = params.saved.sha256 ?? params.staged.asset.sourceSha256;
  const provenance: EntityImageProvenance = {
    ...(params.command.provenance ?? { kind: "unknown" }),
    sourceSha256: params.staged.asset.sourceSha256,
  };
  const attachment: EntityImageAttachment = {
    id: params.imageId,
    image: params.saved.image,
    ...pickOptionalEntries({ thumbnail: params.saved.thumbnail || undefined }),
    role: params.command.role,
    ...pickOptionalEntries({
      label: params.command.label,
      caption: params.command.caption,
      alt: params.command.alt,
    }),
    visibility: params.visibility,
    provenance,
    mimeType,
    width,
    height,
    sha256,
    createdAt: params.now,
    updatedAt: params.now,
  };
  return { attachment, mimeType, width, height, sha256 };
}

export function buildAddPatch(
  liveNow: VaultEntity,
  baseImages: EntityImageAttachment[],
  attachment: EntityImageAttachment,
  setAsPrimary: boolean,
): Partial<LocalEntity> {
  const patch: Partial<LocalEntity> = {
    images: [...baseImages, attachment],
    content: liveNow.content ?? "",
  };
  if (setAsPrimary) {
    patch.image = attachment.image;
    patch.thumbnail = attachment.thumbnail;
    patch.imageFocus = undefined;
    if (attachment.provenance?.kind !== "generated") {
      patch.imageArtDirection = undefined;
    }
  }
  return patch;
}

function resolveNullableText(
  incoming: string | null | undefined,
  existing: string | undefined,
): string | undefined {
  if (incoming === null) return undefined;
  return incoming ?? existing;
}

export function pickOptionalEntries<T extends object>(
  entries: Partial<T>,
): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(entries)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export function buildUpdatedAttachment(params: {
  previous: EntityImageAttachment;
  command: UpdateEntityImageInput;
  saved?: SavedVaultImageResult;
  staged?: StagedTransferPayload;
  visibility: EntityImageVisibility;
  provenance?: EntityImageProvenance;
  timestamp: number;
}): EntityImageAttachment {
  const {
    previous,
    command,
    saved,
    staged,
    visibility,
    provenance,
    timestamp,
  } = params;
  const mediaFields = saved
    ? {
        image: saved.image,
        thumbnail: saved.thumbnail,
        mimeType: saved.mimeType ?? ("image/webp" as const),
        width: saved.width ?? staged?.asset.width,
        height: saved.height ?? staged?.asset.height,
        sha256: saved.sha256 ?? staged?.asset.sourceSha256,
      }
    : {
        image: previous.image,
        thumbnail: previous.thumbnail,
        mimeType: previous.mimeType,
        width: previous.width,
        height: previous.height,
        sha256: previous.sha256,
      };
  const optional = pickOptionalEntries<EntityImageAttachment>({
    thumbnail: mediaFields.thumbnail,
    label: resolveNullableText(command.label, previous.label),
    caption: resolveNullableText(command.caption, previous.caption),
    alt: resolveNullableText(command.alt, previous.alt),
    provenance,
    imageFocus: previous.imageFocus,
    width: mediaFields.width,
    height: mediaFields.height,
    mimeType: mediaFields.mimeType,
    sha256: mediaFields.sha256,
  });

  return {
    id: previous.id,
    image: mediaFields.image,
    role: command.role ?? previous.role ?? "other",
    visibility,
    ...optional,
    createdAt: previous.createdAt,
    updatedAt: timestamp,
  };
}

export function resolveUpdatedVisibility(
  live: VaultEntity,
  notes: VaultImageWriteTarget,
  requested: EntityImageVisibility | undefined,
  previous: EntityImageVisibility | undefined,
): EntityImageVisibility {
  if (requested === undefined) return previous ?? "visible";
  const isParentHidden = !isPlayerSafeEntity(live, notes.defaultVisibility);
  return isParentHidden ? "hidden" : requested;
}

export function isEffectiveMetadataSame(
  prev: EntityImageAttachment,
  next: EntityImageAttachment,
  wasPrimary: boolean,
  isPrimary: boolean,
): boolean {
  return wasPrimary === isPrimary && sameAttachmentMetadata(prev, next);
}

export function buildUpdateEntityPatch(
  live: VaultEntity,
  baseImages: EntityImageAttachment[],
  targetIndex: number,
  nextAttachment: EntityImageAttachment,
  options: {
    wasPrimary: boolean;
    isPrimary: boolean;
    saved: boolean;
    setAsPrimary?: true;
  },
): { patch: Partial<LocalEntity>; writtenIndex: number } {
  const promotesCover = !options.wasPrimary && options.setAsPrimary === true;
  const { nextImages, writtenIndex } = replaceAttachmentInOrder(
    baseImages,
    targetIndex,
    nextAttachment,
    promotesCover,
  );
  const patch: Partial<LocalEntity> = {
    images: nextImages,
    content: live.content ?? "",
  };
  if (options.isPrimary && (options.saved || promotesCover)) {
    patch.image = nextAttachment.image;
    patch.thumbnail = nextAttachment.thumbnail;
    patch.imageFocus = nextAttachment.imageFocus;
    if (nextAttachment.provenance?.kind !== "generated") {
      patch.imageArtDirection = undefined;
    }
  }
  return { patch, writtenIndex };
}

function replaceAttachmentInOrder(
  baseImages: EntityImageAttachment[],
  targetIndex: number,
  nextAttachment: EntityImageAttachment,
  promotesCover: boolean,
) {
  const nextImages = [...baseImages];
  nextImages[targetIndex] = nextAttachment;
  let writtenIndex = targetIndex;
  if (promotesCover) {
    const firstSamePathIdx = nextImages.findIndex(
      (item, idx) => idx < targetIndex && item.image === nextAttachment.image,
    );
    if (firstSamePathIdx !== -1) {
      nextImages.splice(targetIndex, 1);
      nextImages.splice(firstSamePathIdx, 0, nextAttachment);
      writtenIndex = firstSamePathIdx;
    }
  }
  return { nextImages, writtenIndex };
}
