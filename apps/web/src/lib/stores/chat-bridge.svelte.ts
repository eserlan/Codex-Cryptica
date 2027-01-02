import {
  chatBridgeGrantsStore,
  type ChatBridgeGrantsStore,
} from "./chat-bridge-grants.svelte";
import {
  chatBridgeChanges,
  registerChatBridgeImageTransferHandler,
} from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import {
  undoAddedEntityImage,
  undoDetachedEntityImage,
  undoUpdatedEntityImage,
  vaultEntityImageDetacher,
  vaultEntityImageUpdater,
  vaultEntityImageWriter,
  type AddedEntityImageUndoInfo,
  type DetachedEntityImageUndoInfo,
  type UpdatedEntityImageUndoInfo,
} from "./chat-bridge-images";
import {
  vaultAliasWriter,
  vaultLabelWriter,
  vaultMover,
  vaultWriter,
} from "./chat-bridge-write";
import {
  createVaultOutboundImageReader,
  encodeOutboundPreviewImage,
} from "./chat-bridge-outbound-images";
import {
  createVaultMapImageWriter,
  undoMapImage,
  type MapImageUndoInfo,
  type SavedMapImage,
} from "./chat-bridge-map-writer";
import {
  createVaultMapPreviewReader,
  listSharedMaps,
} from "./chat-bridge-maps";
import { entityEditingRegistry } from "./entity-editing-registry";
import type {
  CommitAliases,
  CommitEntityImage,
  CommitLabels,
  CommitMove,
  CommitNote,
  CommitMapImage,
  MapPreviewReader,
  OutboundImageReader,
  PreviewImageEncoder,
} from "chat-bridge-engine";
import {
  aggregateLabels,
  ChatBridgeConnection,
  connectionsOf,
  createActiveOnlyVaultAccessProvider,
  InMemoryTransferSessionStore,
  submitTransferBytes,
  toEntityImageDiscoverySource,
  toSharedNote,
  type BridgeDependencies,
  type BridgeEndReason,
  type BridgeState,
  type ListNotesOptions,
  type NoteSource,
  type ReadNoteOptions,
  type RelayProof,
  type SavedShare,
  type StoredChange,
  type SubmitTransferBytesResult,
  type TransferSessionRecord,
  type TransferSessionStore,
  type ValidatedImageMeta,
  type VaultAccessProvider,
  type VaultAccessStatus,
  type VaultNoteSummary,
  type VerifyPreparedImageResult,
} from "chat-bridge-engine";
import {
  hasEntityDescription,
  IMAGE_TRANSFER_TTL_MS,
  isPlayerSafeEntity,
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  MAX_IMAGE_TRANSFER_STORED_BYTES,
  normalizeEntityAliases,
  normalizeEntityLabels,
  VaultGraphAnalysisLimitError,
  type Entity,
  type VaultGrantScope,
} from "schema";
import { untrack } from "svelte";
import { searchService as defaultSearch } from "@codex/search-orchestrator";
import {
  CHAT_BRIDGE_ACCEPTED_KEY,
  CHAT_BRIDGE_BACKGROUND_CHOICE_KEY,
  CHAT_BRIDGE_DIRECT_IMAGE_CHOICE_KEY,
  CHAT_BRIDGE_OUTBOUND_IMAGE_CHOICE_KEY,
  CHAT_BRIDGE_OLD_PASSWORD_KEY,
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
  chatClientName,
} from "#lib/config/chat-bridge.js";
import {
  ChatBridgeBackground,
  type BackgroundFailure,
} from "#lib/services/chat-bridge-background.js";
import { InactiveVaultAccessProvider } from "#lib/services/chat-bridge-inactive-source.js";
import { onConnectedElsewhere } from "#lib/services/chat-bridge-tabs.js";
import { getConnectTurnstileToken } from "#lib/services/publishing/turnstile.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import {
  notificationStore,
  type NotificationAction,
} from "#lib/stores/ui/notification.svelte.js";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { basePath } from "#lib/utils/base-path.js";
import { convertToWebP } from "#lib/utils/image-processing.js";
import {
  browserSessionStorage,
  browserStorage,
  type StorageLike,
} from "#lib/utils/runtime-deps.js";

type Bridge = Pick<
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
  /** Reports each vault whose entries have loaded after a switch. */
  onVaultLoaded: (listener: () => void) => () => void;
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

/** What to tell the user when a connection with this chat app has ended. */
export const endMessage = (reason: BridgeEndReason, client: string): string =>
  END_MESSAGES[reason].replaceAll("{client}", client);

