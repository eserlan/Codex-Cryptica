import { browser } from "$app/env";
import "../event-registrations";
import { requestPersistentStorage } from "#lib/utils/persistent-storage.js";
import { initOracleEventListeners } from "../../listeners/oracle-events";
import { initSessionJournalCapture } from "../../listeners/session-journal-events";
import { registerFlushSavesOnHide } from "./flush-saves-on-hide";
import {
  CHAT_BRIDGE_ACCEPTED_KEY,
  CHAT_BRIDGE_BACKGROUND_CHOICE_KEY,
  CHAT_BRIDGE_BACKGROUND_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_RECEIPTS_PREFIX,
  CHAT_BRIDGE_SHARE_KEY,
} from "#lib/config/chat-bridge.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";
import {
  browserSessionStorage,
  browserStorage,
} from "#lib/utils/runtime-deps.js";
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

  // Defer cloud-backup-sync and folder-mirror off the initial `/` static entry graph.
  let disposed = false;
  let cleanupCloudBackup: (() => void) | null = null;
  let cleanupCloudBackupChanges: (() => void) | null = null;
  let cleanupFolderMirror: (() => void) | null = null;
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
  void import("./folder-mirror-lifecycle")
    .then(({ initializeFolderMirror }) => {
      if (disposed) return;
      cleanupFolderMirror = initializeFolderMirror();
    })
    .catch((error) => {
      console.warn(
        "[FolderMirror] Failed to load folder mirror lifecycle",
        error,
      );
    });
  // Needed after a reload while sharing with ChatGPT, and when sharing may have
  // kept running in the background after the page was closed. Allow leaves the
  // first device key behind. The second is from before Allow covered that.
  let cancelChatBridge: (() => void) | null = null;
  let chatBridgeLoading = false;
  const loadChatBridge = () => {
    if (chatBridgeLoading || cancelChatBridge || disposed) return;
    chatBridgeLoading = true;
    void import("#lib/stores/chat-bridge.svelte.js")
      .then(({ chatBridgeStore }) => {
        if (!disposed) cancelChatBridge = chatBridgeStore.resume();
      })
      .catch((error) => {
        console.warn("[ChatBridge] Failed to resume sharing", error);
      });
  };
  const hasShared = !!(
    browserSessionStorage.getItem(CHAT_BRIDGE_SHARE_KEY) ||
    browserStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY) ||
    browserStorage.getItem(CHAT_BRIDGE_BACKGROUND_CHOICE_KEY)
  );
  if (hasShared) loadChatBridge();
  // Changes from ChatGPT can wait for any vault, long after sharing has ended.
  // Where sharing was used, more can arrive while this tab is open.
  let loadedChatChanges: {
    start: () => void;
    stop: () => void;
    clearForVault: (vaultId?: string) => void;
    pendingVaultId: string | null;
  } | null = null;
  let stopChatChanges: (() => void) | null = null;
  void Promise.all([
    entityDb.appSettings
      .where("key")
      .startsWith(CHAT_BRIDGE_CHANGES_PREFIX)
      .count(),
    hasShared || typeof entityDb.appSettings.get !== "function"
      ? Promise.resolve(undefined)
      : entityDb.appSettings
          .get(CHAT_BRIDGE_BACKGROUND_KEY)
          .catch(() => undefined),
  ])
    .then(async ([count, backgroundRow]) => {
      if (disposed) return;
      const hasBackgroundShare = Boolean(backgroundRow?.value);
      if (hasBackgroundShare) loadChatBridge();
      if (count === 0 && !hasShared && !hasBackgroundShare) return;
      const { chatBridgeChanges } =
        await import("#lib/stores/chat-bridge-changes.svelte.js");
      if (disposed) return;
      loadedChatChanges = chatBridgeChanges;
      chatBridgeChanges.start();
      stopChatChanges = () => chatBridgeChanges.stop();
    })
    .catch((error) => {
      console.warn("[ChatBridge] Failed to look for stored changes", error);
    });

  // Clear cached pending state synchronously when switching vaults so Save a
  // copy can never export a previous vault's queued changes.
  const onVaultSwitchedClearChanges = () => {
    if (!loadedChatChanges) return;
    if (loadedChatChanges.pendingVaultId !== (vault.activeVaultId ?? null)) {
      loadedChatChanges.clearForVault();
    }
  };
  window.addEventListener("vault-switched", onVaultSwitchedClearChanges);

  // Clean up any waiting chat-bridge changes and receipts when a vault is
  // deleted, even if that vault had no active share on this session.
  const unsubDeletedQueue = vaultEventBus.subscribe((event) => {
    if (event.type !== "VAULT_DELETED") return;
    loadedChatChanges?.clearForVault(event.vaultId);
    void import("#lib/stores/chat-bridge-changes.svelte.js")
      .then(({ chatBridgeChanges }) => {
        if (disposed) return;
        loadedChatChanges = chatBridgeChanges;
        chatBridgeChanges.clearForVault(event.vaultId);
      })
      .catch(() => undefined);
    void entityDb.appSettings
      .delete(CHAT_BRIDGE_CHANGES_PREFIX + event.vaultId)
      .catch(() => undefined);
    void entityDb.appSettings
      .delete(CHAT_BRIDGE_RECEIPTS_PREFIX + event.vaultId)
      .catch(() => undefined);
  }, "chat-bridge-changes-vault-deleted");

  return () => {
    disposed = true;
    window.removeEventListener("vault-switched", onVaultSwitchedClearChanges);
    unsubDeletedQueue();
    stopChatChanges?.();
    cancelChatBridge?.();
    unsubOracle();
    unsubJournalCapture();
    unsubFlushSaves();
    cleanupFolderMirror?.();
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
