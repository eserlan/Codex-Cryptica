import { MAX_IMAGE_TRANSFER_STORED_BYTES } from "schema";
import type {
  EntityImageMutationResult,
  PrepareEntityImageResult,
} from "chat-bridge-engine";
import type { VaultImageWriteTarget } from "./chat-bridge-images-types";
import { toSnapshot, isVaultEntityReady } from "./chat-bridge-images-state";

function checkEntityPrepBlocker(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  current: () => boolean,
  requireVerified: boolean,
): PrepareEntityImageResult | null {
  if (!current() || !notes.isInitialized || notes.isGuest) {
    return {
      ok: false,
      outcome: "unavailable",
      message: "Nothing was changed. The vault is not available.",
    };
  }
  if (!Object.hasOwn(notes.entities, entityId)) {
    return {
      ok: false,
      outcome: "invalid",
      message:
        "Nothing was changed. No entity with that ID exists in the active vault.",
    };
  }
  if (editing(entityId)) {
    return {
      ok: false,
      outcome: "editing",
      message: "Nothing was changed. This entry is currently open for editing.",
    };
  }
  if (
    requireVerified &&
    (!notes.activeVaultId || !notes.isContentVerified(entityId))
  ) {
    return {
      ok: false,
      outcome: "unavailable",
      message:
        "Nothing was changed. The entry could not be verified for saving.",
    };
  }
  return null;
}

export function validatePreCommitState(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  stagedBytes: number,
  current: () => boolean,
): EntityImageMutationResult | null {
  if (
    !current() ||
    !isVaultEntityReady(notes, entityId) ||
    !notes.isContentVerified(entityId)
  ) {
    return {
      outcome: "unavailable",
      code: "persistence_failed",
      message:
        "Could not save image attachment because the vault is unavailable. Stage a new image transfer to retry.",
    };
  }
  if (editing(entityId)) {
    return {
      outcome: "editing",
      message:
        "Nothing was changed. This entry is currently open for editing; stage a new image transfer when done.",
    };
  }
  if (stagedBytes > MAX_IMAGE_TRANSFER_STORED_BYTES) {
    return {
      outcome: "unavailable",
      code: "converted_exceeds_backup_limit",
      message:
        "Converted image exceeds the 5 MiB vault backup limit. Stage a smaller image and try again.",
    };
  }
  return null;
}

export async function prepareEntityForBridge(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  entityId: string,
  current: () => boolean,
): Promise<PrepareEntityImageResult> {
  const preBlocker = checkEntityPrepBlocker(
    notes,
    editing,
    entityId,
    current,
    false,
  );
  if (preBlocker) return preBlocker;

  await notes.loadEntityContent(entityId);

  const postBlocker = checkEntityPrepBlocker(
    notes,
    editing,
    entityId,
    current,
    true,
  );
  if (postBlocker) return postBlocker;

  return {
    ok: true,
    snapshot: toSnapshot(notes.entities[entityId], notes.defaultVisibility),
  };
}