const END_MESSAGES: Record<BridgeEndReason, string> = {
  disconnected: "{client} is disconnected.",
  "vault-changed": "{client} was disconnected because you changed vault.",
  "vault-deleted": "{client} was disconnected because its vault was deleted.",
  expired: "{client} was disconnected because the connection was not used.",
  "connection-lost":
    "The {client} connection has ended. Connect again from {client}.",
  "opened-elsewhere": "Another tab took over the {client} connection.",
  "ended-elsewhere":
    "{client} was disconnected from another tab or a notification.",
  refused:
    "The relay could not confirm that this is a real browser. Try again, or reload the page first.",
  unverified:
    "The check that you are not a robot could not run. An ad or script blocker may stop it. Allow challenges.cloudflare.com, then try again.",
  full: "No more new connections can be made today. Try again tomorrow.",
  closed: "New connections are turned off for now. Try again later.",
  "rate-limited": "Too many attempts. Wait a minute, then try again.",
  unreachable: "The relay could not be reached. Check your connection.",
};

type VaultView = Pick<
  typeof vault,
  | "activeVaultId"
  | "allEntities"
  | "defaultVisibility"
  | "entities"
  | "isGuest"
  | "readFullEntity"
> &
  Partial<Pick<typeof vault, "areMapsLoaded" | "maps">>;

const isSecret = (notes: VaultView, entity: Entity): boolean =>
  !isPlayerSafeEntity(entity, notes.defaultVisibility);

function toForegroundNoteSummary(
  entry: VaultView["allEntities"][number],
  hidden: boolean,
  includeBodies = true,
): VaultNoteSummary {
  const raw = entry as VaultView["allEntities"][number] & {
    tags?: string[];
    summary?: string;
    contentPreview?: string;
    contentLoaded?: boolean;
  };
  const textLoaded = raw.contentLoaded === true;
  return {
    id: entry.id,
    title: entry.title,
    type: entry.type,
    labels: normalizeEntityLabels(entry.labels),
    aliases: normalizeEntityAliases(entry.aliases),
    hidden,
    ...(entry.status !== undefined ? { status: entry.status } : {}),
    ...(raw.tags !== undefined ? { tags: raw.tags } : {}),
    ...(raw.summary !== undefined ? { summary: raw.summary } : {}),
    ...(raw.contentPreview !== undefined
      ? { contentPreview: raw.contentPreview }
      : {}),
    ...(textLoaded
      ? includeBodies
        ? { content: entry.content ?? "", lore: entry.lore ?? "" }
        : {
            hasDescription: hasEntityDescription({
              summary: raw.summary,
              content: entry.content,
              lore: entry.lore,
            }),
          }
      : {}),
    textLoaded,
    ...(entry.image !== undefined ? { image: entry.image } : {}),
    ...(typeof entry.parent === "string" ? { parent: entry.parent } : {}),
    ...(entry.connections !== undefined
      ? { connections: entry.connections }
      : {}),
  };
}

const utf8Encoder = new TextEncoder();

function measureUtf8Bytes(text: string | undefined): number {
  return text ? utf8Encoder.encode(text).byteLength : 0;
}

function assertNoteByteLimit(
  entity: { content?: string; lore?: string },
  maxBytes: number,
): void {
  const byteSize =
    measureUtf8Bytes(entity.content) + measureUtf8Bytes(entity.lore);
  if (byteSize > maxBytes) {
    throw new VaultGraphAnalysisLimitError("entities", byteSize, maxBytes);
  }
}

async function readEntityWithLimit(
  notes: VaultView,
  id: string,
  maxBytes: number | undefined,
): Promise<Awaited<ReturnType<VaultView["readFullEntity"]>>> {
  if (maxBytes === undefined) return await notes.readFullEntity(id);
  const cached = notes.entities?.[id];
  if (cached && (cached as { contentLoaded?: boolean }).contentLoaded) {
    assertNoteByteLimit(cached, maxBytes);
  }
  const entity = await notes.readFullEntity(id, { maxBytes });
  if (entity) assertNoteByteLimit(entity, maxBytes);
  return entity;
}

