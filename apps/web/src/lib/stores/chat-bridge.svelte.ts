import { chatBridgeChanges } from "./chat-bridge-changes.svelte";
import { vaultCreator } from "./chat-bridge-create";
import { vaultLabelWriter, vaultWriter } from "./chat-bridge-write";
import { entityEditingRegistry } from "./entity-editing-registry";
import type { CommitLabels, CommitNote } from "chat-bridge-engine";
import {
  aggregateLabels,
  ChatBridgeConnection,
  connectionsOf,
  toEntityImageDiscoverySource,
  toSharedNote,
  type BridgeDependencies,
  type BridgeEndReason,
  type BridgeState,
  type NoteSource,
  type SavedShare,
} from "chat-bridge-engine";
import { isPlayerSafeEntity, normalizeEntityLabels, type Entity } from "schema";
import { untrack } from "svelte";
import { searchService as defaultSearch } from "@codex/search-orchestrator";
import {
  CHAT_BRIDGE_BACKGROUND_CHOICE_KEY,
  CHAT_BRIDGE_PASSWORD_KEY,
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
} from "#lib/config/chat-bridge.js";
import {
  ChatBridgeBackground,
  type BackgroundFailure,
} from "#lib/services/chat-bridge-background.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import {
  browserSessionStorage,
  browserStorage,
  type StorageLike,
} from "#lib/utils/runtime-deps.js";

type Bridge = Pick<
  ChatBridgeConnection,
  "state" | "start" | "resume" | "reconnect" | "disconnect" | "checkVault"
>;

export interface ChatBridgeStoreDependencies {
  source: NoteSource;
  write: CommitNote;
  writeLabels: CommitLabels;
  create: NonNullable<BridgeDependencies["createRecord"]>;
  createBridge: (deps: BridgeDependencies) => Bridge;
  /** Reports a vault as it starts opening. Returns an unsubscribe function. */
  onVaultOpening: (listener: (vaultId: string) => void) => () => void;
  /** Reports that the page woke up or came online. Returns an unsubscribe. */
  onWake: (listener: () => void) => () => void;
  /** Reports that the page is no longer on screen. Returns an unsubscribe. */
  onHide: (listener: () => void) => () => void;
  /** Lets the service worker answer without the page. */
  background: Pick<
    ChatBridgeBackground,
    | "isSupported"
    | "isAllowed"
    | "turnOn"
    | "turnOff"
    | "renew"
    | "load"
    | "refreshAddress"
    | "forget"
    | "findAbandoned"
    | "hold"
  >;
  defaultVisibility: () => "visible" | "hidden";
  /** Saves what the service worker stores while the page sleeps. */
  changes: Pick<typeof chatBridgeChanges, "start">;
  /** Runs once a vault is open and readable. Returns a cancel function. */
  whenVaultReady: (listener: () => void) => () => void;
  /** Whether sharing may run at all: the trial is on and AI is not turned off. */
  isAllowed: () => boolean;
  notify: (message: string, type: "info" | "error") => void;
  /** Says that ChatGPT changed something. Dismissing one quietens the run. */
  notifyEdit: (message: string) => void;
  /** Lasts as long as the tab. Holds the running share. */
  tabStorage: StorageLike;
  /** Lasts on this device. Holds the trial password. */
  deviceStorage: StorageLike;
}

export const END_MESSAGES: Record<BridgeEndReason, string> = {
  disconnected: "ChatGPT is disconnected.",
  "vault-changed": "ChatGPT was disconnected because you changed vault.",
  expired: "ChatGPT was disconnected because the connection was not used.",
  "connection-lost": "The ChatGPT connection has ended. Get a new code.",
  "opened-elsewhere": "Another tab took over the ChatGPT connection.",
  "ended-elsewhere":
    "ChatGPT was disconnected from another tab or a notification.",
  refused: "The relay refused that password.",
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
>;

const isSecret = (notes: VaultView, entity: Entity): boolean =>
  !isPlayerSafeEntity(entity, notes.defaultVisibility);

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
    async readNote(id) {
      if (isAiDisabled()) return null;
      const entity = await notes.readFullEntity(id);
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
    listNotes: async () => {
      if (notes.isGuest || isAiDisabled()) return [];
      return notes.allEntities.map((entry) => ({
        id: entry.id,
        title: entry.title,
        type: entry.type,
        labels: normalizeEntityLabels(entry.labels),
        hidden: isSecret(notes, entry),
      }));
    },
    async readEntityImages(id) {
      if (notes.isGuest || isAiDisabled()) return null;
      const entity = await notes.readFullEntity(id);
      return entity
        ? toEntityImageDiscoverySource(entity, isSecret(notes, entity))
        : null;
    },
  };
}

