import {
  normalizeEntityImagesForWrite,
  type EntityImageAttachment,
  type UpdateEntityImageInput,
} from "schema";
import type { StagedTransferPayload } from "chat-bridge-engine";
import type { SavedVaultImageResult } from "@codex/vault-engine";
import type { LocalEntity } from "./vault/types";
import type {
  VaultImageWriteTarget,
  VaultEntity,
  PreparedUpdateCommit,
} from "./chat-bridge-images-types";
import {
  applyEntityPatch,
  capturePrimaryFields,
  cloneAttachment,
  resolveEditableTarget,
} from "./chat-bridge-images-state";
import { resolveUpdatedProvenance } from "./chat-bridge-images-provenance";
import {
  buildUpdatedAttachment,
  resolveUpdatedVisibility,
  isEffectiveMetadataSame,
  buildUpdateEntityPatch,
} from "./chat-bridge-images-attachments";

export async function prepareUpdateCommit(
  live: VaultEntity,
  params: {
    notes: VaultImageWriteTarget;
    editing: (id: string) => boolean;
    entityId: string;
    command: UpdateEntityImageInput;
    saved?: SavedVaultImageResult;
    staged?: StagedTransferPayload;
    timestamp: number;
  },
): Promise<
  | {
      ok: true;
      next: LocalEntity;
      patch: Partial<LocalEntity>;
      meta: PreparedUpdateCommit;
    }
  | { ok: false; reason: string; meta?: PreparedUpdateCommit }
> {
  const found = await resolveEditableTarget(
    live,
    params.editing,
    params.entityId,
    params.command,
    params.notes.activeVaultId,
  );
  if (!found.ok) return found;

  let baseImages: EntityImageAttachment[];
  try {
    baseImages = normalizeEntityImagesForWrite(live, params.timestamp);
  } catch {
    return { ok: false, reason: "capacity_exceeded" };
  }
  const targetIndex = baseImages.findIndex(
    (item) => item.id === params.command.imageId,
  );
  if (targetIndex === -1) return { ok: false, reason: "image_not_found" };

  const previousAttachment = cloneAttachment(baseImages[targetIndex]);
  const wasPrimary = found.target.isPrimary;
  const isPrimary = wasPrimary || params.command.setAsPrimary === true;
  const visibility = resolveUpdatedVisibility(
    live,
    params.notes,
    params.command.visibility,
    previousAttachment.visibility,
  );
  const { provenance, provenanceReset } = resolveUpdatedProvenance(
    previousAttachment.provenance,
    params.command,
    params.staged,
  );
  const nextAttachment = buildUpdatedAttachment({
    previous: previousAttachment,
    command: params.command,
    saved: params.saved,
    staged: params.staged,
    visibility,
    provenance,
    timestamp: params.timestamp,
  });

  if (
    !params.saved &&
    isEffectiveMetadataSame(
      previousAttachment,
      nextAttachment,
      wasPrimary,
      isPrimary,
    )
  ) {
    return prepareUnchangedUpdate(live, previousAttachment, targetIndex, found);
  }

  const { patch, writtenIndex } = buildUpdateEntityPatch(
    live,
    baseImages,
    targetIndex,
    nextAttachment,
    {
      wasPrimary,
      isPrimary,
      saved: Boolean(params.saved),
      setAsPrimary: params.command.setAsPrimary,
    },
  );
  const promotesCover = !wasPrimary && params.command.setAsPrimary === true;
  const next = applyEntityPatch(live, patch, params.timestamp);

  return {
    ok: true,
    next,
    patch,
    meta: {
      entityTitle: live.title,
      previousAttachment,
      attachment: nextAttachment,
      previousPrimary: capturePrimaryFields(live),
      writtenPrimary: capturePrimaryFields(next),
      changedPrimary: promotesCover || (wasPrimary && Boolean(params.saved)),
      wasLegacyVirtual: Boolean(found.target.isLegacyVirtual),
      previousIndex: targetIndex,
      writtenIndex,
      provenanceReset,
    },
  };
}

function prepareUnchangedUpdate(
  live: VaultEntity,
  previousAttachment: EntityImageAttachment,
  targetIndex: number,
  found: Extract<
    Awaited<ReturnType<typeof resolveEditableTarget>>,
    { ok: true }
  >,
): { ok: false; reason: string; meta: PreparedUpdateCommit } {
  return {
    ok: false,
    reason: "no_change",
    meta: {
      entityTitle: live.title,
      previousAttachment,
      attachment: previousAttachment,
      previousPrimary: capturePrimaryFields(live),
      writtenPrimary: capturePrimaryFields(live),
      changedPrimary: false,
      wasLegacyVirtual: Boolean(found.target.isLegacyVirtual),
      previousIndex: targetIndex,
      writtenIndex: targetIndex,
      provenanceReset: false,
      noChangeRevision: found.liveRevision,
      noChangeIsPrimary: found.target.isPrimary,
    },
  };
}
