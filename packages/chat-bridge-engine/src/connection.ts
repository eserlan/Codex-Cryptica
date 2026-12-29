import { Creations } from "./creations";
import { addRevision, NoteEdits } from "./edits";
import { Heartbeat, PING } from "./heartbeat";
import { ImageMutations } from "./image-mutations";
import {
  handleGetEntityImagePreview,
  handleStageEntityImageExport,
} from "./image-outbound";
import {
  ImageTransfers,
  InMemoryTransferSessionStore,
  type TransferSessionStore,
} from "./image-transfers";
import { NoteLabelEdits } from "./label-edits";
import { NoteMoves } from "./move-edits";
import { answerCommand, isGrantCurrent } from "./answer";
import type {
  BridgeCommand,
  BridgeDependencies,
  BridgeEndReason,
  BridgeSocket,
  BridgeState,
  SavedShare,
} from "./types";

const OFF: BridgeState = {
  status: "off",
  grant: null,
  pairingCode: null,
  codeExpiresAt: null,
  client: null,
  endReason: null,
};

// The last delay repeats until the share expires.
const RETRY_MS = [500, 2000, 5000, 10_000, 20_000];

interface Session {
  browserKey: string;
  pairingCode: string;
  codeExpiresAt: number;
  expiresAt: number;
}

// What the relay says when it ends a session by itself.
const END_REASONS: Record<string, BridgeEndReason> = {
  Expired: "expired",
  Gone: "connection-lost",
  Replaced: "opened-elsewhere",
  // Our own revoke is never heard, because the attempt is dropped first.
  Revoked: "ended-elsewhere",
};

interface RelayMessage {
  type?: string;
  id?: string;
  name?: string;
  value?: string;
  client?: string | null;
  /** Moves forward while the client keeps using the share. */
  expiresAt?: number;
  canWrite?: boolean;
  /** The relay answers pings, so silence means that the line is dead. */
  pings?: boolean;
  reason?: string;
  transferId?: string;
  exportId?: string;
}

/** One live share. A new object per attempt, so late replies find it closed. */
interface Attempt {
  share: SavedShare;
  socket: BridgeSocket | null;
  transfersStore: TransferSessionStore;
  activeDirectIngests: Map<AbortController, string | null>;
  activeOutboundExports: Map<AbortController, string | null>;
  hasClient?: boolean;
  canWrite?: boolean;
  /** Set once the client may write. */
  edits?: NoteEdits;
  labelEdits?: NoteLabelEdits;
  moves?: NoteMoves;
  creations?: Creations;
  imageTransfers?: ImageTransfers;
  imageMutations?: ImageMutations;
  heartbeat?: Heartbeat;
  drops: number;
  retry: ReturnType<typeof setTimeout> | null;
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
 * Shares one vault with one chat client. Editing requires a separate grant.
 *
 * A dropped connection is retried with the same key until the share expires, so
 * a locked phone or a reload does not need a new pairing. Disconnecting, another
 * vault or expiry ends the share for good.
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
  private readonly isForeground: () => boolean;
  private readonly allowDirectImageTransfer?: boolean | (() => boolean);
  private readonly allowOutboundImageExport?: boolean | (() => boolean);

  constructor(private readonly deps: BridgeDependencies) {
    this.send = deps.fetch ?? ((url, init) => fetch(url, init));
    this.createSocket =
      deps.createSocket ??
      ((url, protocols) =>
        new WebSocket(url, protocols) as unknown as BridgeSocket);
    this.now = deps.now ?? (() => Date.now());
    this.isForeground =
      deps.isForeground ??
      (() =>
        typeof document === "undefined" ||
        document.visibilityState === "visible");
    this.allowDirectImageTransfer = deps.allowDirectImageTransfer;
    this.allowOutboundImageExport = deps.allowOutboundImageExport;
  }

  private isDirectImageTransferAllowed(): boolean {
    return typeof this.allowDirectImageTransfer === "function"
      ? this.allowDirectImageTransfer()
      : Boolean(this.allowDirectImageTransfer);
  }

  private isOutboundImageExportAllowed(): boolean {
    return typeof this.allowOutboundImageExport === "function"
      ? this.allowOutboundImageExport()
      : Boolean(this.allowOutboundImageExport);
  }

  get state(): BridgeState {
    return this.current;
  }

