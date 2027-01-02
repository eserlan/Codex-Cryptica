import {
  CHAT_BRIDGE_DIRECT_IMAGE_CHOICE_KEY,
  CHAT_BRIDGE_OLD_PASSWORD_KEY,
  CHAT_BRIDGE_OUTBOUND_IMAGE_CHOICE_KEY,
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
  chatClientName,
} from "#lib/config/chat-bridge.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import {
  InMemoryTransferSessionStore,
  type BridgeState,
  type SavedShare,
  type StoredChange,
  type SubmitTransferBytesResult,
  type TransferSessionRecord,
  type TransferSessionStore,
  type VaultAccessProvider,
  type VaultAccessStatus,
} from "chat-bridge-engine";
import {
  createChatBridgeVaultAccess,
  getAuthorisedVaultIds,
} from "./chat-bridge-access";
import { type TabHolderState } from "#lib/services/chat-bridge-tab-handoff.js";
import { ChatBridgeBackgroundSharing } from "./chat-bridge-background-sharing.svelte";
import { registerChatBridgeImageTransferHandler } from "./chat-bridge-changes.svelte";
import { createChatBridgeCommits } from "./chat-bridge-commits";
import {
  ChatBridgeConsent,
  type ChatBridgeConsentDetails,
} from "./chat-bridge-consent";
import { createChatBridgeDefaults } from "./chat-bridge-defaults.svelte";
import { runSerializedVerify } from "./chat-bridge-image-preparation";
import { endMessage } from "./chat-bridge-messages";
import { ChatBridgeTransfers } from "./chat-bridge-transfers";
import type { Bridge, ChatBridgeStoreDependencies } from "./chat-bridge-types";
export { endMessage } from "./chat-bridge-messages";
export { createVaultNoteSource } from "./chat-bridge-note-source";
export type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
function parseShare(raw: string | null): SavedShare | null {
  try {
    const share = JSON.parse(raw ?? "null") as SavedShare | null;
    return share?.key && share.grant?.vaultId ? share : null;
  } catch {
    return null;
  }
}

/**
 * The live connection with a chat app. It outlives the Settings window, so it also
 * tells the user when a client pairs and when sharing ends by itself.
 */
export class ChatBridgeStore {
  state = $state.raw<BridgeState>() as BridgeState;
  readonly transfers: TransferSessionStore;
  /** The connected chat app, or the last one after it has ended. */
  clientName = $state(chatClientName());
  pendingImageTransfers = $state.raw<TransferSessionRecord[]>([]);
  private readonly bridge: Bridge;
  private readonly consent: ChatBridgeConsent;
  private readonly backgroundSharing: ChatBridgeBackgroundSharing;
  private readonly imageTransfers: ChatBridgeTransfers;
  private readonly deps: ChatBridgeStoreDependencies;
  private readonly vaultAccessProvider: VaultAccessProvider;
  /** Switched on in Settings, back when images had switches of their own. */
  private directImageTransfer = $state(false);
  private outboundImageExport = $state(false);
  /** Whether Allow covered everything for the share that runs here. */
  private isAccepted = $state(false);
  /** The share this tab holds, for as long as it runs. */
  private share: SavedShare | null = null;
  private stopListening: (() => void) | null = null;
  private stopWatching: (() => void) | null = null;
  private stopWake: (() => void) | null = null;
  private stopVaultLoaded: (() => void) | null = null;
  private retryResume: (() => void) | null = null;
  /** Until the relay accepts a new share, unlike one that is picked up. */
  private isStarting = false;
  /** Settles once the user has answered about notifications. */
  private asked: Promise<void> = Promise.resolve();

