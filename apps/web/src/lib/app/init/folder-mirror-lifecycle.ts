import { onOpfsMutation } from "#lib/utils/opfs.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { folderMirrorStore } from "#lib/stores/vault/folder-mirror.svelte.js";

/**
 * Registers OPFS mutation observation and browser lifecycle drains for
 * opt-in local folder write-through mirroring (#5710).
 * Loaded dynamically from app-init so the `/` static entry graph stays lean.
 */
export function initializeFolderMirror(): () => void {
  const unsubOpfs = onOpfsMutation((event) => {
    void folderMirrorStore.enqueueMutation(event);
  });

  const hydrateAndDrainActive = () => {
    const activeVaultId = vault.activeVaultId;
    if (!activeVaultId) {
      void folderMirrorStore.hydrate(null);
      return;
    }
    void folderMirrorStore.hydrate(activeVaultId).then(() => {
      if (folderMirrorStore.autoMirrorEnabled) {
        return folderMirrorStore.drainVault(activeVaultId, {
          includeErrors: true,
        });
      }
      return undefined;
    });
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState !== "hidden") return;
    const activeVaultId = vault.activeVaultId;
    if (!activeVaultId) return;
    folderMirrorStore.cancelVault(activeVaultId);
    void folderMirrorStore.drainVault(activeVaultId, { includeErrors: false });
  };

  const handlePageHide = () => {
    const activeVaultId = vault.activeVaultId;
    if (!activeVaultId) return;
    folderMirrorStore.cancelVault(activeVaultId);
    void folderMirrorStore.drainVault(activeVaultId, { includeErrors: false });
  };

  const handleFocusOrOnline = () => {
    const activeVaultId = vault.activeVaultId;
    if (!activeVaultId) return;
    void folderMirrorStore.hydrate(activeVaultId);
  };

  hydrateAndDrainActive();
  window.addEventListener("vault-switched", hydrateAndDrainActive);
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("focus", handleFocusOrOnline);
  window.addEventListener("online", handleFocusOrOnline);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  return () => {
    unsubOpfs();
    window.removeEventListener("vault-switched", hydrateAndDrainActive);
    window.removeEventListener("pagehide", handlePageHide);
    window.removeEventListener("focus", handleFocusOrOnline);
    window.removeEventListener("online", handleFocusOrOnline);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    folderMirrorStore.destroy();
  };
}
