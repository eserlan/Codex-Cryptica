import { browser } from "$app/env";
import "../event-registrations";
import { requestPersistentStorage } from "#lib/utils/persistent-storage.js";
import { initOracleEventListeners } from "../../listeners/oracle-events";
import { initSessionJournalCapture } from "../../listeners/session-journal-events";
import { registerFlushSavesOnHide } from "./flush-saves-on-hide";
import { vault } from "#lib/stores/vault.svelte.js";
import { registerGlobalErrorListeners } from "./global-errors";
import { registerVaultSwitchListener } from "./vault-switch";

/**
 * Sets up global error and rejection handlers.
 * Returns a cleanup function.
 */
export function initializeGlobalListeners(_calendarStore?: any) {
  if (!browser) return () => {};

  // OPFS and IndexedDB share one evictable origin bucket unless we ask for a
  // persistence grant, which nothing did until #2619.
  void requestPersistentStorage();

  // Initialize Oracle action listeners
  const unsubOracle: () => void = initOracleEventListeners();
  // Rolls, draws and table results go into the active Session Journal.
  const unsubJournalCapture: () => void = initSessionJournalCapture();

  const cleanupErrors = registerGlobalErrorListeners();
  const cleanupVaultSwitch = registerVaultSwitchListener();

  // Debounced entity writes are otherwise lost if the app closes inside the
  // debounce window — see #2584.
  const unsubFlushSaves = registerFlushSavesOnHide({
    flushPendingSaves: () => vault.flushPendingSaves(),
  });

  // Defer cloud-backup-sync off the initial `/` static entry graph.
  let disposed = false;
  let cleanupCloudBackup: (() => void) | null = null;
  let cleanupCloudBackupChanges: (() => void) | null = null;
  void import("./cloud-backup-lifecycle")
    .then(({ initializeCloudBackup, registerCloudBackupChanges }) => {
      if (disposed) return;
      cleanupCloudBackup = initializeCloudBackup();
      cleanupCloudBackupChanges = registerCloudBackupChanges();
    })
    .catch((error) => {
      console.warn(
        "[CloudBackup] Failed to load cloud backup lifecycle",
        error,
      );
    });

  return () => {
    disposed = true;
    unsubOracle();
    unsubJournalCapture();
    unsubFlushSaves();
    cleanupCloudBackupChanges?.();
    cleanupCloudBackup?.();
    cleanupErrors();
    cleanupVaultSwitch();
  };
}

export { bootSystem } from "./core-boot";
export { setupWindowGlobals } from "./window-globals";

export {
  collectVaultShellUrls,
  registerServiceWorker,
  type VaultServiceWorkerSession,
} from "./service-worker";