/** Reads whole entries, GM lore included, without changing the vault. */
export function createVaultNoteSource(
  notes: VaultView,
  isAiDisabled: () => boolean,
  search: Pick<typeof defaultSearch, "search"> = defaultSearch,
): NoteSource {
  return {
    activeVaultId: () => (notes.isGuest ? null : notes.activeVaultId),
    async findNotes(query, limit) {
      if (isAiDisabled()) return [];
      const found = await search.search(query, { limit, includeDrafts: true });
      return found.map((result) => result.id);
    },
    async readNote(id, options?: ReadNoteOptions) {
      if (isAiDisabled()) return null;
      const entity = await readEntityWithLimit(notes, id, options?.maxBytes);
      return entity
        ? toSharedNote(entity, entity, isSecret(notes, entity))
        : null;
    },
    connectionsOf: (id) =>
      isAiDisabled()
        ? []
        : connectionsOf(
            id,
            (other) => notes.entities[other],
            notes.allEntities,
            (entry) => isSecret(notes, entry),
          ),
    listLabels: async () => {
      if (notes.isGuest || isAiDisabled()) return [];
      return aggregateLabels(
        (function* () {
          for (const entry of notes.allEntities) {
            yield { labels: entry.labels, hidden: isSecret(notes, entry) };
          }
        })(),
      );
    },
    listNotes: async (options?: ListNotesOptions) => {
      if (notes.isGuest || isAiDisabled()) return [];
      const maxExamined = options?.maxExamined;
      const includeBodies = options?.includeBodies !== false;
      const summaries: VaultNoteSummary[] = [];
      let examined = 0;
      for (let i = 0; i < notes.allEntities.length; i++) {
        examined++;
        if (maxExamined !== undefined && examined > maxExamined) {
          throw new VaultGraphAnalysisLimitError(
            "entities",
            examined,
            maxExamined,
          );
        }
        const entry = notes.allEntities[i];
        summaries.push(
          toForegroundNoteSummary(entry, isSecret(notes, entry), includeBodies),
        );
      }
      return summaries;
    },
    async readEntityImages(id) {
      if (notes.isGuest || isAiDisabled()) return null;
      const entity = await notes.readFullEntity(id);
      return entity
        ? toEntityImageDiscoverySource(entity, isSecret(notes, entity))
        : null;
    },
    listMaps: async () => (isAiDisabled() ? null : listSharedMaps(notes)),
  };
}

