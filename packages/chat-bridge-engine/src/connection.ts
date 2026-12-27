import { answerCommand, isGrantCurrent, MAX_SHARED_NOTES } from "./answer";
import type {
  BridgeCommand,
  BridgeDependencies,
  BridgeEndReason,
  BridgeSocket,
  BridgeState,
  ShareGrant,
} from "./types";

const OFF: BridgeState = {
  status: "off",
  grant: null,
  pairingCode: null,
  codeExpiresAt: null,
  client: null,
  endReason: null,
};

interface Session {
  browserKey: string;
  pairingCode: string;
  codeExpiresAt: number;
  expiresAt: number;
}

interface RelayMessage {
  type?: string;
  id?: string;
  name?: string;
  value?: string;
  client?: string | null;
  reason?: string;
}

/** One live share. A new object per attempt, so late replies find it closed. */
interface Attempt {
  grant: ShareGrant;
  key: string;
  socket: BridgeSocket | null;
}

function parseMessage(data: unknown): RelayMessage | null {
  if (typeof data !== "string") return null;
  try {
    const message: unknown = JSON.parse(data);
    return typeof message === "object" && message !== null ? message : null;
  } catch {
    return null;
  }
}

/**
 * Shares chosen notes of one vault with one chat client, read-only.
 *
 * Nothing is stored: the key and pairing code live in memory, so closing or
 * reloading the page ends the share. Any doubt also ends it, and starting again
 * always needs a new pairing.
 */
export class ChatBridgeConnection {
  private current: BridgeState = OFF;
  private attempt: Attempt | null = null;
  private starts = 0;
  private readonly send: NonNullable<BridgeDependencies["fetch"]>;
  private readonly createSocket: NonNullable<
    BridgeDependencies["createSocket"]
  >;
  private readonly now: () => number;

  constructor(private readonly deps: BridgeDependencies) {
    this.send = deps.fetch ?? ((url, init) => fetch(url, init));
    this.createSocket =
      deps.createSocket ??
      ((url, protocols) =>
        new WebSocket(url, protocols) as unknown as BridgeSocket);
    this.now = deps.now ?? (() => Date.now());
  }

  get state(): BridgeState {
    return this.current;
  }

  async start(password: string, noteIds: readonly string[]): Promise<void> {
    const ids = [...new Set(noteIds)];
    const vaultId = this.deps.source.activeVaultId();
    if (!vaultId) throw new Error("Open a vault before sharing notes.");
    if (ids.length === 0 || ids.length > MAX_SHARED_NOTES)
      throw new Error(`Choose between 1 and ${MAX_SHARED_NOTES} notes.`);

    this.stop("disconnected");
    const start = ++this.starts;
    this.update({ ...OFF, status: "connecting" });

    const session = await this.open(password);
    if (start !== this.starts) {
      if (typeof session !== "string") this.revoke(session.browserKey);
      return;
    }
    if (typeof session === "string") return this.fail(session);

    const grant = { vaultId, noteIds: ids, expiresAt: session.expiresAt };
    if (!isGrantCurrent(grant, this.deps.source, this.now())) {
      this.revoke(session.browserKey);
      return this.fail("vault-changed");
    }
    this.connect({ grant, key: session.browserKey, socket: null }, session);
  }

  disconnect(): void {
    this.stop("disconnected");
  }

  /** Call when the open vault may have changed. Ends the share if it has. */
  checkVault(): void {
    const grant = this.attempt?.grant;
    if (grant && this.deps.source.activeVaultId() !== grant.vaultId)
      this.stop("vault-changed");
  }

  private async open(password: string): Promise<Session | BridgeEndReason> {
    try {
      const response = await this.post("/pair", { secret: password });
      if (response.status === 429) return "rate-limited";
      if (!response.ok) return "refused";
      return (await response.json()) as Session;
    } catch {
      return "unreachable";
    }
  }

  private connect(attempt: Attempt, session: Session): void {
    this.attempt = attempt;
    const url = this.deps.relayUrl.replace(/^http/, "ws") + "/connect";
    const socket = this.createSocket(url, ["cc-relay", attempt.key]);
    attempt.socket = socket;
    socket.onclose = () => this.stopIf(attempt, "connection-lost");
    socket.onmessage = ({ data }) => void this.receive(attempt, data);
    this.update({
      ...this.current,
      grant: attempt.grant,
      pairingCode: session.pairingCode,
      codeExpiresAt: session.codeExpiresAt,
    });
  }

  private async receive(attempt: Attempt, data: unknown): Promise<void> {
    const message = parseMessage(data);
    if (!message || this.attempt !== attempt) return;
    if (message.type === "state") this.showClient(message.client ?? null);
    else if (message.type === "ended")
      this.stop(message.reason === "Expired" ? "expired" : "disconnected");
    else if (message.type === "read") await this.answer(attempt, message);
  }

  private showClient(client: string | null): void {
    this.update({
      ...this.current,
      status: client ? "paired" : "waiting-for-client",
      client,
      ...(client ? { pairingCode: null, codeExpiresAt: null } : {}),
    });
  }

  private async answer(
    attempt: Attempt,
    { id, name = "", value = "" }: RelayMessage,
  ): Promise<void> {
    const command: BridgeCommand = { name, value };
    const text = await answerCommand(
      command,
      attempt.grant,
      this.deps.source,
      this.now,
    ).catch(() => null);
    // The share may have ended while the note was loading.
    if (this.attempt !== attempt) return;
    if (!isGrantCurrent(attempt.grant, this.deps.source, this.now()))
      return this.stop(
        this.now() < attempt.grant.expiresAt ? "vault-changed" : "expired",
      );
    attempt.socket?.send(
      JSON.stringify(text === null ? { id, refused: true } : { id, text }),
    );
  }

  private stopIf(attempt: Attempt, reason: BridgeEndReason): void {
    if (this.attempt === attempt) this.stop(reason);
  }

  private stop(reason: BridgeEndReason): void {
    this.starts++;
    const attempt = this.attempt;
    this.attempt = null;
    if (attempt) {
      this.revoke(attempt.key);
      attempt.socket?.close();
    }
    if (attempt || this.current.status === "connecting") this.fail(reason);
  }

  private fail(endReason: BridgeEndReason): void {
    this.update({ ...OFF, status: "ended", endReason });
  }

  /** Best effort: closing the socket already stops every read. */
  private revoke(key: string): void {
    void this.post("/revoke", { key }).catch(() => undefined);
  }

  private post(path: string, fields: Record<string, string>) {
    return this.send(this.deps.relayUrl + path, {
      method: "POST",
      body: new URLSearchParams(fields),
      credentials: "omit",
      // Lets a revoke finish while the page is closing.
      keepalive: path === "/revoke",
    });
  }

  private update(state: BridgeState): void {
    this.current = state;
    this.deps.onChange?.(state);
  }
}
