/** A vault entry as the chat client may see it. */
export interface SharedNote {
  id: string;
  title: string;
  type: string;
  aliases: string[];
  content: string;
  /** GM secrets. Always sent apart from `content` and named as such. */
  lore: string;
}

/** The app's view of the vault that is open right now. */
export interface NoteSource {
  activeVaultId(): string | null;
  /**
   * IDs of likely matches in the active vault, best first. These may match on
   * fields the client is not sent, so the bridge checks each one first.
   */
  findNotes(query: string, limit: number): Promise<string[]>;
  /** Reads one entry of the active vault, or null when it does not exist. */
  readNote(id: string): Promise<SharedNote | null>;
}

/** What the user agreed to share: every entry of this vault, until then. */
export interface ShareGrant {
  readonly vaultId: string;
  readonly expiresAt: number;
}

export interface BridgeCommand {
  name: string;
  value: string;
}

export type BridgeStatus =
  | "off"
  | "connecting"
  | "waiting-for-client"
  | "paired"
  | "ended";

export type BridgeEndReason =
  | "disconnected"
  | "vault-changed"
  | "expired"
  | "connection-lost"
  | "refused"
  | "rate-limited"
  | "unreachable";

export interface BridgeState {
  status: BridgeStatus;
  /** The vault being shared, or null when nothing is. */
  grant: ShareGrant | null;
  /** Shown to the user until a client pairs. */
  pairingCode: string | null;
  codeExpiresAt: number | null;
  /** The client's self-declared name: a label, not proof of identity. */
  client: string | null;
  endReason: BridgeEndReason | null;
}

export interface BridgeSocket {
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface BridgeDependencies {
  relayUrl: string;
  source: NoteSource;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  createSocket?: (url: string, protocols: string[]) => BridgeSocket;
  now?: () => number;
  onChange?: (state: BridgeState) => void;
}
