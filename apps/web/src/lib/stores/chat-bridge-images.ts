import type { CommitEntityImage } from "chat-bridge-engine";
import type {
  VaultImageWriteTarget,
  VaultEntityImageWriterOptions,
} from "./chat-bridge-images-types";
import { prepareEntityForBridge } from "./chat-bridge-images-preparation";
import { createEntityImageAdder } from "./chat-bridge-images-add";
import { vaultEntityImageUpdater } from "./chat-bridge-images-update";
import { vaultEntityImageDetacher } from "./chat-bridge-images-detach";

/**
 * Vault-side `CommitEntityImage` implementation with collision-free OPFS writes,
 * 5 MiB post-transcode size enforcement, and full OPFS + in-memory rollback.
 */
export function vaultEntityImageWriter(
  notes: VaultImageWriteTarget,
  editing: (id: string) => boolean,
  options?: VaultEntityImageWriterOptions,
): CommitEntityImage {
  const commitUpdate = vaultEntityImageUpdater(notes, editing, options);
  const commitDetach = vaultEntityImageDetacher(notes, editing, options);

  return {
    prepareEntity: (entityId, current) =>
      prepareEntityForBridge(notes, editing, entityId, current),

    commitAdd: createEntityImageAdder(notes, editing, options),

    commitUpdate,
    commitDetach,
  };
}

export {
  type VaultImageWriteTarget,
  type UndoEntityImageTarget,
  type PreviousPrimaryFields,
  type AddedEntityImageUndoInfo,
  type UpdatedEntityImageUndoInfo,
  type DetachedEntityImageUndoInfo,
  type VaultEntityImageWriterOptions,
} from "./chat-bridge-images-types";
export { vaultEntityImageUpdater } from "./chat-bridge-images-update";
export { vaultEntityImageDetacher } from "./chat-bridge-images-detach";
export {
  undoAddedEntityImage,
  undoUpdatedEntityImage,
  undoDetachedEntityImage,
} from "./chat-bridge-images-undo";