  constructor(deps: Partial<ChatBridgeStoreDependencies> = {}) {
    this.deps = { ...createChatBridgeDefaults(), ...deps };
    this.consent = new ChatBridgeConsent(this.deps);
    this.transfers = this.deps.transfers ?? new InMemoryTransferSessionStore();
    this.imageTransfers = new ChatBridgeTransfers(this.deps, this.transfers, {
      share: () => this.share,
      clientName: () => this.clientName,
      allowsDirectImages: () => this.isAccepted || this.directImageTransfer,
      openImageTransfer: (id) => this.openImageTransfer(id),
      setPending: (pending) => {
        this.pendingImageTransfers = pending;
      },
    });
    this.backgroundSharing = new ChatBridgeBackgroundSharing(this.deps, {
      share: () => this.share,
      isAccepted: () => this.isAccepted,
      asked: () => this.asked,
      bridgeState: () => this.state,
    });
    if (!deps.changes) {
      registerChatBridgeImageTransferHandler((change) =>
        this.adoptPendingTransfer(change),
      );
    }
    this.vaultAccessProvider = createChatBridgeVaultAccess(
      this.deps,
      () => this.share,
    );
    this.bridge = this.deps.createBridge({
      relayUrl: CHAT_BRIDGE_RELAY_URL,
      clientVersion:
        typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : undefined,
      beforeReply: async () => {
        await this.deps.changes.settle?.();
      },
      source: this.deps.source,
      vaultAccess: this.vaultAccessProvider,
      getAuthorisedVaultIds: () => getAuthorisedVaultIds(this.deps, this.share),
      transfers: this.transfers,
      appOrigin: this.deps.appOrigin,
      isGrantAllowed: (share, write) =>
        !featureFlags.isEnabled("chatBridgeMultiVault") ||
        !!this.deps.grantsStore?.allowsSessionVault(
          share.key,
          share.grant.vaultId,
          write,
        ),
      isForeground: () =>
        this.deps.isTabVisible
          ? this.deps.isTabVisible()
          : typeof document === "undefined" ||
            document.visibilityState === "visible",
      allowDirectImageTransfer: () =>
        this.isAccepted || this.directImageTransfer,
      allowOutboundImageExport: () =>
        (this.isAccepted || this.outboundImageExport) && this.deps.isAllowed(),
      readEntityImageForExport: this.deps.readEntityImageForExport,
      readMapForPreview: this.deps.readMapForPreview,
      encodePreviewImage: this.deps.encodePreviewImage,
      onTransferRequested: (transfer) =>
        this.imageTransfers.handleTransferRequested(transfer),
      ...createChatBridgeCommits(this.deps, () => this.clientName),
      onTransferReady: (transfer) =>
        this.imageTransfers.handleTransferReady(transfer),
      verifyPreparedImage: this.deps.verifyPreparedImage
        ? (rawBytes, meta) =>
            runSerializedVerify(() =>
              this.deps.verifyPreparedImage!(rawBytes, meta),
            )
        : undefined,
      onChange: (state) => this.handleChange(state),
      remember: (share) => this.remember(share),
    });
    this.state = this.bridge.state;
    this.deps.deviceStorage.removeItem(CHAT_BRIDGE_OLD_PASSWORD_KEY);
    this.directImageTransfer =
      this.deps.deviceStorage.getItem(CHAT_BRIDGE_DIRECT_IMAGE_CHOICE_KEY) ===
      "on";
    this.outboundImageExport =
      this.deps.deviceStorage.getItem(CHAT_BRIDGE_OUTBOUND_IMAGE_CHOICE_KEY) ===
      "on";
  }

  /** Whether Allow covered images. It did not when older ones were made. */
  get includesImages(): boolean {
    return (
      this.isAccepted || (this.directImageTransfer && this.outboundImageExport)
    );
  }

  /**
   * Called after Allow, which covers everything that its window lists. Kept for
   * this share only, as another tab can hold one that was allowed less.
   */
  acceptAll(consent?: ChatBridgeConsentDetails): void {
    if (!this.share) return;
    this.consent.accept(this.share.key);
    this.isAccepted = true;
    this.consent.record(this.share, this.state.client, consent);
  }

  get isActive(): boolean {
    return this.state.status !== "off" && this.state.status !== "ended";
  }

  get selectedVaultId(): string | null | undefined {
    return this.state.selectedVaultId;
  }

  async getVaultAvailability(vaultId: string): Promise<VaultAccessStatus> {
    return this.vaultAccessProvider.getAvailability(vaultId);
  }

  /** Call straight from a click, because the browser may ask for permission. */
  async start(): Promise<void> {
    // First, while the click still counts. Refusing only costs the background.
    this.asked = this.deps.background.askPermission().catch(() => undefined);
    void this.deps.grantsStore?.ensureInitialized().catch(() => undefined);
    this.listen();
    this.isStarting = true;
    await this.bridge.start(this.deps.prove);
  }