const defaults = (): ChatBridgeStoreDependencies => ({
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
      if (event.type === "VAULT_SWITCHED") listener();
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

let verifyQueue: Promise<void> = Promise.resolve();

function runSerializedVerify<T>(task: () => Promise<T>): Promise<T> {
  const next = verifyQueue.then(task, task);
  verifyQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function defaultVerifyPreparedImage(
  bytes: Uint8Array,
  meta: ValidatedImageMeta,
): Promise<VerifyPreparedImageResult> {
  const canUseBitmap = typeof createImageBitmap === "function";
  const canUseImage =
    typeof Image !== "undefined" &&
    typeof document !== "undefined" &&
    typeof URL.createObjectURL === "function";
  if (!canUseBitmap && !canUseImage) {
    return { ok: true };
  }
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const converted = await convertToWebP(
      new Blob([copy], { type: meta.mimeType }),
    );
    if (converted.size > MAX_IMAGE_TRANSFER_STORED_BYTES) {
      return {
        ok: false,
        errorCode: "converted_exceeds_backup_limit",
        message: "Converted image exceeds the 5 MiB vault backup limit.",
      };
    }
    const convertedBytes = new Uint8Array(await converted.arrayBuffer());
    const mimeType =
      converted.type === "image/png" ||
      converted.type === "image/jpeg" ||
      converted.type === "image/webp"
        ? converted.type
        : "image/webp";
    return {
      ok: true,
      prepared: {
        bytes: convertedBytes,
        mimeType,
      },
    };
  } catch {
    return {
      ok: false,
      errorCode: "decode_failed",
      message: "Could not decode this image file in the browser.",
    };
  }
}

function onWake(listener: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === "visible") listener();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", listener);
  // A phone thaws a frozen page here, before anything else happens.
  document.addEventListener("resume", listener);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", listener);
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
  let done = false;
  const stop = $effect.root(() => {
    $effect(() => {
      if (done || !vault.isInitialized || !vault.activeVaultId) return;
      done = true;
      untrack(listener);
    });
  });
  return stop;
}

function parseShare(raw: string | null): SavedShare | null {
  try {
    const share = JSON.parse(raw ?? "null") as SavedShare | null;
    return share?.key && share.grant?.vaultId ? share : null;
  } catch {
    return null;
  }
}

// Closed tabs leave some behind, which are of no use any more.
const MAX_ACCEPTED = 10;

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
  private readonly deps: ChatBridgeStoreDependencies;
  private readonly vaultAccessProvider: VaultAccessProvider;
  /** Switched on in Settings, back when images had switches of their own. */
  private directImageTransfer = $state(false);
  private outboundImageExport = $state(false);
  /** Whether Allow covered everything for the share that runs here. */
  private isAccepted = $state(false);
  private backgroundState = $state.raw<{
    isOn: boolean;
    isBusy: boolean;
    failure: BackgroundFailure | null;
  }>({ isOn: false, isBusy: false, failure: null });
  /** The share this tab holds, for as long as it runs. */
  private share: SavedShare | null = null;
  private stopListening: (() => void) | null = null;
  private stopWatching: (() => void) | null = null;
  /** Until the relay accepts a new share, unlike one that is picked up. */
  private isStarting = false;
  /** Settles once the user has answered about notifications. */
  private asked: Promise<void> = Promise.resolve();

  constructor(deps: Partial<ChatBridgeStoreDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
    this.transfers = this.deps.transfers ?? new InMemoryTransferSessionStore();
    if (!deps.changes) {
      registerChatBridgeImageTransferHandler((change) =>
        this.adoptPendingTransfer(change),
      );
    }
    // One for each save, as another chat app can connect while it saves.
    const imageWriter = (client = this.clientName) =>
      this.deps.writeEntityImage({
        onAdded: (undo) => {
          this.deps.notifyEdit(
            `${client} added ${undo.role} image to ${undo.entityTitle}.`,
            {
              label: "Undo",
              run: () => void this.deps.undoEntityImage(undo),
            },
          );
        },
        onUpdated: (undo) => {
          const verb = undo.replacedBytes ? "replaced" : "updated";
          this.deps.notifyEdit(
            `${client} ${verb} ${undo.role} image on ${undo.entityTitle}.`,
            {
              label: "Undo",
              run: () => void this.deps.undoUpdatedImage?.(undo),
            },
          );
        },
        onDetached: (undo) => {
          this.deps.notifyEdit(
            `${client} removed ${undo.role} image link from ${undo.entityTitle}.`,
            {
              label: "Undo",
              run: () => void this.deps.undoDetachedImage?.(undo),
            },
          );
        },
      });
    const baseImageWriter = imageWriter();
    const mapImageWriter = (client = this.clientName) =>
      this.deps.writeMapImage?.(({ entityTitle, undo }) =>
        this.deps.notifyEdit(
          `${client} ${undo ? "replaced the map image" : "added a map"} for ${entityTitle}.`,
          undo
            ? {
                label: "Undo",
                run: () => void this.deps.undoMapImage?.(undo),
              }
            : undefined,
        ),
      );
    const isMultiVault =
      this.deps.isMultiVaultEnabled ??
      (() => featureFlags.isEnabled("chatBridgeMultiVault"));
    let inactiveProvider: InactiveVaultAccessProvider | null = null;
    const activeOnlyProvider = createActiveOnlyVaultAccessProvider(
      this.deps.source,
    );
    const resolveProvider = (): VaultAccessProvider => {
      if (isMultiVault()) {
        inactiveProvider ??= new InactiveVaultAccessProvider({
          isMultiVaultEnabled: isMultiVault,
          isAiDisabled: async () => !this.deps.isAllowed(),
          getActiveVaultId: () => this.deps.source.activeVaultId(),
          getSessionKey: () => this.share?.key ?? null,
        });
        return inactiveProvider;
      }
      return activeOnlyProvider;
    };
    this.vaultAccessProvider = this.deps.vaultAccess ?? {
      getAvailability: (vaultId) => resolveProvider().getAvailability(vaultId),
      openScopedSource: (envelope) =>
        resolveProvider().openScopedSource(envelope),
    };
    this.bridge = this.deps.createBridge({
      relayUrl: CHAT_BRIDGE_RELAY_URL,
      clientVersion:
        typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : undefined,
      beforeReply: async () => {
        await this.deps.changes.settle?.();
      },
      source: this.deps.source,
      vaultAccess: this.vaultAccessProvider,
      getAuthorisedVaultIds: () => {
        if (!isMultiVault() || !this.share) {
          return this.share ? [this.share.grant.vaultId] : [];
        }
        const grantsStore = this.deps.grantsStore;
        if (
          !grantsStore ||
          !grantsStore.registry ||
          !grantsStore.grantsForConnection ||
          !grantsStore.isGrantActive
        ) {
          return [this.share.grant.vaultId];
        }
        if (grantsStore.corrupt) return [];
        const connectionId = this.share.key.split(".")[0];
        if (!grantsStore.registry.connections[connectionId]) {
          return [this.share.grant.vaultId];
        }
        return grantsStore
          .grantsForConnection(connectionId)
          .filter((grant) => grantsStore.isGrantActive!(grant))
          .map((grant) => grant.vaultId);
      },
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
      onTransferRequested: (transfer) => this.handleTransferRequested(transfer),
      commitEntityImage: {
        prepareEntity: (entityId, current) =>
          baseImageWriter.prepareEntity(
            entityId,
            () => this.deps.isAllowed() && current(),
          ),
        commitAdd: (snapshot, command, staged, current) =>
          imageWriter().commitAdd(
            snapshot,
            command,
            staged,
            () => this.deps.isAllowed() && current(),
          ),
        commitUpdate: baseImageWriter.commitUpdate
          ? (snapshot, command, staged, current) =>
              imageWriter().commitUpdate!(
                snapshot,
                command,
                staged,
                () => this.deps.isAllowed() && current(),
              )
          : undefined,
        commitDetach: baseImageWriter.commitDetach
          ? (snapshot, command, current) =>
              imageWriter().commitDetach!(
                snapshot,
                command,
                () => this.deps.isAllowed() && current(),
              )
          : undefined,
        commitMapImage: this.deps.writeMapImage
          ? (edit, current, isExpected) =>
              mapImageWriter()!(
                edit,
                () => this.deps.isAllowed() && current(),
                isExpected,
              )
          : undefined,
      },
      onTransferReady: (transfer) => this.handleTransferReady(transfer),
      verifyPreparedImage: this.deps.verifyPreparedImage
        ? (rawBytes, meta) =>
            runSerializedVerify(() =>
              this.deps.verifyPreparedImage!(rawBytes, meta),
            )
        : undefined,
      createRecord: async (cmd, current) => {
        const result = await this.deps.create(
          cmd,
          () => this.deps.isAllowed() && current(),
        );
        if (result.status === "saved" && current())
          this.deps.notifyEdit(
            cmd.name === "create_entity"
              ? `${this.clientName} created ${cmd.title}.`
              : `${this.clientName} added a relationship.`,
          );
        return result;
      },
      commitNote: async (before, edit, current) => {
        const allowed = () => this.deps.isAllowed() && current();
        // Another chat app can connect while this saves.
        const client = this.clientName;
        const result = await this.deps.write(before, edit, allowed);
        if (result === "saved")
          this.deps.notifyEdit(`${client} saved changes to ${before.title}.`);
        return result;
      },
      commitLabels: async (before, edit, current) => {
        const allowed = () => this.deps.isAllowed() && current();
        const client = this.clientName;
        const result = await this.deps.writeLabels(before, edit, allowed);
        if (result.status === "saved")
          this.deps.notifyEdit(`${client} updated labels on ${before.title}.`);
        return result;
      },
      commitAliases: async (before, edit, current) => {
        const allowed = () => this.deps.isAllowed() && current();
        const client = this.clientName;
        const result = await this.deps.writeAliases(before, edit, allowed);
        if (result.status === "saved")
          this.deps.notifyEdit(`${client} updated aliases on ${before.title}.`);
        return result;
      },
      commitMove: async (before, edit, current) => {
        const allowed = () => this.deps.isAllowed() && current();
        const client = this.clientName;
        const result = await this.deps.writeMove(before, edit, allowed);
        if (
          result.status === "saved" &&
          result.oldParentId !== result.newParentId
        ) {
          this.deps.notifyEdit(`${client} moved ${before.title}.`);
        }
        return result;
      },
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
  acceptAll(consent?: {
    clientName?: string;
    clientId?: string | null;
    scope?: VaultGrantScope;
    consentVersion?: number;
    acceptedAt?: number;
  }): void {
    if (!this.share) return;
    const { key, grant } = this.share;
    this.saveAccepted([...this.accepted().filter((k) => k !== key), key]);
    this.isAccepted = true;
    void this.deps.grantsStore
      ?.recordPairedConnection({
        sessionKey: key,
        clientId: consent?.clientId ?? null,
        clientName: consent?.clientName ?? this.state.client ?? "ChatGPT",
        oauthScopeCeiling: "read_write",
        expiresAt: grant.expiresAt,
        vaultId: grant.vaultId,
        scope: consent?.scope ?? "read_write",
        consentVersion: consent?.consentVersion ?? 1,
        imagesConsented: true,
      })
      .catch(() => undefined);
  }

  /** The shares of this browser for which Allow covered everything. */
  private accepted(): string[] {
    const saved = this.deps.deviceStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY);
    return saved ? saved.split(" ") : [];
  }

  private saveAccepted(keys: string[]): void {
    const { deviceStorage } = this.deps;
    if (keys.length === 0) deviceStorage.removeItem(CHAT_BRIDGE_ACCEPTED_KEY);
    else
      deviceStorage.setItem(
        CHAT_BRIDGE_ACCEPTED_KEY,
        keys.slice(-MAX_ACCEPTED).join(" "),
      );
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
   * running in the background after its page was closed.
   */
  resume(): () => void {
    this.watchDeletions();
    void this.deps.grantsStore?.ensureInitialized().catch(() => undefined);
    const saved = this.deps.tabStorage.getItem(CHAT_BRIDGE_SHARE_KEY);
    const share = parseShare(saved);
    let cancelled = false;
    const stop = this.deps.whenVaultReady(() => {
      if (share) return this.pickUp(share);
      void this.deps.background.findAbandoned().then(
        (found) => {
          if (found && !cancelled) this.pickUp(found);
        },
        () => undefined,
      );
    });
    return () => {
      cancelled = true;
      stop();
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
    const { isSupported } = this.deps.background;
    return { isSupported, ...this.backgroundState };
  }

  /** Call straight from a click, because the browser may ask for permission. */
  async turnOnBackground(): Promise<void> {
    const { background } = this.deps;
    const share = this.share;
    if (!share || this.backgroundState.isBusy) return;
    if (!this.deps.isAllowed()) return;
    const isCurrent = () => this.share?.key === share.key;
    this.backgroundState = { isOn: false, isBusy: true, failure: null };
    const failure = await background
      .turnOn(this.shareNow(share), this.deps.defaultVisibility(), isCurrent)
      .catch((): BackgroundFailure => "unavailable");
    if (!isCurrent()) return;
    this.backgroundState = { isOn: !failure, isBusy: false, failure };
    if (failure) return;
    // The vault can have changed while the browser asked for permission.
    this.refreshBackground();
  }

  private canRestoreBackground(share: SavedShare): boolean {
    return (
      this.deps.isAllowed() &&
      this.share?.key === share.key &&
      !this.backgroundState.isBusy
    );
  }

  /** Shows a running share's real state, or turns it on after Allow. */
  private async restoreBackground(
    share: SavedShare,
    isNew: boolean,
  ): Promise<void> {
    if (!this.deps.isAllowed()) return;
    const { background, deviceStorage } = this.deps;
    // Undefined when it cannot be read, so who holds the slot is unknown.
    const saved = await background.load().catch(() => undefined);
    if (!this.canRestoreBackground(share)) return;
    if (saved?.key === share.key) {
      this.backgroundState = { isOn: true, isBusy: false, failure: null };
      this.refreshBackground();
      return this.refreshAddress();
    }
    // An older tab coming back may not take the slot from a newer share.
    if (!isNew && saved !== null) return;
    const wanted =
      isNew ||
      this.isAccepted ||
      deviceStorage.getItem(CHAT_BRIDGE_BACKGROUND_CHOICE_KEY);
    if (isNew) await this.asked;
    // Without a click the browser would refuse to ask, so do not try.
    if (wanted && background.isAllowed && this.canRestoreBackground(share))
      await this.turnOnBackground();
  }

  /** Without it the relay cannot wake this device, and nobody would notice. */
  private async refreshAddress(): Promise<void> {
    if (!this.share || !this.backgroundState.isOn || !this.deps.isAllowed())
      return;
    // Offline, most likely. The next time the page wakes, it tries again.
    await this.deps.background
      .refreshAddress(this.share.key)
      .catch(() => undefined);
  }

  /** The share, and whether it is paused right now. */
  private shareNow(
    share: SavedShare,
  ): SavedShare & { paused?: boolean; canWrite?: boolean } {
    return {
      ...share,
      ...(this.state.paused ? { paused: true } : {}),
      ...(typeof this.state.canWrite === "boolean"
        ? { canWrite: this.state.canWrite }
        : {}),
    };
  }

  /** The service worker reads this copy, so keep it as the page last was. */
  private refreshBackground(): void {
    if (!this.share || !this.backgroundState.isOn || !this.deps.isAllowed())
      return;
    void this.deps.background
      .renew(this.shareNow(this.share), this.deps.defaultVisibility())
      .catch(() => undefined);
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
    this.purgeActiveTransfers("cancelled");
    this.bridge.revokeOutboundImageExport();
    this.bridge.disconnect();
  }

  getImageTransfer(transferId: string): TransferSessionRecord | null {
    const record = this.transfers.get(transferId, Date.now());
    this.syncPendingTransfers();
    return record;
  }

  openImageTransfer(transferId: string): void {
    this.syncPendingTransfers();
    this.deps.openTransferDialog(transferId);
  }

  dismissImageTransferDialog(transferId?: string): void {
    this.deps.closeTransferDialog();
    if (!transferId) return;
    const record = this.getImageTransfer(transferId);
    if (record?.state === "awaiting_upload") {
      const target = record.entityTitle || record.entityId;
      this.deps.notify(
        `${this.clientName} is waiting for an image for ${target}.`,
        "info",
        {
          label: "Choose image",
          run: () => this.openImageTransfer(transferId),
        },
      );
    }
  }

  handleHandoffParam(transferId: string): void {
    const clean = transferId.trim();
    if (!clean) return;
    this.openImageTransfer(clean);
  }

  async submitImageTransferFile(
    transferId: string,
    file: Blob,
  ): Promise<SubmitTransferBytesResult> {
    const now = Date.now();
    const existing = this.transfers.get(transferId, now);
    if (!existing) {
      this.syncPendingTransfers();
      return {
        ok: false,
        errorCode: "unavailable",
        message: "This image transfer request could not be found.",
      };
    }
    if (existing.state !== "awaiting_upload") {
      this.syncPendingTransfers();
      return {
        ok: false,
        errorCode: "unavailable",
        message: `This image transfer is already ${existing.state}.`,
      };
    }
    if (file.size === 0) {
      const message = "The selected file is empty.";
      this.transfers.markFailed(
        transferId,
        "invalid_magic_bytes",
        message,
        now,
      );
      this.syncPendingTransfers();
      return { ok: false, errorCode: "invalid_magic_bytes", message };
    }
    if (file.size > MAX_IMAGE_TRANSFER_INPUT_BYTES) {
      const message = "Image exceeds the 10 MiB transfer limit.";
      this.transfers.markFailed(transferId, "too_large", message, now);
      this.syncPendingTransfers();
      return { ok: false, errorCode: "too_large", message };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await submitTransferBytes(
      this.transfers,
      transferId,
      bytes,
      {
        now: () => Date.now(),
        verifyPrepared: this.deps.verifyPreparedImage
          ? (rawBytes, meta) =>
              runSerializedVerify(() =>
                this.deps.verifyPreparedImage!(rawBytes, meta),
              )
          : undefined,
      },
    );
    this.syncPendingTransfers();
    if (result.ok) {
      this.deps.notify(
        `Image validated and ready for ${this.clientName}.`,
        "success",
      );
    }
    return result;
  }

  cancelImageTransfer(transferId: string): void {
    this.transfers.cancel(transferId, Date.now());
    this.syncPendingTransfers();
    this.deps.closeTransferDialog();
  }

  adoptPendingTransfer(
    change: Extract<StoredChange, { kind: "image-transfer" }>,
  ): boolean {
    const now = Date.now();
    if (now >= change.expiresAt) return true;
    if (!this.share) return false;
    const activeVaultId = this.deps.source.activeVaultId();
    if (!activeVaultId || this.share.grant.vaultId !== activeVaultId) {
      return false;
    }
    const adopted = this.transfers.adopt(
      {
        transferId: change.transferId,
        requestId: change.requestId,
        requestPayload: change.payload,
        sessionKey: this.share.key,
        vaultId: activeVaultId,
        entityId: change.command.entityId,
        entityTitle: change.title,
        intent: change.command.intent,
        ...(change.command.targetImageId !== undefined
          ? { targetImageId: change.command.targetImageId }
          : {}),
        ...(change.command.roleHint !== undefined
          ? { roleHint: change.command.roleHint }
          : {}),
        ...(change.command.labelHint !== undefined
          ? { labelHint: change.command.labelHint }
          : {}),
        state: "awaiting_upload",
        createdAt: change.expiresAt - IMAGE_TRANSFER_TTL_MS,
        expiresAt: change.expiresAt,
      },
      now,
    );
    if (!adopted) return false;
    this.handleTransferRequested(adopted);
    return true;
  }

  private handleTransferRequested(transfer: TransferSessionRecord): void {
    this.syncPendingTransfers();
    const target = transfer.entityTitle || transfer.entityId;
    this.deps.notify(
      `${this.clientName} wants an image for ${target}.`,
      "info",
      {
        label: "Choose image",
        run: () => this.openImageTransfer(transfer.transferId),
      },
    );
    this.deps.openTransferDialog(transfer.transferId);
  }

  private handleTransferReady(transfer: TransferSessionRecord): void {
    if (!this.isAccepted && !this.directImageTransfer) return;
    this.syncPendingTransfers();
    const target = transfer.entityTitle || transfer.entityId;
    this.deps.notify(
      `Image received from ${this.clientName} for ${target}.`,
      "success",
    );
  }

  private syncPendingTransfers(): void {
    const scope = this.share
      ? {
          sessionKey: this.share.key,
          vaultId: this.share.grant.vaultId,
        }
      : undefined;
    this.pendingImageTransfers = scope
      ? this.transfers.listActive(Date.now(), scope)
      : [];
  }

  private purgeActiveTransfers(reason: "cancelled" | "expired"): void {
    this.transfers.purgeScope(
      this.share ? { sessionKey: this.share.key } : undefined,
      reason,
      Date.now(),
    );
    this.pendingImageTransfers = [];
    this.deps.closeTransferDialog();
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

  private listen(): void {
    this.watchDeletions();
    if (this.stopListening) return;
    // It keeps running after the share ends, as something may still wait.
    this.deps.changes.start();
    const stops = [
      this.deps.onVaultOpening((vaultId) => {
        if (this.share && this.share.grant.vaultId !== vaultId)
          this.purgeActiveTransfers("cancelled");
        this.bridge.checkVault(vaultId);
      }),
      this.deps.onVaultLoaded(() => this.bridge.vaultReady()),
      this.deps.onWake(() => {
        this.transfers.sweepExpired(Date.now());
        this.syncPendingTransfers();
        this.bridge.reconnect();
        void this.refreshAddress();
        void this.deps.grantsStore?.flushPendingSyncs().catch(() => undefined);
      }),
      this.deps.onHide(() => this.refreshBackground()),
      this.deps.onConnectedElsewhere(() => this.giveWay()),
      this.deps.background.hold(),
    ];
    this.stopListening = () => stops.forEach((stop) => stop());
  }

  private remember(share: SavedShare | null): void {
    const { tabStorage } = this.deps;
    if (!share) return tabStorage.removeItem(CHAT_BRIDGE_SHARE_KEY);
    tabStorage.setItem(CHAT_BRIDGE_SHARE_KEY, JSON.stringify(share));
    const isRenewed = this.share?.key === share.key;
    this.share = share;
    if (share.client) this.clientName = share.client;
    this.isAccepted = this.accepted().includes(share.key);
    if (!isRenewed) void this.deps.changes.save?.();
    if (isRenewed) {
      void this.deps.grantsStore
        ?.renewConnectionExpiry(share.key, share.grant.expiresAt)
        .catch(() => undefined);
      return this.refreshBackground();
    }
    this.backgroundState = { isOn: false, isBusy: false, failure: null };
    void this.restoreBackground(share, this.isStarting);
    this.isStarting = false;
  }

  private handleChange(next: BridgeState): void {
    const before = this.state;
    this.state = next;
    if (next.client) this.clientName = next.client;
    if (before.grant && next.grant && !before.paused !== !next.paused)
      this.handlePause(next);
    if (next.client && !before.client && !next.paused) {
      this.deps.notify(
        next.canWrite
          ? `${next.client} can now read and edit this vault.`
          : `${next.client} can now read this vault.`,
        "info",
      );
    }
    if (next.status === "ended") {
      this.handleEnded(before, next);
    }
  }

  private handlePause({ paused, client }: BridgeState): void {
    this.refreshBackground();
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
    this.purgeActiveTransfers(
      next.endReason === "expired" ? "expired" : "cancelled",
    );
    this.isStarting = false;
    this.stopListening?.();
    this.stopListening = null;
    const ended = this.share;
    this.share = null;
    this.backgroundState = { isOn: false, isBusy: false, failure: null };
    // The tab that took over uses the same share, so leave that one alone.
    this.isAccepted = false;
    if (ended && next.endReason !== "opened-elsewhere") {
      this.saveAccepted(this.accepted().filter((key) => key !== ended.key));
      void this.deps.background.forget(ended.key).catch(() => undefined);
      if (next.endReason !== "vault-deleted") {
        const reason =
          next.endReason === "expired" ? "expired" : "connection_disconnected";
        void this.deps.grantsStore
          ?.disconnectConnection(ended.key.split(".")[0], reason)
          .catch(() => undefined);
      }
    }
    // Ending it yourself, or failing to start, is already on screen.
    if (
      before.grant !== null &&
      next.endReason &&
      next.endReason !== "disconnected"
    ) {
      this.deps.notify(endMessage(next.endReason, this.clientName), "error");
    }
  }
}

export const chatBridgeStore = new ChatBridgeStore();