const defaults = (): ChatBridgeStoreDependencies => ({
  create: vaultCreator(vault, (id) => entityEditingRegistry.isEditing(id)),
  write: vaultWriter(vault, (id) => entityEditingRegistry.isEditing(id)),
  writeLabels: vaultLabelWriter(vault, (id) =>
    entityEditingRegistry.isEditing(id),
  ),
  source: createVaultNoteSource(vault, () => discoveryPolicyStore.aiDisabled),
  createBridge: (deps) => new ChatBridgeConnection(deps),
  onVaultOpening: (listener) =>
    vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_OPENING" || event.type === "VAULT_SWITCHED")
        listener(event.vaultId);
    }, "chat-bridge-vault-switch"),
  onWake,
  onHide,
  background: new ChatBridgeBackground(),
  changes: chatBridgeChanges,
  defaultVisibility: () => vault.defaultVisibility,
  whenVaultReady,
  isAllowed: () =>
    featureFlags.isEnabled("chatBridge") && !discoveryPolicyStore.aiDisabled,
  notify: (message, type) => notificationStore.notify(message, type),
  notifyEdit: (message) => notificationStore.notifySeries("chatgpt", message),
  tabStorage: browserSessionStorage,
  deviceStorage: browserStorage,
});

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

/**
 * The live ChatGPT connection. It outlives the Settings window, so it also
 * tells the user when a client pairs and when sharing ends by itself.
 */
export class ChatBridgeStore {
  state = $state.raw<BridgeState>() as BridgeState;
  private readonly bridge: Bridge;
  private readonly deps: ChatBridgeStoreDependencies;
  hasPassword = $state(false);
  private backgroundState = $state.raw<{
    isOn: boolean;
    isBusy: boolean;
    failure: BackgroundFailure | null;
  }>({ isOn: false, isBusy: false, failure: null });
  /** The share this tab holds, for as long as it runs. */
  private share: SavedShare | null = null;
  private stopListening: (() => void) | null = null;
  /** The password being tried, kept only until the relay answers. */
  private tried: string | null = null;

  constructor(deps: Partial<ChatBridgeStoreDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
    this.bridge = this.deps.createBridge({
      relayUrl: CHAT_BRIDGE_RELAY_URL,
      source: this.deps.source,
      createRecord: async (cmd, current) => {
        const result = await this.deps.create(
          cmd,
          () => this.deps.isAllowed() && current(),
        );
        if (result.status === "saved" && current())
          this.deps.notifyEdit(
            cmd.name === "create_entity"
              ? "ChatGPT created " + cmd.title + "."
              : "ChatGPT added a relationship.",
          );
        return result;
      },
      commitNote: async (before, edit, current) => {
        const allowed = () => this.deps.isAllowed() && current();
        const result = await this.deps.write(before, edit, allowed);
        if (result === "saved")
          this.deps.notifyEdit(
            "ChatGPT saved changes to " + before.title + ".",
          );
        return result;
      },
      commitLabels: async (before, edit, current) => {
        const allowed = () => this.deps.isAllowed() && current();
        const result = await this.deps.writeLabels(before, edit, allowed);
        if (result.status === "saved")
          this.deps.notifyEdit(
            "ChatGPT updated labels on " + before.title + ".",
          );
        return result;
      },
      onChange: (state) => this.handleChange(state),
      remember: (share) => this.remember(share),
    });
    this.state = this.bridge.state;
    this.hasPassword = !!this.savedPassword();
  }

  get isActive(): boolean {
    return this.state.status !== "off" && this.state.status !== "ended";
  }

  /** Starts with the given password, or with the one saved on this device. */
  async start(password = this.savedPassword()): Promise<void> {
    if (!password) return;
    this.listen();
    this.tried = password;
    await this.bridge.start(password);
  }