  /**
   * Picks up the share this tab held before it was reloaded, or one that kept
   * running in the background after its page was closed. Retries on wake or
   * vault load until a share is active or the listener is cancelled.
   */
  resume(): () => void {
    this.watchDeletions();
    void this.deps.grantsStore?.ensureInitialized().catch(() => undefined);
    let cancelled = false;
    let finding = false;
    const tryPickup = () => {
      if (cancelled || this.isActive || finding) return;
      const saved = this.deps.tabStorage.getItem(CHAT_BRIDGE_SHARE_KEY);
      const share = parseShare(saved);
      if (share) return this.pickUp(share);
      finding = true;
      void this.deps.background.findAbandoned().then(
        (found) => {
          finding = false;
          if (found && !cancelled && !this.isActive) this.pickUp(found);
        },
        () => {
          finding = false;
        },
      );
    };
    this.retryResume = tryPickup;
    this.ensureWakeAndLoaded();
    const stopReady = this.deps.whenVaultReady(tryPickup);
    return () => {
      cancelled = true;
      if (this.retryResume === tryPickup) this.retryResume = null;
      stopReady?.();
      if (!this.stopListening && !this.retryResume) {
        this.releaseWakeAndLoaded();
      }
    };
  }

  /** The bridge pauses the share by itself when another vault is open. */
  private pickUp(share: SavedShare): void {
    if (this.isActive) return;
    this.listen();
    this.bridge.resume(share);
    if (!this.deps.isAllowed()) this.bridge.disconnect();
  }

  get background() {
    return this.backgroundSharing.background;
  }
  turnOnBackground(): Promise<void> {
    return this.backgroundSharing.turnOnBackground();
  }

  /** One chat app at a time, so a newer connection ends this one. */
  private giveWay(): void {
    if (!this.isActive) return;
    this.disconnect();
    this.deps.notify(
      `${this.clientName} was disconnected here, because you made a new connection in another tab.`,
      "info",
    );
  }

  disconnect(connectionId?: string): void {
    if (
      connectionId !== undefined &&
      (!this.isActive || this.share?.key.split(".")[0] !== connectionId)
    ) {
      return;
    }
    this.imageTransfers.purgeActiveTransfers("cancelled");
    this.bridge.revokeOutboundImageExport();
    this.bridge.disconnect();
  }

  getImageTransfer(transferId: string): TransferSessionRecord | null {
    return this.imageTransfers.getImageTransfer(transferId);
  }
  openImageTransfer(transferId: string): void {
    this.imageTransfers.openImageTransfer(transferId);
  }
  dismissImageTransferDialog(transferId?: string): void {
    this.imageTransfers.dismissImageTransferDialog(transferId);
  }
  handleHandoffParam(transferId: string): void {
    this.imageTransfers.handleHandoffParam(transferId);
  }
  submitImageTransferFile(
    transferId: string,
    file: Blob,
  ): Promise<SubmitTransferBytesResult> {
    return this.imageTransfers.submitImageTransferFile(transferId, file);
  }
  cancelImageTransfer(transferId: string): void {
    this.imageTransfers.cancelImageTransfer(transferId);
  }
  adoptPendingTransfer(
    change: Extract<StoredChange, { kind: "image-transfer" }>,
  ): boolean {
    return this.imageTransfers.adoptPendingTransfer(change);
  }

  /** For good, as a share can live on in the service worker or another tab. */
  private watchDeletions(): void {
    this.stopWatching ??= this.deps.onVaultDeleted((vaultId) => {
      this.bridge.vaultDeleted(vaultId);
      void this.deps.background.vaultDeleted(vaultId).catch(() => undefined);
      void this.deps.grantsStore
        ?.handleVaultDeleted(vaultId)
        .catch(() => undefined);
    });
  }

  private ensureWakeAndLoaded(): void {
    this.stopVaultLoaded ??= this.deps.onVaultLoaded((vaultId) => {
      if (this.isActive) {
        if (
          vaultId === undefined ||
          vaultId === this.deps.source.activeVaultId()
        ) {
          this.bridge.vaultReady();
        }
        return;
      }
      this.retryResume?.();
    });
    this.stopWake ??= this.deps.onWake(() => {
      if (this.isActive) {
        this.transfers.sweepExpired(Date.now());
        this.imageTransfers.syncPendingTransfers();
        this.bridge.reconnect();
        void this.backgroundSharing.refreshAddress();
        void this.deps.grantsStore?.flushPendingSyncs().catch(() => undefined);
        return;
      }
      this.retryResume?.();
    });
  }

  private releaseWakeAndLoaded(): void {
    this.stopVaultLoaded?.();
    this.stopVaultLoaded = null;
    this.stopWake?.();
    this.stopWake = null;
  }

