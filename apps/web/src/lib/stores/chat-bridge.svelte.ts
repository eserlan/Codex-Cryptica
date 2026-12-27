import {
  ChatBridgeConnection,
  type BridgeDependencies,
  type BridgeEndReason,
  type BridgeState,
  type NoteSource,
  type SharedConnection,
} from "chat-bridge-engine";
import { isPlayerSafeEntity, type Entity } from "schema";
import { searchService as defaultSearch } from "@codex/search-orchestrator";
import { CHAT_BRIDGE_RELAY_URL } from "#lib/config/chat-bridge.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { vaultEventBus } from "#lib/stores/vault/events.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

type Bridge = Pick<
  ChatBridgeConnection,
  "state" | "start" | "disconnect" | "checkVault"
>;

export interface ChatBridgeStoreDependencies {
  source: NoteSource;
  createBridge: (deps: BridgeDependencies) => Bridge;
  /** Reports a vault as it starts opening. Returns an unsubscribe function. */
  onVaultOpening: (listener: (vaultId: string) => void) => () => void;
  notify: (message: string, type: "info" | "error") => void;
}

export const END_MESSAGES: Record<BridgeEndReason, string> = {
  disconnected: "ChatGPT is disconnected.",
  "vault-changed": "ChatGPT was disconnected because you changed vault.",
  expired: "The ChatGPT connection reached its time limit.",
  "connection-lost": "The ChatGPT connection was lost.",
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
  // Not vault.inboundConnections: it misses links saved together with an entry
  // until the vault is reloaded.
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
  source: createVaultNoteSource(vault, () => discoveryPolicyStore.aiDisabled),
  createBridge: (deps) => new ChatBridgeConnection(deps),
  onVaultOpening: (listener) =>
    vaultEventBus.subscribe((event) => {
      if (event.type === "VAULT_OPENING" || event.type === "VAULT_SWITCHED")
        listener(event.vaultId);
    }, "chat-bridge-vault-switch"),
  notify: (message, type) => notificationStore.notify(message, type),
});

/**
 * The live ChatGPT connection. It outlives the Settings window, so it also
 * tells the user when a client pairs and when sharing ends by itself.
 */
export class ChatBridgeStore {
  state = $state.raw<BridgeState>() as BridgeState;
  private readonly bridge: Bridge;
  private readonly deps: ChatBridgeStoreDependencies;
  private stopListening: (() => void) | null = null;

  constructor(deps: Partial<ChatBridgeStoreDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
    this.bridge = this.deps.createBridge({
      relayUrl: CHAT_BRIDGE_RELAY_URL,
      source: this.deps.source,
      onChange: (state) => this.handleChange(state),
    });
    this.state = this.bridge.state;
  }

  get isActive(): boolean {
    return this.state.status !== "off" && this.state.status !== "ended";
  }

  async start(password: string): Promise<void> {
    this.stopListening ??= this.deps.onVaultOpening((vaultId) =>
      this.bridge.checkVault(vaultId),
    );
    await this.bridge.start(password);
  }

  disconnect(): void {
    this.bridge.disconnect();
  }

  private handleChange(next: BridgeState): void {
    const before = this.state;
    this.state = next;
    if (next.status === "paired" && before.status !== "paired")
      this.deps.notify(`${next.client} can now read this vault.`, "info");
    if (next.status !== "ended") return;
    this.stopListening?.();
    this.stopListening = null;
    // Ending it yourself, or failing to start, is already on screen.
    const wasSharing = before.grant !== null;
    if (wasSharing && next.endReason && next.endReason !== "disconnected")
      this.deps.notify(END_MESSAGES[next.endReason], "error");
  }
}

export const chatBridgeStore = new ChatBridgeStore();
