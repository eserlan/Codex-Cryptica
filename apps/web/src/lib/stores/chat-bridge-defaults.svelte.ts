import { ChatBridgeBackground } from "#lib/services/chat-bridge-background.js";
import { onConnectedElsewhere } from "#lib/services/chat-bridge-tabs.js";
import { getConnectTurnstileToken } from "#lib/services/publishing/turnstile.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";
import { basePath } from "#lib/utils/base-path.js";
import {
  browserSessionStorage,
  browserStorage,
} from "#lib/utils/runtime-deps.js";
import { ChatBridgeConnection } from "chat-bridge-engine";
import { untrack } from "svelte";
import { chatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import { chatBridgeGrantsStore } from "./chat-bridge-grants.svelte";
import { defaultVerifyPreparedImage } from "./chat-bridge-image-preparation";
import {
  undoAddedEntityImage,
  undoDetachedEntityImage,
  undoUpdatedEntityImage,
  vaultEntityImageDetacher,
  vaultEntityImageUpdater,
  vaultEntityImageWriter,
} from "./chat-bridge-images";
import {
  createVaultMapImageWriter,
  undoMapImage,
} from "./chat-bridge-map-writer";
import { createVaultMapPreviewReader } from "./chat-bridge-maps";
import { createVaultNoteSource } from "./chat-bridge-note-source";
import {
  createVaultOutboundImageReader,
  encodeOutboundPreviewImage,
} from "./chat-bridge-outbound-images";
import { vaultRelationshipWriter } from "./chat-bridge-relationship-write";
import type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
import {
  vaultAliasWriter,
  vaultLabelWriter,
  vaultMover,
  vaultWriter,
} from "./chat-bridge-write";
import { entityEditingRegistry } from "./entity-editing-registry";
export const createChatBridgeDefaults = (): ChatBridgeStoreDependencies => ({
  prove: async () => ({ turnstile: await getConnectTurnstileToken() }),
  create: vaultCreator(vault, (id) => entityEditingRegistry.isEditing(id)),
  write: vaultWriter(vault, (id) => entityEditingRegistry.isEditing(id)),
  writeLabels: vaultLabelWriter(vault, (id) =>
    entityEditingRegistry.isEditing(id),
  ),
  writeAliases: vaultAliasWriter(vault, (id) =>
    entityEditingRegistry.isEditing(id),
  ),
  writeMove: vaultMover(vault, (id) => entityEditingRegistry.isEditing(id)),
  writeRelationship: vaultRelationshipWriter(vault, (id) =>
    entityEditingRegistry.isEditing(id),
  ),
  writeEntityImage: (callbacks) => {
    const editing = (id: string) => entityEditingRegistry.isEditing(id);
    return {
      ...vaultEntityImageWriter(vault, editing, callbacks),
      commitUpdate: vaultEntityImageUpdater(vault, editing, callbacks),
      commitDetach: vaultEntityImageDetacher(vault, editing, callbacks),
    };
  },
  writeMapImage: (onSaved) =>
    createVaultMapImageWriter({
      vault,
      readImage: createVaultOutboundImageReader({
        vault,
        isAiDisabled: () => discoveryPolicyStore.aiDisabled,
      }),
      onSaved,
    }),
  undoMapImage: (undo) => undoMapImage(vault, undo),
  undoEntityImage: (undo) =>
    undoAddedEntityImage(
      vault,
      (id) => entityEditingRegistry.isEditing(id),
      undo,
    ),
  undoUpdatedImage: (undo) =>
    undoUpdatedEntityImage(
      vault,
      (id) => entityEditingRegistry.isEditing(id),
      undo,
    ),
  undoDetachedImage: (undo) =>
    undoDetachedEntityImage(
      vault,
      (id) => entityEditingRegistry.isEditing(id),
      undo,
    ),
  source: createVaultNoteSource(vault, () => discoveryPolicyStore.aiDisabled),
  createBridge: (deps) => new ChatBridgeConnection(deps),
  onVaultOpening: (listener) =>
    vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_OPENING" || event.type === "VAULT_SWITCHED")
        listener(event.vaultId);
    }, "chat-bridge-vault-switch"),
  onVaultLoaded: (listener) =>
    vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_SWITCHED" || event.type === "SYNC_COMPLETE")
        listener(event.vaultId);
    }, "chat-bridge-vault-loaded"),
  onVaultDeleted: (listener) =>
    vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_DELETED") listener(event.vaultId);
    }, "chat-bridge-vault-deleted"),
  onWake,
  onHide,
  onConnectedElsewhere: (listener) => onConnectedElsewhere(listener),
  background: new ChatBridgeBackground(),
  changes: chatBridgeChanges,
  defaultVisibility: () => vault.defaultVisibility,
  isTabVisible: () =>
    typeof document === "undefined" || document.visibilityState === "visible",
  whenVaultReady,
  isAllowed: () =>
    featureFlags.isEnabled("chatBridge") && !discoveryPolicyStore.aiDisabled,
  notify: (message, type, action) =>
    notificationStore.notify(message, type, false, action),
  notifyEdit: (message, action) =>
    notificationStore.notifySeries("chatgpt", message, action),
  appOrigin: defaultAppUrl(),
  openTransferDialog: (transferId) =>
    modalUIStore.openImageTransfer(transferId),
  closeTransferDialog: () => modalUIStore.closeImageTransfer(),
  verifyPreparedImage: defaultVerifyPreparedImage,
  readEntityImageForExport: createVaultOutboundImageReader({
    vault,
    isAiDisabled: () => discoveryPolicyStore.aiDisabled,
  }),
  readMapForPreview: createVaultMapPreviewReader({
    vault,
    isAiDisabled: () => discoveryPolicyStore.aiDisabled,
  }),
  encodePreviewImage: encodeOutboundPreviewImage,
  tabStorage: browserSessionStorage,
  deviceStorage: browserStorage,
  grantsStore: chatBridgeGrantsStore,
});

function defaultAppUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const base = basePath();
    if (base.startsWith("/")) return `${window.location.origin}${base}`;
  } catch {
    // SvelteKit $app/paths runtime is absent in standalone unit tests.
  }
  return window.location.origin;
}

function onWake(listener: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === "visible") listener();
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) listener();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", listener);
  window.addEventListener("pageshow", onPageShow);
  // A phone thaws a frozen page here, before anything else happens.
  document.addEventListener("resume", listener);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", listener);
    window.removeEventListener("pageshow", onPageShow);
    document.removeEventListener("resume", listener);
  };
}

function onHide(listener: () => void): () => void {
  const onHidden = () => {
    if (document.visibilityState === "hidden") listener();
  };
  document.addEventListener("visibilitychange", onHidden);
  return () => document.removeEventListener("visibilitychange", onHidden);
}

function whenVaultReady(listener: () => void): () => void {
  let lastReadyVaultId: string | null = null;
  const stop = $effect.root(() => {
    $effect(() => {
      const readyVaultId =
        vault.isInitialized && vault.activeVaultId ? vault.activeVaultId : null;
      if (!readyVaultId) {
        lastReadyVaultId = null;
        return;
      }
      if (readyVaultId === lastReadyVaultId) return;
      lastReadyVaultId = readyVaultId;
      untrack(listener);
    });
  });
  return stop;
}
