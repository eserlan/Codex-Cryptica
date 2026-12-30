import {
  ConnectRequests,
  type ConnectRequestFailure,
} from "chat-bridge-engine";
import type { RelayGrantSummary, VaultGrantScope } from "schema";
import { CHAT_BRIDGE_RELAY_URL } from "#lib/config/chat-bridge.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { announceConnected } from "#lib/services/chat-bridge-tabs.js";
import { sampleVault } from "#lib/services/sample-vault.js";
import {
  chatBridgeStore,
  endMessage,
  type ChatBridgeStore,
} from "./chat-bridge.svelte.js";

const FAILURES: Record<ConnectRequestFailure, string> = {
  expired:
    "This request has expired or was already answered. Connect again from your chat app.",
  refused: "The connection was refused. Connect again from your chat app.",
  unreachable:
    "The relay could not be reached, so nothing is shared. Check your connection, then connect again from your chat app.",
};

export type ChatConnectStep =
  | { name: "loading" }
  | { name: "asking"; client: string; error: string | null }
  /** The sample world is being made. */
  | { name: "preparing"; client: string }
  | { name: "working"; client: string }
  /** `address` continues the sign-in if the page that opened this one is gone. */
  | { name: "done"; client: string; vaultName: string; address: string }
  | { name: "failed"; message: string };

export interface ChatBridgeConnectDependencies {
  requests: Pick<ConnectRequests, "show" | "approve" | "decline">;
  bridge: Pick<
    ChatBridgeStore,
    "state" | "isActive" | "start" | "disconnect" | "acceptAll"
  >;
  /** Whether multi-vault per-connection grants are enabled. */
  isMultiVaultEnabled?: () => boolean;
  /** Why this browser cannot share a vault right now, or null. */
  obstacle: () => string | null;
  /** The open vault. `id` is null until its entries can be read. */
  vault: () => { id: string | null; name: string; isEmpty: boolean };
  /** Opens a new vault with sample entries. */
  createSample: () => Promise<void>;
  /** Hands the address to the sign-in page that opened this one. */
  sendToSignInPage: (address: string) => void;
  setOpen: (open: boolean) => void;
  /** Tells the other tabs of this browser. */
  announce: () => void;
  /** Leaves the welcome page, where no vault is loaded. */
  enterApp: () => void;
}

function obstacle(): string | null {
  if (!featureFlags.isEnabled("chatBridge"))
    return "Connecting a chat app is not available here yet.";
  // Another site could otherwise trick somebody into clicking Allow.
  if (window.self !== window.top)
    return "Open Codex Cryptica in its own tab to connect.";
  if (discoveryPolicyStore.aiDisabled)
    return "AI features are turned off. Turn them on in Settings → AI, then use the link on the sign-in page again.";
  if (vault.isGuest)
    return "You are viewing somebody else's vault. Open your own, then use the link on the sign-in page again.";
  if (vault.isInitialized && !vault.activeVaultId)
    return "Open the vault you want to share, then use the link on the sign-in page again.";
  return null;
}

const defaults = (): ChatBridgeConnectDependencies => ({
  requests: new ConnectRequests({ relayUrl: CHAT_BRIDGE_RELAY_URL }),
  bridge: chatBridgeStore,
  isMultiVaultEnabled: () => featureFlags.isEnabled("chatBridgeMultiVault"),
  obstacle,
  vault: () => ({
    id: vault.isInitialized ? vault.activeVaultId : null,
    name: vault.vaultName,
    isEmpty:
      vault.allEntities.length === 0 &&
      vault.status !== "loading" &&
      vault.status !== "error",
  }),
  createSample: () => sampleVault.create(),
  // Addressed to the relay, so no other page that opened us can read it.
  sendToSignInPage: (address) =>
    (window.opener as Window | null)?.postMessage(
      { codexConnect: address },
      new URL(CHAT_BRIDGE_RELAY_URL).origin,
    ),
  setOpen: (open) => {
    modalUIStore.showChatConnect = open;
  },
  enterApp: () => onboardingStore.dismissLandingPage(),
  announce: () => announceConnected(),
});

/** Answers a sign-in that a chat client started, without a pairing code. */
export class ChatBridgeConnect {
  step = $state.raw<ChatConnectStep>({ name: "loading" });
  selectedScope = $state<VaultGrantScope>("read_write");
  private ticket: string | null = null;
  private readonly deps: ChatBridgeConnectDependencies;

  constructor(deps: Partial<ChatBridgeConnectDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
  }

  get multiVaultEnabled(): boolean {
    return this.deps.isMultiVaultEnabled?.() ?? false;
  }