  async start(password: string): Promise<void> {
    const vaultId = this.deps.source.activeVaultId();
    if (!vaultId) throw new Error("Open a vault before sharing it.");

    this.stop("disconnected");
    const start = ++this.starts;
    this.update({ ...OFF, status: "connecting" });

    const session = await this.open(password);
    if (start !== this.starts) {
      if (typeof session !== "string") this.revoke(session.browserKey);
      return;
    }
    if (typeof session === "string") return this.fail(session);

    const grant = { vaultId, expiresAt: session.expiresAt };
    if (!isGrantCurrent(grant, this.deps.source, this.now())) {
      this.revoke(session.browserKey);
      return this.fail("vault-changed");
    }
    const { browserKey: key, pairingCode, codeExpiresAt } = session;
    this.share({ key, grant, pairingCode, codeExpiresAt }, "connecting");
  }

  /** Picks up a share that this tab held before it was reloaded. */
  resume(share: SavedShare): void {
    if (this.attempt) return;
    this.share(share, "reconnecting");
  }

  /** Call when the page wakes up or comes online. Finds out what still works. */
  reconnect(): void {
    if (this.attempt?.retry) this.connect(this.attempt);
    else this.attempt?.heartbeat?.wake();
  }

  disconnect(): void {
    this.stop("disconnected");
  }

  /** Aborts any in-flight direct image transfers locally and on the relay. */
  revokeDirectImageTransfer(): void {
    const attempt = this.attempt;
    if (!attempt) return;
    this.abortDirectIngests(attempt, "consent_revoked");
    try {
      attempt.socket?.send(
        JSON.stringify({ type: "revoke_direct_image_transfer" }),
      );
    } catch {
      // Socket is closing or unreachable; relay fails and purges on close too.
    }
  }

  /** Aborts any in-flight outbound image previews/exports locally and on the relay. */
  revokeOutboundImageExport(): void {
    const attempt = this.attempt;
    if (!attempt) return;
    this.abortOutboundExports(attempt, "consent_revoked");
    try {
      attempt.socket?.send(
        JSON.stringify({ type: "revoke_outbound_image_export" }),
      );
    } catch {
      // Socket is closing or unreachable; relay purges on close too.
    }
  }

  private abortOutboundExports(
    attempt: Attempt,
    reason: "consent_revoked" | "cancelled",
  ): void {
    for (const controller of [...attempt.activeOutboundExports.keys()]) {
      controller.abort(reason);
    }
  }

  private cancelOutboundExport(
    attempt: Attempt,
    exportId: string | undefined,
  ): void {
    if (typeof exportId !== "string" || !exportId) return;
    for (const [controller, id] of [...attempt.activeOutboundExports]) {
      if (id === exportId) controller.abort("timeout");
    }
  }

  private cancelIfActive(attempt: Attempt, transferId: string | null): void {
    if (!transferId) return;
    const record = attempt.transfersStore.get(transferId, this.now());
    if (
      record &&
      record.sessionKey === attempt.share.key &&
      record.state !== "consumed"
    ) {
      attempt.transfersStore.cancel(transferId, this.now());
    }
  }

  private abortDirectIngests(
    attempt: Attempt,
    reason: "consent_revoked" | "cancelled",
  ): void {
    for (const [controller, transferId] of [...attempt.activeDirectIngests]) {
      controller.abort(reason);
      this.cancelIfActive(attempt, transferId);
    }
  }

  private cancelDirectTransfer(
    attempt: Attempt,
    transferId: string | undefined,
  ): void {
    if (typeof transferId !== "string" || !transferId) return;
    for (const [controller, id] of [...attempt.activeDirectIngests]) {
      if (id === transferId) controller.abort("timeout");
    }
    this.cancelIfActive(attempt, transferId);
  }

