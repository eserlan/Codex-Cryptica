import {
  ConnectRequests,
  type ConnectRequestFailure,
} from "chat-bridge-engine";
import { CHAT_BRIDGE_RELAY_URL } from "#lib/config/chat-bridge.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { featureFlags } from "#lib/stores/feature-flags.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { announceConnected } from "#lib/services/chat-bridge-tabs.js";
import {
  chatBridgeStore,
  END_MESSAGES,
  type ChatBridgeStore,
} from "./chat-bridge.svelte.js";

const FAILURES: Record<ConnectRequestFailure, string> = {
  expired:
    "This request has expired or was already answered. Connect again from ChatGPT.",
  refused: "The connection was refused. Connect again from ChatGPT.",
  unreachable:
    "The relay could not be reached, so nothing is shared. Check your connection, then connect again from ChatGPT.",
};

export type ChatConnectStep =
  | { name: "loading" }
  | { name: "asking"; client: string; error: string | null }
  | { name: "working"; client: string }
  /** `address` continues the sign-in if the page that opened this one is gone. */
  | { name: "done"; client: string; vaultName: string; address: string }
  | { name: "failed"; message: string };

export interface ChatBridgeConnectDependencies {
  requests: Pick<ConnectRequests, "show" | "approve" | "decline">;
  bridge: Pick<ChatBridgeStore, "state" | "isActive" | "start" | "disconnect">;
  /** Why this browser cannot share a vault right now, or null. */
  obstacle: () => string | null;
  /** The open vault. `id` is null until its entries can be read. */
  vault: () => { id: string | null; name: string };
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
    return "Connecting ChatGPT is not available here yet.";
  // Another site could otherwise trick somebody into clicking Allow.
  if (window.self !== window.top)
    return "Open Codex Cryptica in its own tab to connect ChatGPT.";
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
  obstacle,
  vault: () => ({
    id: vault.isInitialized ? vault.activeVaultId : null,
    name: vault.vaultName,
  }),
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
  private ticket: string | null = null;
  private readonly deps: ChatBridgeConnectDependencies;

  constructor(deps: Partial<ChatBridgeConnectDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
  }

  /** The vault that Allow would share, or null while it is still opening. */
  get vaultName(): string | null {
    const { id, name } = this.deps.vault();
    return id ? name : null;
  }

  get obstacle(): string | null {
    return this.deps.obstacle();
  }

  async open(ticket: string): Promise<void> {
    this.ticket = ticket;
    this.step = { name: "loading" };
    this.deps.enterApp();
    this.deps.setOpen(true);
    const shown = await this.deps.requests.show(ticket);
    if (this.ticket !== ticket) return;
    this.step = shown.ok
      ? { name: "asking", client: shown.value.client, error: null }
      : { name: "failed", message: FAILURES[shown.reason] };
  }

  /** Shares the open vault. Needs the trial password unless it is saved. */
  async allow(password?: string): Promise<void> {
    const { step, ticket } = this;
    const { id: vaultId, name: vaultName } = this.deps.vault();
    if (step.name !== "asking" || !ticket || !vaultId || this.obstacle) return;
    const { client } = step;
    this.step = { name: "working", client };

    const pairingCode = await this.share(vaultId, password);
    if (!pairingCode) {
      // The request is still unused, so the user can try again.
      const error = this.endMessage(
        "The vault could not be shared. Try again.",
      );
      this.step = { name: "asking", client, error };
      return;
    }
    const approved = await this.deps.requests.approve(ticket, pairingCode);
    if (!approved.ok) {
      // The relay may have connected it all the same, so end it either way.
      this.deps.bridge.disconnect();
      this.step = { name: "failed", message: FAILURES[approved.reason] };
      return;
    }
    if (!this.deps.bridge.isActive) {
      const message = this.endMessage("ChatGPT is disconnected.");
      this.step = { name: "failed", message };
      return;
    }
    const address = approved.value;
    this.step = { name: "done", client, vaultName, address };
    this.deps.sendToSignInPage(address);
    this.deps.announce();
  }

  /** Starts a share of this vault. Returns its pairing code, or null. */
  private async share(
    vaultId: string,
    password?: string,
  ): Promise<string | null> {
    const { bridge } = this.deps;
    await bridge.start(password);
    const { pairingCode, grant } = bridge.state;
    return bridge.isActive && grant?.vaultId === vaultId ? pairingCode : null;
  }

  private endMessage(otherwise: string): string {
    const { endReason } = this.deps.bridge.state;
    return endReason ? END_MESSAGES[endReason] : otherwise;
  }

  /** Says no, and tells the client so. */
  async decline(): Promise<void> {
    const { ticket, step } = this;
    if (step.name === "working") return;
    this.close();
    if (!ticket) return;
    const declined = await this.deps.requests.decline(ticket);
    if (declined.ok) this.deps.sendToSignInPage(declined.value);
  }

  /** Shares nothing. The link keeps working until the request expires. */
  close(): void {
    if (this.step.name === "working") return;
    this.ticket = null;
    this.deps.setOpen(false);
  }
}

export const chatBridgeConnect = new ChatBridgeConnect();
