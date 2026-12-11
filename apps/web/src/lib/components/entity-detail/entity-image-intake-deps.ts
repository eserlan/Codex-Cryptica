import { vault } from "#lib/stores/vault.svelte.js";
import { oracle } from "#lib/stores/oracle.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { saveEntityImageFile } from "./entity-image-file";
import type { ApplyEntityImageDeps } from "./entity-image-intake";

/** The vault, Oracle and notices behind a drop or paste onto an open entity. */
export function createEntityImageIntakeDeps(): ApplyEntityImageDeps {
  return {
    saveFile: (entityId, file) => saveEntityImageFile(entityId, file),
    // The vault copies a linked web image in when the host allows it.
    linkUrl: (entityId, url) => vault.updateEntity(entityId, { image: url }),
    getInternalImage: (id) =>
      oracle.messages.find((message) => message.id === id)?.imageBlob,
    notify: (message, type) => notificationStore.notify(message, type),
  };
}
