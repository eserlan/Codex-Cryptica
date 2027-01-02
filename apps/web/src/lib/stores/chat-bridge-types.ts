import { ChatBridgeBackground } from "#lib/services/chat-bridge-background.js";
import { type NotificationAction } from "#lib/stores/ui/notification.svelte.js";
import { type StorageLike } from "#lib/utils/runtime-deps.js";
import type {
  CommitAliases,
  CommitEntityImage,
  CommitLabels,
  CommitMapImage,
  CommitMove,
  CommitNote,
  CommitRelationship,
  MapPreviewReader,
  OutboundImageReader,
  PreviewImageEncoder,
} from "chat-bridge-engine";
import {
  ChatBridgeConnection,
  type BridgeDependencies,
  type NoteSource,
  type RelayProof,
  type TransferSessionStore,
  type ValidatedImageMeta,
  type VaultAccessProvider,
  type VerifyPreparedImageResult,
} from "chat-bridge-engine";
import { chatBridgeChanges } from "./chat-bridge-changes.svelte";
import { type ChatBridgeGrantsStore } from "./chat-bridge-grants.svelte";
import {
  type AddedEntityImageUndoInfo,
  type DetachedEntityImageUndoInfo,
  type UpdatedEntityImageUndoInfo,
} from "./chat-bridge-images";
import {
  type MapImageUndoInfo,
  type SavedMapImage,
} from "./chat-bridge-map-writer";

export type Bridge = Pick<
  ChatBridgeConnection,
  | "state"
  | "start"
  | "resume"
  | "reconnect"
  | "disconnect"
  | "checkVault"
  | "vaultReady"
  | "vaultDeleted"
  | "revokeDirectImageTransfer"
  | "revokeOutboundImageExport"
>;

export interface ChatBridgeStoreDependencies {
  source: NoteSource;
  write: CommitNote;
  writeLabels: CommitLabels;
  writeAliases: CommitAliases;
  writeMove: CommitMove;
  writeRelationship: CommitRelationship;
  create: NonNullable<BridgeDependencies["createRecord"]>;
  writeEntityImage: (callbacks?: {
    onAdded?: (undo: AddedEntityImageUndoInfo) => void;
    onUpdated?: (undo: UpdatedEntityImageUndoInfo) => void;
    onDetached?: (undo: DetachedEntityImageUndoInfo) => void;
  }) => CommitEntityImage;
  undoEntityImage: (undo: AddedEntityImageUndoInfo) => Promise<boolean>;
  writeMapImage?: (onSaved: (saved: SavedMapImage) => void) => CommitMapImage;
  undoMapImage?: (undo: MapImageUndoInfo) => Promise<boolean>;
  undoUpdatedImage?: (undo: UpdatedEntityImageUndoInfo) => Promise<boolean>;
  undoDetachedImage?: (undo: DetachedEntityImageUndoInfo) => Promise<boolean>;
  createBridge: (deps: BridgeDependencies) => Bridge;
  /** Reports a vault as it starts opening. Returns an unsubscribe function. */
  onVaultOpening: (listener: (vaultId: string) => void) => () => void;
  /** Reports each vault whose entries have loaded after a switch or sync. */
  onVaultLoaded: (listener: (vaultId?: string) => void) => () => void;
  onVaultDeleted: (listener: (vaultId: string) => void) => () => void;
  /** Reports that the page woke up or came online. Returns an unsubscribe. */
  onWake: (listener: () => void) => () => void;
  /** Reports that the page is no longer on screen. Returns an unsubscribe. */
  onHide: (listener: () => void) => () => void;
  /** Reports a newer connection in another tab. Returns an unsubscribe. */
  onConnectedElsewhere: (listener: () => void) => () => void;
  /** Lets the service worker answer without the page. */
  background: Pick<
    ChatBridgeBackground,
    | "isSupported"
    | "isAllowed"
    | "turnOn"
    | "askPermission"
    | "renew"
    | "load"
    | "refreshAddress"
    | "forget"
    | "findAbandoned"
    | "hold"
    | "vaultDeleted"
  >;
  defaultVisibility: () => "visible" | "hidden";
  /** Returns true when this browser tab is visible in the foreground. */
  isTabVisible?: () => boolean;
  /** Saves what the service worker stores while the page sleeps. */
  changes: Pick<typeof chatBridgeChanges, "start"> & {
    save?: () => Promise<void>;
    settle?: () => Promise<unknown>;
  };
  /** Runs once a vault is open and readable. Returns a cancel function. */
  whenVaultReady: (listener: () => void) => () => void;
  /** Whether sharing may run at all: the trial is on and AI is not turned off. */
  isAllowed: () => boolean;
  notify: (
    message: string,
    type: "success" | "info" | "error",
    action?: { label: string; run: () => void },
  ) => void;
  /** Says that the chat app changed something. Dismissing one quietens the run. */
  notifyEdit: (message: string, action?: NotificationAction) => void;
  /** Scoped Path B image transfer session store. */
  transfers?: TransferSessionStore;
  /** Current app origin used to build `?imageTransfer=<id>` handoff URLs. */
  appOrigin?: string;
  /** Opens/closes the in-app image transfer handoff prompt. */
  openTransferDialog: (transferId: string) => void;
  closeTransferDialog: () => void;
  /** Optional browser decode + 5 MiB converted WebP cap check. */
  verifyPreparedImage?: (
    bytes: Uint8Array,
    meta: ValidatedImageMeta,
  ) => Promise<VerifyPreparedImageResult>;
  /** Vault-local OPFS reader for outbound entity image previews/exports. */
  readEntityImageForExport?: OutboundImageReader;
  /** Reads a map's background image for a preview. */
  readMapForPreview?: MapPreviewReader;
  /** Canvas preview encoder (<= 512 px / <= 32 KiB JPEG or WebP). */
  encodePreviewImage?: PreviewImageEncoder;
  /** Lasts as long as the tab. Holds the running share. */
  tabStorage: StorageLike;
  /** Lasts on this device. Holds the user's choices. */
  deviceStorage: StorageLike;
  /** Device-trusted per-vault grant registry. */
  grantsStore?: Pick<
    ChatBridgeGrantsStore,
    | "ensureInitialized"
    | "recordPairedConnection"
    | "renewConnectionExpiry"
    | "handleVaultDeleted"
    | "disconnectConnection"
    | "flushPendingSyncs"
    | "allowsSessionVault"
  > &
    Partial<
      Pick<
        ChatBridgeGrantsStore,
        "registry" | "corrupt" | "grantsForConnection" | "isGrantActive"
      >
    >;
  /** Optional vault-access provider override (defaults to InactiveVaultAccessProvider when multi-vault is enabled). */
  vaultAccess?: VaultAccessProvider;
  /** Whether multi-vault MCP mode is enabled. */
  isMultiVaultEnabled?: () => boolean;
  /** Shows the relay that this is a real browser on our site. */
  prove: () => Promise<RelayProof>;
}
