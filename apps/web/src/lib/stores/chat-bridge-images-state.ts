import {
  computeImageRevision,
  computeScopedImageRevision,
  isPlayerSafeEntity,
  resolveEntityImages,
  SCOPED_REVISION_PREFIX,
  type EntityImageAttachment,
  type EntityImageProvenance,
} from "schema";
import type { EntityImageSnapshot } from "chat-bridge-engine";
import type { LocalEntity } from "./vault/types";
import type {
  VaultImageWriteTarget,
  VaultEntity,
  PreviousPrimaryFields,
} from "./chat-bridge-images-types";

export function applyEntityPatch(
  live: VaultEntity,
  patch: Partial<LocalEntity>,
  timestamp: number,
): LocalEntity {
  const next = {
    ...live,
    ...patch,
    content: patch.content !== undefined ? patch.content : live.content,
    lore: patch.lore !== undefined ? patch.lore : live.lore,
    updatedAt: timestamp,
    modifiedAt: timestamp,
  } as LocalEntity;
  for (const key of Object.keys(patch) as (keyof LocalEntity)[]) {
    if (patch[key] === undefined) delete next[key];
  }
  return next;
}

export function toSnapshot(
  live: VaultEntity,
  defaultVisibility: "visible" | "hidden",
): EntityImageSnapshot {
  return {
    id: live.id,
    type: live.type,
    title: live.title,
    image: live.image,
    thumbnail: live.thumbnail,
    imageFocus: live.imageFocus,
    imageArtDirection: live.imageArtDirection,
    images: live.images ? live.images.map((item) => ({ ...item })) : undefined,
    createdAt: live.createdAt,
    updatedAt: live.updatedAt,
    hidden: !isPlayerSafeEntity(live, defaultVisibility),
  };
}

export function isVaultEntityReady(
  notes: Pick<
    VaultImageWriteTarget,
    "isInitialized" | "isGuest" | "activeVaultId" | "entities"
  >,
  entityId: string,
): boolean {
  return (
    notes.isInitialized &&
    !notes.isGuest &&
    Boolean(notes.activeVaultId) &&
    Object.hasOwn(notes.entities, entityId)
  );
}

export function cloneArtDirection(
  value: VaultEntity["imageArtDirection"],
): VaultEntity["imageArtDirection"] {
  if (!value) return undefined;
  return {
    ...value,
    ...(value.visualAnchors ? { visualAnchors: [...value.visualAnchors] } : {}),
  };
}

export function capturePrimaryFields(live: VaultEntity): PreviousPrimaryFields {
  return {
    image: live.image,
    thumbnail: live.thumbnail,
    imageFocus: live.imageFocus,
    imageArtDirection: cloneArtDirection(live.imageArtDirection),
  };
}

function stableSerializeRecord(obj: Record<string, unknown>): string {
  const sorted = Object.keys(obj)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      if (obj[key] !== undefined) acc[key] = obj[key];
      return acc;
    }, {});
  return JSON.stringify(sorted);
}

function sameOptionalRecord(
  a: object | undefined,
  b: object | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    stableSerializeRecord(a as Record<string, unknown>) ===
    stableSerializeRecord(b as Record<string, unknown>)
  );
}

export function samePrimaryFields(
  entity: Pick<
    VaultEntity,
    "image" | "thumbnail" | "imageFocus" | "imageArtDirection"
  >,
  expected: PreviousPrimaryFields,
): boolean {
  return (
    entity.image === expected.image &&
    entity.thumbnail === expected.thumbnail &&
    entity.imageFocus === expected.imageFocus &&
    sameOptionalRecord(entity.imageArtDirection, expected.imageArtDirection)
  );
}

export function cloneAttachment(
  item: EntityImageAttachment,
): EntityImageAttachment {
  return {
    ...item,
    ...(item.provenance ? { provenance: { ...item.provenance } } : {}),
  };
}

const attachmentValueKeys = [
  "id",
  "image",
  "thumbnail",
  "label",
  "caption",
  "alt",
  "imageFocus",
  "width",
  "height",
  "mimeType",
  "sha256",
  "createdAt",
  "updatedAt",
] as const satisfies readonly (keyof EntityImageAttachment)[];

export function sameAttachmentMetadata(
  a: EntityImageAttachment,
  b: EntityImageAttachment,
): boolean {
  return (
    (a.role ?? "other") === (b.role ?? "other") &&
    (a.visibility ?? "visible") === (b.visibility ?? "visible") &&
    ["label", "caption", "alt"].every(
      (key) =>
        a[key as "label" | "caption" | "alt"] ===
        b[key as "label" | "caption" | "alt"],
    ) &&
    sameProvenance(a.provenance, b.provenance)
  );
}

export function sameAttachmentState(
  a: EntityImageAttachment,
  b: EntityImageAttachment,
): boolean {
  return (
    attachmentValueKeys.every((key) => a[key] === b[key]) &&
    sameAttachmentMetadata(a, b)
  );
}

export function sameProvenance(
  a: EntityImageProvenance | undefined,
  b: EntityImageProvenance | undefined,
): boolean {
  return sameOptionalRecord(a, b);
}

async function resolveTargetForRevision(
  live: VaultEntity,
  expectedImageRevision: string,
  imageId: string,
  vaultId?: string | null,
): Promise<
  | {
      ok: true;
      liveRevision: string;
      target: ReturnType<typeof resolveEntityImages>[number];
    }
  | { ok: false; reason: string }
> {
  let liveRevision: string;
  if (expectedImageRevision.startsWith(SCOPED_REVISION_PREFIX)) {
    if (!vaultId) return { ok: false, reason: "conflict" };
    liveRevision = await computeScopedImageRevision(vaultId, live);
  } else {
    liveRevision = await computeImageRevision(live);
  }
  if (liveRevision !== expectedImageRevision.toLowerCase()) {
    return { ok: false, reason: "conflict" };
  }
  const target = resolveEntityImages(live).find((item) => item.id === imageId);
  if (!target) return { ok: false, reason: "image_not_found" };
  return { ok: true, liveRevision, target };
}

/** Recheck editing and revision together inside the conditional vault commit. */
export async function resolveEditableTarget(
  live: VaultEntity,
  editing: (id: string) => boolean,
  entityId: string,
  command: { expectedImageRevision: string; imageId: string },
  vaultId?: string | null,
) {
  if (editing(entityId)) return { ok: false as const, reason: "editing" };
  return resolveTargetForRevision(
    live,
    command.expectedImageRevision,
    command.imageId,
    vaultId,
  );
}