  /**
   * Picks up the share this tab held before it was reloaded, or one that kept
   * running in the background after its page was closed.
   */
  resume(): () => void {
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

  /** The bridge ends the share by itself when another vault is open. */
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
  async setBackground(on: boolean): Promise<void> {
    const { background, deviceStorage } = this.deps;
    const share = this.share;
    if (!share || this.backgroundState.isBusy) return;
    if (!on) {
      deviceStorage.removeItem(CHAT_BRIDGE_BACKGROUND_CHOICE_KEY);
      this.backgroundState = { isOn: false, isBusy: false, failure: null };
      return background.turnOff(share.key);
    }
    const isCurrent = () => this.share?.key === share.key;
    this.backgroundState = { isOn: false, isBusy: true, failure: null };
    const failure = await background
      .turnOn(share, this.deps.defaultVisibility(), isCurrent)
      .catch((): BackgroundFailure => "unavailable");
    if (!isCurrent()) return;
    this.backgroundState = { isOn: !failure, isBusy: false, failure };
    if (!failure)
      deviceStorage.setItem(CHAT_BRIDGE_BACKGROUND_CHOICE_KEY, "on");
  }

  /** Shows a running share's real state, or repeats the user's last choice. */
  private async restoreBackground(
    share: SavedShare,
    isNew: boolean,
  ): Promise<void> {
    const { background, deviceStorage } = this.deps;
    // Undefined when it cannot be read, so who holds the slot is unknown.
    const saved = await background.load().catch(() => undefined);
    if (this.share?.key !== share.key || this.backgroundState.isBusy) return;
    if (saved?.key === share.key) {
      this.backgroundState = { isOn: true, isBusy: false, failure: null };
      return this.refreshAddress();
    }
    // An older tab coming back may not take the slot from a newer share.
    if (!isNew && saved !== null) return;
    const wanted = deviceStorage.getItem(CHAT_BRIDGE_BACKGROUND_CHOICE_KEY);
    // Without a click the browser would refuse to ask, so do not try.
    if (wanted && background.isAllowed) await this.setBackground(true);
  }

  /** Without it the relay cannot wake this device, and nobody would notice. */
  private async refreshAddress(): Promise<void> {
    if (!this.share || !this.backgroundState.isOn) return;
    // Offline, most likely. The next time the page wakes, it tries again.
    await this.deps.background
      .refreshAddress(this.share.key)
      .catch(() => undefined);
  }

  /** The service worker reads this copy, so keep it as the page last was. */
  private refreshBackground(): void {
    if (!this.share || !this.backgroundState.isOn) return;
    void this.deps.background
      .renew(this.share, this.deps.defaultVisibility())
      .catch(() => undefined);
  }

  forgetPassword(): void {
    this.deps.deviceStorage.removeItem(CHAT_BRIDGE_PASSWORD_KEY);
    this.hasPassword = false;
  }

  disconnect(): void {
    this.bridge.disconnect();
  }

  private savedPassword(): string {
    return this.deps.deviceStorage.getItem(CHAT_BRIDGE_PASSWORD_KEY) ?? "";
  }

  private listen(): void {
    if (this.stopListening) return;
    // It keeps running after the share ends, as something may still wait.
    this.deps.changes.start();
    const stops = [
      this.deps.onVaultOpening((vaultId) => this.bridge.checkVault(vaultId)),
      this.deps.onWake(() => {
        this.bridge.reconnect();
        void this.refreshAddress();
      }),
      this.deps.onHide(() => this.refreshBackground()),
      this.deps.background.hold(),
    ];
    this.stopListening = () => stops.forEach((stop) => stop());
  }

  private remember(share: SavedShare | null): void {
    const { tabStorage, deviceStorage } = this.deps;
    if (!share) return tabStorage.removeItem(CHAT_BRIDGE_SHARE_KEY);
    tabStorage.setItem(CHAT_BRIDGE_SHARE_KEY, JSON.stringify(share));
    const isRenewed = this.share?.key === share.key;
    this.share = share;
    if (isRenewed) return this.refreshBackground();
    this.backgroundState = { isOn: false, isBusy: false, failure: null };
    // Only a share that was just started still has its password on trial.
    void this.restoreBackground(share, this.tried !== null);
    // A share can only start once the relay accepted the password.
    if (!this.tried) return;
    deviceStorage.setItem(CHAT_BRIDGE_PASSWORD_KEY, this.tried);
    this.tried = null;
    this.hasPassword = true;
  }

  private handleChange(next: BridgeState): void {
    const before = this.state;
    this.state = next;
    if (next.client && !before.client)
      this.deps.notify(
        next.canWrite
          ? `${next.client} can now read and edit this vault.`
          : `${next.client} can now read this vault.`,
        "info",
      );
    if (next.status !== "ended") return;
    this.tried = null;
    if (next.endReason === "refused") this.forgetPassword();
    this.stopListening?.();
    this.stopListening = null;
    const ended = this.share;
    this.share = null;
    this.backgroundState = { isOn: false, isBusy: false, failure: null };
    // The tab that took over uses the same share, so leave that one alone.
    if (ended && next.endReason !== "opened-elsewhere")
      void this.deps.background.forget(ended.key).catch(() => undefined);
    // Ending it yourself, or failing to start, is already on screen.
    const wasSharing = before.grant !== null;
    if (wasSharing && next.endReason && next.endReason !== "disconnected")
      this.deps.notify(END_MESSAGES[next.endReason], "error");
  }
}

export const chatBridgeStore = new ChatBridgeStore();
