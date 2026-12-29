import {
  MAX_ENTITY_IMAGES,
  type DetachEntityImageOutput,
  type EntityImageAttachment,
  type EntityImageMutationErrorCode,
  type UpdateEntityImageOutput,
} from "schema";
import type { EntityImageMutationResult } from "chat-bridge-engine";
import type { VaultImageWriteTarget } from "./chat-bridge-images-types";
import { pickOptionalEntries } from "./chat-bridge-images-attachments";

function mapAbortedAddOutcome(reason: string): {
  outcome: "unavailable" | "editing" | "conflict" | "invalid";
  code?: EntityImageMutationErrorCode;
  message: string;
} {
  if (reason === "editing") {
    return {
      outcome: "editing",
      message:
        "Entry was opened for editing while saving the image. Newly written files were rolled back; stage a new transfer when done.",
    };
  }
  if (reason === "conflict") {
    return {
      outcome: "conflict",
      message:
        "Entity images changed while saving the image. Newly written files were rolled back; read list_entity_images and stage a new transfer.",
    };
  }
  if (reason === "image_not_found") {
    return {
      outcome: "invalid",
      code: "image_not_found",
      message:
        "Nothing was changed. No image attachment with that ID exists on this entry.",
    };
  }
  if (reason === "capacity_exceeded") {
    return {
      outcome: "conflict",
      code: "capacity_exceeded",
      message: `Entity already has the maximum of ${MAX_ENTITY_IMAGES} images.`,
    };
  }
  if (reason === "concurrent-memory-change") {
    return {
      outcome: "conflict",
      message:
        "Entry changed concurrently while preparing the image attachment. Newly written files were rolled back; read list_entity_images and stage a new transfer.",
    };
  }
  return {
    outcome: "unavailable",
    code: "persistence_failed",
    message:
      "Active vault or share changed while saving the image. Newly written files were rolled back; stage a new transfer to retry.",
  };
}

export function resolveAbortMapping(
  notes: VaultImageWriteTarget,
  startingVaultId: string,
  entityId: string,
  reason: string,
  current: () => boolean,
  editing: (id: string) => boolean,
) {
  const isNowEditing =
    reason === "not-allowed" &&
    notes.activeVaultId === startingVaultId &&
    current() &&
    editing(entityId);
  return mapAbortedAddOutcome(isNowEditing ? "editing" : reason);
}

export const UNKNOWN_SAVE_RESULT: EntityImageMutationResult = {
  outcome: "unknown",
  message:
    "The image attachment may have been saved to the vault. Read list_entity_images before retrying.",
};

export function buildUpdateSuccessOutput(
  entityId: string,
  imageRevision: string,
  attachment: EntityImageAttachment,
  options: {
    outcome: "saved" | "no_change";
    replacedBytes: boolean;
    provenanceReset: boolean;
    isPrimary: boolean;
  },
): UpdateEntityImageOutput {
  type SuccessUpdate = Extract<UpdateEntityImageOutput, { entityId: string }>;
  const extra = pickOptionalEntries<SuccessUpdate>({
    provenanceReset: options.provenanceReset ? true : undefined,
    mimeType: attachment.mimeType,
    width: attachment.width,
    height: attachment.height,
    sourceSha256: attachment.provenance?.sourceSha256,
    sha256: attachment.sha256,
    message:
      options.replacedBytes && options.provenanceReset
        ? "Replaced image bytes; previous provenance was cleared and reset to 'unknown'."
        : undefined,
  });
  return {
    outcome: options.outcome,
    entityId,
    imageId: attachment.id,
    imageRevision,
    replacedBytes: options.replacedBytes,
    isPrimary: options.isPrimary,
    role: attachment.role ?? "other",
    visibility: attachment.visibility ?? "visible",
    ...extra,
  };
}

export const UNKNOWN_UPDATE_RESULT: UpdateEntityImageOutput = {
  outcome: "unknown",
  message:
    "The image update may have been saved to the vault. Read list_entity_images before retrying.",
};

export const UNKNOWN_DETACH_RESULT: DetachEntityImageOutput = {
  outcome: "unknown",
  message:
    "The image detach may have been saved to the vault. Read list_entity_images before retrying.",
};
