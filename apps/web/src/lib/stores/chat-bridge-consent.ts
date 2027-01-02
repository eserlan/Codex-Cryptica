import { CHAT_BRIDGE_ACCEPTED_KEY } from "#lib/config/chat-bridge.js";
import type { SavedShare } from "chat-bridge-engine";
import type { VaultGrantScope } from "schema";
import type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
export interface ChatBridgeConsentDetails {
  clientName?: string;
  clientId?: string | null;
  scope?: VaultGrantScope;
  consentVersion?: number;
  acceptedAt?: number;
}
// Closed tabs leave some behind, which are of no use any more.
const MAX_ACCEPTED = 10;
/** Device-local history of the shares for which Allow covered everything. */
export class ChatBridgeConsent {
  constructor(
    private readonly deps: Pick<
      ChatBridgeStoreDependencies,
      "deviceStorage" | "grantsStore"
    >,
  ) {}
  private accepted(): string[] {
    const saved = this.deps.deviceStorage.getItem(CHAT_BRIDGE_ACCEPTED_KEY);
    return saved ? saved.split(" ") : [];
  }
  private save(keys: string[]): void {
    const { deviceStorage } = this.deps;
    if (keys.length === 0) deviceStorage.removeItem(CHAT_BRIDGE_ACCEPTED_KEY);
    else
      deviceStorage.setItem(
        CHAT_BRIDGE_ACCEPTED_KEY,
        keys.slice(-MAX_ACCEPTED).join(" "),
      );
  }
  includes(key: string): boolean {
    return this.accepted().includes(key);
  }
  accept(key: string): void {
    this.save([...this.accepted().filter((k) => k !== key), key]);
  }
  forget(key: string): void {
    this.save(this.accepted().filter((k) => k !== key));
  }
  record(
    share: SavedShare,
    client: string | null,
    consent?: ChatBridgeConsentDetails,
  ): void {
    void this.deps.grantsStore
      ?.recordPairedConnection({
        sessionKey: share.key,
        ...this.clientIdentity(client, consent),
        oauthScopeCeiling: "read_write",
        expiresAt: share.grant.expiresAt,
        vaultId: share.grant.vaultId,
        scope: consent?.scope ?? "read_write",
        consentVersion: consent?.consentVersion ?? 1,
        imagesConsented: true,
      })
      .catch(() => undefined);
  }
  private clientIdentity(
    client: string | null,
    consent?: ChatBridgeConsentDetails,
  ) {
    return {
      clientId: consent?.clientId ?? null,
      clientName: consent?.clientName ?? client ?? "ChatGPT",
    };
  }
}
