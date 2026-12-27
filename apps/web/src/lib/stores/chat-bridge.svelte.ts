import { vaultCreator } from "./chat-bridge-create";
import { vaultWriter } from "./chat-bridge-write";
import { entityEditingRegistry } from "./entity-editing-registry";
import type { CommitNote } from "chat-bridge-engine";
import {
  ChatBridgeConnection,
  type BridgeDependencies,
  type BridgeEndReason,
  type BridgeState,
  type NoteSource,
  type SavedShare,
  type SharedConnection,
} from "chat-bridge-engine";
import { isPlayerSafeEntity, type Entity } from "schema";
import { untrack } from "svelte";
import { searchService as defaultSearch } from "@codex/search-orchestrator";
import {
  CHAT_BRIDGE_PASSWORD_KEY,
  CHAT_BRIDGE_RELAY_URL,
  CHAT_BRIDGE_SHARE_KEY,
} from "#lib/config/chat-bridge.js";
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
  create: NonNullable<BridgeDependencies["createRecord"]>;
  createBridge: (deps: BridgeDependencies) => Bridge;
  /** Reports a vault as it starts opening. Returns an unsubscribe function. */
  onVaultOpening: (listener: (vaultId: string) => void) => () => void;
  /** Reports that the page woke up or came online. Returns an unsubscribe. */
  onWake: (listener: () => void) => () => void;
  /** Runs once a vault is open and readable. Returns a cancel function. */
  whenVaultReady: (listener: () => void) => () => void;
  /** Whether sharing may run at all: the trial is on and AI is not turned off. */
  isAllowed: () => boolean;
  notify: (message: string, type: "info" | "error") => void;
  /** Lasts as long as the tab. Holds the running share. */
  tabStorage: StorageLike;
  /** Lasts on this device. Holds the trial password. */
  deviceStorage: StorageLike;
}

export const END_MESSAGES: Record<BridgeEndReason, string> = {
  disconnected: "ChatGPT is disconnected.",
  "vault-changed": "ChatGPT was disconnected because you changed vault.",
  expired: "The ChatGPT connection reached its time limit.",
  "connection-lost": "The ChatGPT connection has ended. Get a new code.",
  "opened-elsewhere": "Another tab took over the ChatGPT connection.",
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

/** Links stored on the entry, links other entries hold to it, and nesting. */
function connectionsOf(notes: VaultView, id: string): SharedConnection[] {
  const links: SharedConnection[] = [];
  const add = (
    otherId: string,
    direction: SharedConnection["direction"],
    link: { type: string; label?: string; hidden?: boolean },
  ) => {
    const other = notes.entities[otherId];
    // A deleted entry can leave a link behind.
    if (!other) return;
    links.push({
      id: other.id,
      title: other.title,
      type: other.type,
      direction,
      relation: link.type,
      label: link.label,
      hidden: !!link.hidden || isSecret(notes, other),
    });
  };
  const entity = notes.entities[id];
  if (!entity) return links;
  if (entity.parent) add(entity.parent, "to", { type: "is inside" });
  for (const link of entity.connections ?? []) add(link.target, "to", link);
  for (const other of notes.allEntities) {
    if (other.id === id) continue;
    if (other.parent === id) add(other.id, "from", { type: "is inside" });
    for (const link of other.connections ?? [])
      if (link.target === id) add(other.id, "from", link);
  }
  return links;
}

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
        ? {
            id: entity.id,
            title: entity.title,
            type: entity.type,
            aliases: entity.aliases ?? [],
            content: entity.content ?? "",
            lore: entity.lore ?? "",
            hidden: isSecret(notes, entity),
          }
        : null;
    },
    connectionsOf: (id) => (isAiDisabled() ? [] : connectionsOf(notes, id)),
  };
}

const defaults = (): ChatBridgeStoreDependencies => ({
  create: vaultCreator(vault, (id) => entityEditingRegistry.isEditing(id)),
  write: vaultWriter(vault, (id) => entityEditingRegistry.isEditing(id)),
  source: createVaultNoteSource(vault, () => discoveryPolicyStore.aiDisabled),
  createBridge: (deps) => new ChatBridgeConnection(deps),
  onVaultOpening: (listener) =>
    vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_OPENING" || event.type === "VAULT_SWITCHED")
        listener(event.vaultId);
    }, "chat-bridge-vault-switch"),
  onWake,
  whenVaultReady,
  isAllowed: () =>
    featureFlags.isEnabled("chatBridge") && !discoveryPolicyStore.aiDisabled,
  notify: (message, type) => notificationStore.notify(message, type),
  tabStorage: browserSessionStorage,
  deviceStorage: browserStorage,
});

function onWake(listener: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === "visible") listener();
  };
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", listener);
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("online", listener);
  };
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
          this.deps.notify(
            cmd.name === "create_entity"
              ? "ChatGPT created " + cmd.title + "."
              : "ChatGPT added a relationship.",
            "info",
          );
        return result;
      },
      commitNote: async (before, edit, current) => {
        const allowed = () => this.deps.isAllowed() && current();
        const result = await this.deps.write(before, edit, allowed);
        if (result === "saved")
          this.deps.notify(
            "ChatGPT saved changes to " + before.title + ".",
            "info",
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

  /** Picks up the share this tab held before it was reloaded, if any. */
  resume(): () => void {
    const saved = this.deps.tabStorage.getItem(CHAT_BRIDGE_SHARE_KEY);
    const share = parseShare(saved);
    if (!share) return () => {};
    return this.deps.whenVaultReady(() => {
      if (this.isActive) return;
      this.listen();
      this.bridge.resume(share);
      if (!this.deps.isAllowed()) this.bridge.disconnect();
    });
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
    const stops = [
      this.deps.onVaultOpening((vaultId) => this.bridge.checkVault(vaultId)),
      this.deps.onWake(() => this.bridge.reconnect()),
    ];
    this.stopListening = () => stops.forEach((stop) => stop());
  }

  private remember(share: SavedShare | null): void {
    const { tabStorage, deviceStorage } = this.deps;
    if (!share) return tabStorage.removeItem(CHAT_BRIDGE_SHARE_KEY);
    tabStorage.setItem(CHAT_BRIDGE_SHARE_KEY, JSON.stringify(share));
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
    // Ending it yourself, or failing to start, is already on screen.
    const wasSharing = before.grant !== null;
    if (wasSharing && next.endReason && next.endReason !== "disconnected")
      this.deps.notify(END_MESSAGES[next.endReason], "error");
  }
}

export const chatBridgeStore = new ChatBridgeStore();