  /** Call when a vault opens. Ends the share unless it is the shared one. */
  checkVault(openVaultId = this.deps.source.activeVaultId()): void {
    const grant = this.attempt?.share.grant;
    if (grant && openVaultId !== grant.vaultId) this.stop("vault-changed");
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

  private share(share: SavedShare, status: "connecting" | "reconnecting") {
    const attempt: Attempt = {
      share,
      socket: null,
      transfersStore: this.deps.transfers ?? new InMemoryTransferSessionStore(),
      activeDirectIngests: new Map(),
      activeOutboundExports: new Map(),
      drops: 0,
      retry: null,
    };
    this.attempt = attempt;
    this.deps.remember?.(share);
    const codeWorks = this.now() < share.codeExpiresAt;
    this.update({
      ...OFF,
      status,
      grant: share.grant,
      pairingCode: codeWorks ? share.pairingCode : null,
      codeExpiresAt: codeWorks ? share.codeExpiresAt : null,
    });
    this.connect(attempt);
  }

  private connect(attempt: Attempt): void {
    if (attempt.retry) clearTimeout(attempt.retry);
    attempt.retry = null;
    attempt.heartbeat?.stop();
    if (!this.stillShared(attempt)) return;
    const url = this.deps.relayUrl.replace(/^http/, "ws") + "/connect";
    const socket = this.createSocket(url, ["cc-relay", attempt.share.key]);
    attempt.socket = socket;
    const isCurrent = () =>
      this.attempt === attempt && attempt.socket === socket;
    let greeted = false;
    const heartbeat = new Heartbeat({
      ping: () => socket.send(PING),
      onDead: () => {
        if (!isCurrent()) return;
        attempt.socket = null;
        socket.close();
        // A line that worked until now is worth trying again at once.
        if (greeted) this.connect(attempt);
        else this.retryLater(attempt);
      },
      now: this.now,
    });
    attempt.heartbeat = heartbeat;
    heartbeat.start();
    socket.onclose = () => {
      if (isCurrent()) this.retryLater(attempt);
    };
    socket.onmessage = ({ data }) => {
      if (!isCurrent()) return;
      const message = parseMessage(data);
      greeted ||= message?.type === "state";
      heartbeat.heard(message?.type === "state" ? !!message.pings : undefined);
      void this.receive(attempt, socket, message);
    };
  }

  private retryLater(attempt: Attempt): void {
    attempt.heartbeat?.stop();
    attempt.socket = null;
    if (!this.stillShared(attempt)) return;
    const delay = RETRY_MS[Math.min(attempt.drops++, RETRY_MS.length - 1)];
    attempt.retry = setTimeout(() => this.connect(attempt), delay);
    if (this.current.status !== "reconnecting")
      this.update({ ...this.current, status: "reconnecting" });
  }

  /** Ends the share, and says why, once its vault or time no longer fits. */
  private stillShared({ share: { grant } }: Attempt): boolean {
    if (isGrantCurrent(grant, this.deps.source, this.now())) return true;
    this.stop(this.now() < grant.expiresAt ? "vault-changed" : "expired");
    return false;
  }

  private async receive(
    attempt: Attempt,
    socket: BridgeSocket,
    message: RelayMessage | null,
  ): Promise<void> {
    if (message?.type === "state") {
      attempt.drops = 0;
      this.renew(attempt, message.expiresAt);
      this.setPermissions(attempt, message);
    } else if (message?.type === "ended")
      this.stop(END_REASONS[message.reason ?? ""] ?? "disconnected");
    else if (message?.type === "cancel_direct_transfer")
      this.cancelDirectTransfer(attempt, message.transferId);
    else if (message?.type === "cancel_outbound_export")
      this.cancelOutboundExport(attempt, message.exportId);
    else if (message?.type === "read")
      await this.answer(attempt, socket, message);
  }

  /** The relay decides when a share ends, so follow what it says. */
  private renew(attempt: Attempt, expiresAt: number | undefined): void {
    const { grant } = attempt.share;
    if (!Number.isFinite(expiresAt) || expiresAt === grant.expiresAt) return;
    attempt.share = {
      ...attempt.share,
      grant: { ...grant, expiresAt: expiresAt! },
    };
    this.current = { ...this.current, grant: attempt.share.grant };
    this.deps.remember?.(attempt.share);
  }

  private setPermissions(attempt: Attempt, message: RelayMessage) {
    const {
      commitNote,
      commitLabels,
      commitMove,
      createRecord,
      commitEntityImage,
      source,
      appOrigin,
      onTransferRequested,
    } = this.deps;
    const clientWrite = message.canWrite === true && !!message.client;
    const canWrite = clientWrite && !!commitNote;
    attempt.hasClient = !!message.client;
    attempt.canWrite = clientWrite;
    const keep = <T>(active: boolean, current: T | undefined, make: () => T) =>
      active ? (current ?? make()) : undefined;
    // Kept across reconnects, so that a repeated request is not run twice.
    attempt.edits = keep(
      canWrite,
      attempt.edits,
      () => new NoteEdits(commitNote!, source),
    );
    attempt.labelEdits = keep(
      canWrite && !!commitLabels,
      attempt.labelEdits,
      () => new NoteLabelEdits(commitLabels!, source),
    );
    attempt.moves = keep(
      canWrite && !!commitMove,
      attempt.moves,
      () => new NoteMoves(commitMove!, source),
    );
    attempt.creations = keep(
      canWrite && !!createRecord,
      attempt.creations,
      () => new Creations(createRecord!),
    );
    attempt.imageTransfers = keep(
      !!message.client,
      attempt.imageTransfers,
      () =>
        new ImageTransfers({
          store: attempt.transfersStore,
          source,
          grant: attempt.share.grant,
          getGrant: () => attempt.share.grant,
          sessionKey: attempt.share.key,
          appOrigin,
          now: this.now,
          onTransferRequested,
        }),
    );
    attempt.imageMutations = keep(
      canWrite && !!commitEntityImage,
      attempt.imageMutations,
      () =>
        new ImageMutations({
          store: attempt.transfersStore,
          source,
          grant: attempt.share.grant,
          getGrant: () => attempt.share.grant,
          sessionKey: attempt.share.key,
          commitEntityImage: commitEntityImage!,
          now: this.now,
        }),
    );
    this.showClient(message.client ?? null, canWrite);
  }
  private dispatch(
    attempt: Attempt,
    command: BridgeCommand,
    current: () => boolean,
  ) {
    const outboundReply = this.dispatchOutboundImage(attempt, command, current);
    if (outboundReply !== undefined) return outboundReply;

    const transferReply = this.dispatchImageTransfer(attempt, command, current);
    if (transferReply !== undefined) return transferReply;

    const { name, value } = command;
    if (
      (name === "create_entity" || name === "create_relationship") &&
      attempt.creations
    )
      return attempt.creations.apply(name, value, current);
    if (name === "update_entity" && attempt.edits)
      return attempt.edits.apply(value, current);
    if (name === "update_entity_labels" && attempt.labelEdits)
      return attempt.labelEdits.apply(value, current);
    if (name === "move_entity" && attempt.moves)
      return attempt.moves.apply(value, current);
    return answerCommand(
      command,
      attempt.share.grant,
      this.deps.source,
      this.now,
    ).catch(() => null);
  }

  private dispatchOutboundImage(
    attempt: Attempt,
    { name, value }: BridgeCommand,
    current: () => boolean,
  ): Promise<string | null> | undefined {
    if (!attempt.hasClient) return undefined;
    if (
      name !== "get_entity_image_preview" &&
      name !== "stage_entity_image_export"
    ) {
      return undefined;
    }

    const controller = new AbortController();
    let exportId: string | null = null;
    if (name === "stage_entity_image_export") {
      try {
        const parsed = JSON.parse(value) as { exportId?: unknown };
        if (typeof parsed?.exportId === "string") exportId = parsed.exportId;
      } catch {
        exportId = null;
      }
    }
    attempt.activeOutboundExports.set(controller, exportId);
    const sharedDeps = {
      source: this.deps.source,
      getGrant: () => attempt.share.grant,
      now: this.now,
      current,
      isConsentAllowed: () => this.isOutboundImageExportAllowed(),
      isForeground: this.isForeground,
      readEntityImageForExport: this.deps.readEntityImageForExport,
      encodePreviewImage: this.deps.encodePreviewImage,
      signal: controller.signal,
    };
    const work =
      name === "get_entity_image_preview"
        ? handleGetEntityImagePreview(value, sharedDeps)
        : handleStageEntityImageExport(value, {
            ...sharedDeps,
            relayUrl: this.deps.relayUrl,
            sessionKey: attempt.share.key,
            fetch: this.send,
          });
    return work.finally(() => {
      attempt.activeOutboundExports.delete(controller);
    });
  }

  private dispatchImageTransfer(
    attempt: Attempt,
    { name, value }: BridgeCommand,
    current: () => boolean,
  ): Promise<string | null> | undefined {
    if (!attempt.imageTransfers) return undefined;
    if (name === "request_image_transfer" && attempt.canWrite) {
      return attempt.imageTransfers.request(value, current);
    }
    if (name === "ingest_image_transfer" && attempt.canWrite) {
      if (!this.isDirectImageTransferAllowed()) {
        return Promise.resolve(
          JSON.stringify({
            status: "unavailable",
            transferState: "failed",
            errorCode: "consent_required",
            message:
              "Direct ChatGPT image transfer is turned off in Codex Cryptica. Enable it in Settings -> AI, or use browser-local handoff without file.",
          }),
        );
      }
      const controller = new AbortController();
      let transferId: string | null = null;
      try {
        const parsed = JSON.parse(value) as { transferId?: unknown };
        if (typeof parsed?.transferId === "string") {
          transferId = parsed.transferId;
        }
      } catch {
        transferId = null;
      }
      attempt.activeDirectIngests.set(controller, transferId);
      const isAllowed = () =>
        current() &&
        !controller.signal.aborted &&
        this.isDirectImageTransferAllowed();
      return attempt.imageTransfers
        .ingestFromRelay(value, isAllowed, {
          relayUrl: this.deps.relayUrl,
          fetch: this.send,
          signal: controller.signal,
          isConsentAllowed: () => this.isDirectImageTransferAllowed(),
          verifyPreparedImage: this.deps.verifyPreparedImage,
          onTransferReady: this.deps.onTransferReady,
        })
        .finally(() => {
          attempt.activeDirectIngests.delete(controller);
        });
    }
    if (name === "get_image_transfer_status") {
      return Promise.resolve(attempt.imageTransfers.status(value));
    }
    if (attempt.imageMutations) {
      const mutationReply = attempt.imageMutations.dispatch(
        name,
        value,
        current,
      );
      if (mutationReply !== undefined) return mutationReply;
    }
    return undefined;
  }
  private showClient(client: string | null, canWrite: boolean): void {
    this.update({
      ...this.current,
      status: client ? "paired" : "waiting-for-client",
      client,
      canWrite,
      ...(client ? { pairingCode: null, codeExpiresAt: null } : {}),
    });
  }

  private async answer(
    attempt: Attempt,
    socket: BridgeSocket,
    { id, name = "", value = "" }: RelayMessage,
  ): Promise<void> {
    if (
      name === "awake" &&
      (value === "direct_image" || value === "outbound_image")
    ) {
      if (
        this.attempt !== attempt ||
        !this.stillShared(attempt) ||
        attempt.socket !== socket
      ) {
        return;
      }
      const ack =
        value === "direct_image"
          ? {
              visible: this.isForeground(),
              directTransferConsented: this.isDirectImageTransferAllowed(),
            }
          : {
              visible: this.isForeground(),
              outboundImageConsented: this.isOutboundImageExportAllowed(),
            };
      socket.send(
        JSON.stringify({
          id,
          text: JSON.stringify(ack),
        }),
      );
      return;
    }
    const command: BridgeCommand = { name, value };
    const edits = attempt.edits;
    const labelEdits = attempt.labelEdits;
    const moves = attempt.moves;
    const imageMutations = attempt.imageMutations;
    const current = () =>
      this.attempt === attempt &&
      attempt.socket === socket &&
      attempt.edits === edits &&
      attempt.labelEdits === labelEdits &&
      attempt.moves === moves &&
      attempt.imageMutations === imageMutations &&
      this.current.status === "paired" &&
      this.stillShared(attempt);
    let text = await this.dispatch(attempt, command, current);
    if (name === "get_entity" && text && (edits || labelEdits || moves))
      text = await addRevision(text);
    // The share may have ended, or the socket changed, while the note loaded.
    if (this.attempt !== attempt || !this.stillShared(attempt)) return;
    if (attempt.socket !== socket) return;
    socket.send(
      JSON.stringify(text === null ? { id, refused: true } : { id, text }),
    );
  }

  private stop(reason: BridgeEndReason): void {
    this.starts++;
    const attempt = this.attempt;
    this.attempt = null;
    if (attempt) {
      this.abortDirectIngests(attempt, "cancelled");
      this.abortOutboundExports(attempt, "cancelled");
      attempt.transfersStore.purgeScope(
        { sessionKey: attempt.share.key },
        reason === "expired" ? "expired" : "cancelled",
      );
      if (attempt.retry) clearTimeout(attempt.retry);
      attempt.heartbeat?.stop();
      this.deps.remember?.(null);
      // Another tab holds the session now, so leave it running. One ended
      // elsewhere is gone already.
      if (reason !== "opened-elsewhere" && reason !== "ended-elsewhere")
        this.revoke(attempt.share.key);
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