  setScope(scope: VaultGrantScope): void {
    this.selectedScope = scope;
  }

  /** The vault that Allow would share, or null while it is still opening. */
  get vaultName(): string | null {
    const { id, name } = this.deps.vault();
    return id ? name : null;
  }

  get obstacle(): string | null {
    return this.deps.obstacle();
  }

  /** An empty vault gives a chat client nothing to work with. */
  get offersSample(): boolean {
    const { id, isEmpty } = this.deps.vault();
    return this.step.name === "asking" && id !== null && isEmpty;
  }

  /** Opens a sample world instead, and asks again. Shares nothing yet. */
  async useSample(): Promise<void> {
    const { step } = this;
    if (step.name !== "asking" || !this.offersSample || this.obstacle) return;
    const { client } = step;
    this.step = { name: "preparing", client };
    let error: string | null = null;
    try {
      await this.deps.createSample();
    } catch {
      error =
        "The sample world could not be made. Check your connection, then try again.";
    }
    this.step = { name: "asking", client, error };
  }

  async open(ticket: string): Promise<void> {
    this.ticket = ticket;
    this.selectedScope = "read_write";
    this.step = { name: "loading" };
    this.deps.enterApp();
    this.deps.setOpen(true);
    const shown = await this.deps.requests.show(ticket);
    if (this.ticket !== ticket) return;
    this.step = shown.ok
      ? { name: "asking", client: shown.value.client, error: null }
      : { name: "failed", message: FAILURES[shown.reason] };
  }

  /** Shares the open vault. */
  async allow(): Promise<void> {
    const { step, ticket } = this;
    const { id: vaultId, name: vaultName } = this.deps.vault();
    if (step.name !== "asking" || !ticket || !vaultId || this.obstacle) return;
    const { client } = step;
    this.step = { name: "working", client };

    const pairingCode = await this.share(vaultId);
    if (!pairingCode) {
      // The request is still unused, so the user can try again.
      const error = this.whyEnded(
        client,
        "The vault could not be shared. Try again.",
      );
      this.step = { name: "asking", client, error };
      return;
    }
    const scope: VaultGrantScope = this.multiVaultEnabled
      ? this.selectedScope
      : "read_write";
    const expiresAt =
      this.deps.bridge.state.grant?.expiresAt ?? Date.now() + 30 * 86_400_000;
    const initialGrant: RelayGrantSummary | undefined = this.multiVaultEnabled
      ? {
          grantId: crypto.randomUUID(),
          vaultId,
          scope,
          expiresAt,
        }
      : undefined;
    const approved = initialGrant
      ? await this.deps.requests.approve(ticket, pairingCode, initialGrant)
      : await this.deps.requests.approve(ticket, pairingCode);
    if (!approved.ok) {
      // The relay may have connected it all the same, so end it either way.
      this.deps.bridge.disconnect();
      this.step = { name: "failed", message: FAILURES[approved.reason] };
      return;
    }
    if (!this.deps.bridge.isActive) {
      const message = this.whyEnded(client, endMessage("disconnected", client));
      this.step = { name: "failed", message };
      return;
    }
    this.deps.bridge.acceptAll({
      clientName: client,
      scope,
      consentVersion: 1,
      acceptedAt: Date.now(),
    });
    const address = approved.value;
    this.step = { name: "done", client, vaultName, address };
    this.deps.sendToSignInPage(address);
    this.deps.announce();
  }

  /** Starts a share of this vault. Returns its pairing code, or null. */
  private async share(vaultId: string): Promise<string | null> {
    const { bridge } = this.deps;
    await bridge.start();
    const { pairingCode, grant } = bridge.state;
    return bridge.isActive && grant?.vaultId === vaultId ? pairingCode : null;
  }

  private whyEnded(client: string, otherwise: string): string {
    const { endReason } = this.deps.bridge.state;
    return endReason ? endMessage(endReason, client) : otherwise;
  }

  private get isBusy(): boolean {
    return this.step.name === "working" || this.step.name === "preparing";
  }

  /** Says no, and tells the client so. */
  async decline(): Promise<void> {
    const { ticket } = this;
    if (this.isBusy) return;
    this.close();
    if (!ticket) return;
    const declined = await this.deps.requests.decline(ticket);
    if (declined.ok) this.deps.sendToSignInPage(declined.value);
  }

  /** Shares nothing. The link keeps working until the request expires. */
  close(): void {
    if (this.isBusy) return;
    this.ticket = null;
    this.deps.setOpen(false);
  }
}

export const chatBridgeConnect = new ChatBridgeConnect();