  private holderState(): TabHolderState {
    const targetVaultId =
      this.share?.grant.vaultId ?? this.state.grant?.vaultId;
    const connected =
      this.state.status === "paired" ||
      this.state.status === "waiting-for-client";
    const paused = Boolean(this.state.paused);
    const activeOnVault =
      !paused &&
      Boolean(targetVaultId) &&
      this.deps.source.activeVaultId() === targetVaultId;
    return { activeOnVault, paused, connected };
  }

  private listen(): void {
    this.watchDeletions();
    this.ensureWakeAndLoaded();
    if (this.stopListening) return;
    // It keeps running after the share ends, as something may still wait.
    this.deps.changes.start();
    const stops = [
      this.deps.onVaultOpening((vaultId) => {
        if (this.share && this.share.grant.vaultId !== vaultId)
          this.imageTransfers.purgeActiveTransfers("cancelled");
        this.bridge.checkVault(vaultId);
      }),
      this.deps.onHide(() => this.backgroundSharing.refreshBackground()),
      this.deps.onConnectedElsewhere(() => this.giveWay()),
      this.deps.background.hold(() => this.holderState()),
    ];
    this.stopListening = () => {
      stops.forEach((stop) => stop?.());
      if (!this.retryResume) this.releaseWakeAndLoaded();
    };
  }

  private remember(share: SavedShare | null): void {
    const { tabStorage } = this.deps;
    if (!share) return tabStorage.removeItem(CHAT_BRIDGE_SHARE_KEY);
    tabStorage.setItem(CHAT_BRIDGE_SHARE_KEY, JSON.stringify(share));
    const isRenewed = this.share?.key === share.key;
    this.share = share;
    if (share.client) this.clientName = share.client;
    this.isAccepted = this.consent.includes(share.key);
    if (!isRenewed) void this.deps.changes.save?.();
    if (isRenewed) {
      void this.deps.grantsStore
        ?.renewConnectionExpiry(share.key, share.grant.expiresAt)
        .catch(() => undefined);
      return this.backgroundSharing.refreshBackground();
    }
    this.backgroundSharing.reset();
    void this.backgroundSharing.restoreBackground(share, this.isStarting);
    this.isStarting = false;
  }

  private handleChange(next: BridgeState): void {
    const before = this.state;
    this.state = next;
    if (next.client) this.clientName = next.client;
    if (before.grant && next.grant && !before.paused !== !next.paused)
      this.handlePause(next);
    this.notifyConnected(before, next);
    if (next.status === "ended") this.handleEnded(before, next);
  }

  private notifyConnected(before: BridgeState, next: BridgeState): void {
    if (next.client && !before.client && !next.paused) {
      this.deps.notify(
        next.canWrite
          ? `${next.client} can now read and edit this vault.`
          : `${next.client} can now read this vault.`,
        "info",
      );
    }
  }

  private handlePause({ paused, client }: BridgeState): void {
    this.backgroundSharing.refreshBackground();
    // Nobody uses the vault yet, so there is nothing to tell.
    if (!client) return;
    this.deps.notify(
      paused
        ? `${this.clientName} is paused while another vault is open. It continues when you open the connected vault again.`
        : `${this.clientName} can use this vault again.`,
      "info",
    );
  }

  private handleEnded(before: BridgeState, next: BridgeState): void {
    this.imageTransfers.purgeActiveTransfers(
      next.endReason === "expired" ? "expired" : "cancelled",
    );
    this.isStarting = false;
    this.stopListening?.();
    this.stopListening = null;
    const ended = this.share;
    this.share = null;
    this.backgroundSharing.reset();
    // The tab that took over uses the same share, so leave that one alone.
    this.isAccepted = false;
    if (ended) this.forgetEndedShare(ended, next);
    // Ending it yourself, or failing to start, is already on screen.
    if (
      before.grant !== null &&
      next.endReason &&
      next.endReason !== "disconnected"
    ) {
      this.deps.notify(
        endMessage(next.endReason, this.clientName, next.endDetail),
        "error",
      );
    }
  }
  private forgetEndedShare(ended: SavedShare, next: BridgeState): void {
    if (next.endReason === "opened-elsewhere") return;
    this.consent.forget(ended.key);
    void this.deps.background.forget(ended.key).catch(() => undefined);
    if (next.endReason !== "vault-deleted") {
      const reason =
        next.endReason === "expired" ? "expired" : "connection_disconnected";
      void this.deps.grantsStore
        ?.disconnectConnection(ended.key.split(".")[0], reason)
        .catch(() => undefined);
    }
  }
}

export const chatBridgeStore = new ChatBridgeStore();
