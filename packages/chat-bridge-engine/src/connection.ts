import { parseRequestEnvelope, type RequestEnvelope } from "schema";
import { Creations } from "./creations";
import { NoteEdits, Receipts } from "./edits";
import { NoteFieldPatches } from "./entity-field-patches";
import { Heartbeat, PING } from "./heartbeat";
import { ImageMutations } from "./image-mutations";
import {
  handleGetEntityImagePreview,
  handleStageEntityImageExport,
} from "./image-outbound";
import { handleStageMapImageExport } from "./map-export";
import { handleGetMapPreview } from "./map-preview";
import {
  ImageTransfers,
  InMemoryTransferSessionStore,
  type TransferSessionStore,
} from "./image-transfers";
import { NoteAliasEdits } from "./alias-edits";
import { NoteLabelEdits } from "./label-edits";
import { NoteMoves } from "./move-edits";
import { RelationshipEdits } from "./relationship-edits";
import { answerCommand, isGrantCurrent } from "./answer";
import {
  buildClientConnectQuery,
  buildHandlerErrorReply,
  makeClientDiagnostics,
} from "./capabilities";
import {
  buildImageReadinessAck,
  resolveScopedImageProbeReply,
} from "./outbound-readiness";
import { isEnvelopeCurrent, type ScopeContext } from "./scope";
import {
  answerVaultAvailabilityProbe,
  createActiveOnlyVaultAccessProvider,
} from "./vault-context";
import type {
  BridgeCommand,
  BridgeDependencies,
  BridgeEndDetail,
  BridgeEndReason,
  BridgeSocket,
  BridgeState,
  RelayProof,
  SavedShare,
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

// These change nothing, so refusing one that was already running is the truth.
const READS = new Set([
  "get_entity",
  "list_relationships",
  "get_entity_field",
  "search_entities",
  "list_labels",
  "list_entity_images",
  "list_entity_maps",
  "get_map_preview",
  "stage_map_image_export",
  "get_entity_image_preview",
  "stage_entity_image_export",
  "audit_vault",
  "analyze_graph",
  "get_subgraph",
  "get_image_transfer_status",
  "vault_availability",
]);

/** What the relay is told while another vault is open. */
const PAUSED = { refused: true, paused: true };

const FOREGROUND_ONLY_IMAGE_OPS: Record<string, string> = {
  request_image_transfer: "request_image_transfer_direct",
  ingest_image_transfer: "ingest_image_transfer",
  add_entity_image: "add_entity_image",
  update_entity_image: "update_entity_image",
  detach_entity_image: "detach_entity_image",
  set_entity_map_image: "set_entity_map_image",
  get_entity_image_preview: "get_entity_image_preview",
  stage_entity_image_export: "stage_entity_image_export",
  get_map_preview: "get_map_preview",
  export_map_image: "export_map_image",
  stage_map_image_export: "stage_map_image_export",
};

const OUTBOUND_IMAGE_COMMANDS = new Set([
  "get_entity_image_preview",
  "get_map_preview",
  "stage_entity_image_export",
  "stage_map_image_export",
]);

function extractOutboundExportId(name: string, value: string): string | null {
  if (
    name !== "stage_entity_image_export" &&
    name !== "stage_map_image_export"
  ) {
    return null;
  }
  try {
    const parsed = JSON.parse(value) as { exportId?: unknown };
    return typeof parsed?.exportId === "string" ? parsed.exportId : null;
  } catch {
    return null;
  }
}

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

const ALLOWED_END_DETAILS: ReadonlySet<BridgeEndDetail> = new Set([
  "newer_client_active",
]);

function sanitizeEndDetail(
  reason: BridgeEndReason,
  detail: unknown,
): BridgeEndDetail | undefined {
  if (reason !== "opened-elsewhere" || typeof detail !== "string") {
    return undefined;
  }
  return ALLOWED_END_DETAILS.has(detail as BridgeEndDetail)
    ? (detail as BridgeEndDetail)
    : undefined;
}

interface RelayMessage {
  type?: string;
  id?: string;
  name?: string;
  value?: string;
  client?: string | null;
  /** Moves forward while the client keeps using the share. */
  expiresAt?: number;
  canWrite?: boolean;
  grantVersion?: number;
  selectedVaultId?: string | null;
  envelope?: RequestEnvelope;
  /** The relay answers pings, so silence means that the line is dead. */
  pings?: boolean;
  reason?: string;
  detail?: string;
  transferId?: string;
  exportId?: string;
}

const RELATIONSHIP_EDITS: ReadonlySet<string> = new Set([
  "update_relationship",
  "delete_relationship",
]);

type ScopedSource = NonNullable<
  Awaited<
    ReturnType<
      NonNullable<BridgeDependencies["vaultAccess"]>["openScopedSource"]
    >
  >
>;

/** One live share. A new object per attempt, so late replies find it closed. */
interface Attempt {
  share: SavedShare;
  /** Another vault is open. Only `vaultReady` lifts this. */
  paused: boolean;
  /** Counts pauses, so that work from before one is never sent after it. */
  pauses: number;
  socket: BridgeSocket | null;
  transfersStore: TransferSessionStore;
  activeDirectIngests: Map<AbortController, string | null>;
  activeOutboundExports: Map<AbortController, string | null>;
  hasClient?: boolean;
  canWrite?: boolean;
  /** Set once the client may write. */
  edits?: NoteEdits;
  fieldPatches?: NoteFieldPatches;
  labelEdits?: NoteLabelEdits;
  aliasEdits?: NoteAliasEdits;
  moves?: NoteMoves;
  creations?: Creations;
  relationships?: RelationshipEdits;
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
 * a locked phone or a reload does not need a new pairing. While another vault is
 * open the share is paused: it stays connected and refuses everything.
 * Disconnecting, deleting the vault or expiry ends it for good.
 */
export class ChatBridgeConnection {
  private current: BridgeState = OFF;
  private attempt: Attempt | null = null;
  private scopedPatchReceipts = new Receipts();
  private scopedRelationshipReceipts = new Receipts();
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

  async start(prove: () => Promise<RelayProof>): Promise<void> {
    const vaultId = this.deps.source.activeVaultId();
    if (!vaultId) throw new Error("Open a vault before sharing it.");

    this.stop("disconnected");
    const start = ++this.starts;
    this.update({ ...OFF, status: "connecting" });

    const proof = await prove().catch(() => null);
    if (start !== this.starts) return;
    if (!proof) return this.fail("unverified");
    const session = await this.open(proof);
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

  /** Call when a vault starts to open. Pauses unless it is the shared one. */
  checkVault(openVaultId = this.deps.source.activeVaultId()): void {
    const { attempt } = this;
    if (attempt && openVaultId !== attempt.share.grant.vaultId)
      this.pause(attempt);
  }

  /** Call once a vault has loaded. Goes on if it is the shared one. */
  vaultReady(): void {
    const { attempt } = this;
    if (!attempt?.paused || !this.isSharedVaultOpen(attempt)) return;
    attempt.paused = false;
    this.update(this.current);
  }

  /** Call when a vault is deleted. Ends the share if it was the shared one. */
  vaultDeleted(vaultId: string): void {
    if (this.attempt?.share.grant.vaultId === vaultId)
      this.stop("vault-deleted");
  }

  private isSharedVaultOpen({ share: { grant } }: Attempt): boolean {
    return this.deps.source.activeVaultId() === grant.vaultId;
  }

  private pause(attempt: Attempt): void {
    if (attempt.paused) return;
    attempt.paused = true;
    attempt.pauses++;
    // No image of the shared vault may stay behind, here or at the relay.
    this.revokeDirectImageTransfer();
    this.revokeOutboundImageExport();
    attempt.transfersStore.purgeScope(
      { sessionKey: attempt.share.key },
      "cancelled",
    );
    this.update(this.current);
  }

  private async open(proof: RelayProof): Promise<Session | BridgeEndReason> {
    try {
      const response = await this.post("/pair", { ...proof });
      if (response.status === 429) return "rate-limited";
      if (response.status === 503) {
        const { reason } = await response.json().catch(() => ({}));
        return reason === "full" || reason === "closed"
          ? reason
          : "unreachable";
      }
      if (!response.ok) return "refused";
      return (await response.json()) as Session;
    } catch {
      return "unreachable";
    }
  }

  private share(share: SavedShare, status: "connecting" | "reconnecting") {
    const attempt: Attempt = {
      share,
      paused: this.deps.source.activeVaultId() !== share.grant.vaultId,
      pauses: 0,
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
    if (this.hasExpired(attempt)) return;
    const query = buildClientConnectQuery(this.deps.clientVersion);
    const url = this.deps.relayUrl.replace(/^http/, "ws") + "/connect?" + query;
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
    if (this.hasExpired(attempt)) return;
    const delay = RETRY_MS[Math.min(attempt.drops++, RETRY_MS.length - 1)];
    attempt.retry = setTimeout(() => this.connect(attempt), delay);
    if (this.current.status !== "reconnecting")
      this.update({ ...this.current, status: "reconnecting" });
  }

  /** Ends the share once its time is up. */
  private hasExpired({ share: { grant } }: Attempt): boolean {
    if (this.now() < grant.expiresAt) return false;
    this.stop("expired");
    return true;
  }

  /** Whether the shared vault may be used now. Notices a switch by itself. */
  private canUseVault(attempt: Attempt): boolean {
    if (this.hasExpired(attempt)) return false;
    if (
      this.deps.isGrantAllowed &&
      !this.deps.isGrantAllowed(attempt.share, false)
    )
      return false;
    if (!this.isSharedVaultOpen(attempt)) this.pause(attempt);
    return !attempt.paused;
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
    } else if (message?.type === "ended") {
      const endReason = END_REASONS[message.reason ?? ""] ?? "disconnected";
      this.stop(endReason, sanitizeEndDetail(endReason, message.detail));
    } else if (message?.type === "cancel_direct_transfer")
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
      commitAliases,
      commitMove,
      commitRelationship,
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
    attempt.fieldPatches = keep(
      canWrite,
      attempt.fieldPatches,
      () => new NoteFieldPatches(commitNote!, source),
    );
    attempt.labelEdits = keep(
      canWrite && !!commitLabels,
      attempt.labelEdits,
      () => new NoteLabelEdits(commitLabels!, source),
    );
    attempt.aliasEdits = keep(
      canWrite && !!commitAliases,
      attempt.aliasEdits,
      () => new NoteAliasEdits(commitAliases!, source),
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
    attempt.relationships = keep(
      canWrite && !!commitRelationship,
      attempt.relationships,
      () =>
        new RelationshipEdits(
          commitRelationship!,
          this.scopedRelationshipReceipts,
        ),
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
    this.keepClient(attempt, message.client);
    const selectedVaultId =
      message.selectedVaultId === null ||
      typeof message.selectedVaultId === "string"
        ? message.selectedVaultId
        : undefined;
    this.showClient(message.client ?? null, canWrite, selectedVaultId);
  }
  private dispatch(
    attempt: Attempt,
    command: BridgeCommand,
    current: () => boolean,
    grant: ShareGrant = attempt.share.grant,
  ) {
    if (command.name === "vault_availability") {
      return this.dispatchVaultAvailability(attempt, command.value);
    }

    const outboundReply = this.dispatchOutboundImage(
      attempt,
      command,
      current,
      grant,
    );
    if (outboundReply !== undefined) return outboundReply;

    const transferReply = this.dispatchImageTransfer(attempt, command, current);
    if (transferReply !== undefined) return transferReply;

    const { name, value, envelope } = command;
    const scope: ScopeContext = {
      envelope,
      grant,
      now: this.now,
    };
    const writerReply = this.dispatchActiveWriter(
      attempt,
      name,
      value,
      current,
      scope,
    );
    if (writerReply) return writerReply;
    const hasWriter = Boolean(
      attempt.edits ||
      attempt.labelEdits ||
      attempt.aliasEdits ||
      attempt.moves,
    );
    const diagnostics = makeClientDiagnostics(
      "foreground",
      this.deps.clientVersion,
    );
    return answerCommand(command, grant, this.deps.source, this.now, current, {
      includeRevision: hasWriter,
      structuredErrors: true,
      diagnostics,
    }).catch((err) =>
      current() ? buildHandlerErrorReply(err, diagnostics) : null,
    );
  }

  private dispatchActiveWriter(
    attempt: Attempt,
    name: string,
    value: string,
    current: () => boolean,
    scope: ScopeContext,
  ): Promise<string | null> | undefined {
    if (
      (name === "create_entity" || name === "create_relationship") &&
      attempt.creations
    ) {
      return attempt.creations.apply(name, value, current, scope);
    }
    if (RELATIONSHIP_EDITS.has(name) && attempt.relationships) {
      return attempt.relationships.apply(name, value, current, scope);
    }
    const writers: Record<
      string,
      | {
          apply: (
            v: string,
            c: () => boolean,
            s: ScopeContext,
          ) => Promise<string | null>;
        }
      | undefined
    > = {
      update_entity: attempt.edits,
      patch_entity_field: attempt.fieldPatches,
      update_entity_labels: attempt.labelEdits,
      update_entity_aliases: attempt.aliasEdits,
      move_entity: attempt.moves,
    };
    return writers[name]?.apply(value, current, scope);
  }

  private dispatchVaultAvailability(
    attempt: Attempt,
    rawPayload: string,
  ): Promise<string | null> {
    const allowedVaultIds = this.authorisedVaultIdsFor(attempt);
    const provider =
      this.deps.vaultAccess ??
      createActiveOnlyVaultAccessProvider(this.deps.source);
    return answerVaultAvailabilityProbe(
      rawPayload,
      allowedVaultIds,
      provider,
    ).catch(() => null);
  }

  private dispatchOutboundImage(
    attempt: Attempt,
    { name, value, envelope }: BridgeCommand,
    current: () => boolean,
    grant: ShareGrant = attempt.share.grant,
  ): Promise<string | null> | undefined {
    if (!attempt.hasClient || !OUTBOUND_IMAGE_COMMANDS.has(name)) {
      return undefined;
    }

    const controller = new AbortController();
    attempt.activeOutboundExports.set(
      controller,
      extractOutboundExportId(name, value),
    );
    const sharedDeps = {
      source: this.deps.source,
      getGrant: () =>
        grant.vaultId === attempt.share.grant.vaultId
          ? attempt.share.grant
          : grant,
      now: this.now,
      current,
      isConsentAllowed: () => this.isOutboundImageExportAllowed(),
      isForeground: this.isForeground,
      readEntityImageForExport: this.deps.readEntityImageForExport,
      encodePreviewImage: this.deps.encodePreviewImage,
      signal: controller.signal,
      envelope,
    };
    const exportDeps = {
      ...sharedDeps,
      relayUrl: this.deps.relayUrl,
      sessionKey: attempt.share.key,
      fetch: this.send,
    };
    const handlers: Record<string, () => Promise<string>> = {
      get_entity_image_preview: () =>
        handleGetEntityImagePreview(value, sharedDeps),
      get_map_preview: () =>
        handleGetMapPreview(value, {
          ...sharedDeps,
          readMapForPreview: this.deps.readMapForPreview,
        }),
      stage_map_image_export: () =>
        handleStageMapImageExport(value, {
          ...exportDeps,
          readMapForPreview: this.deps.readMapForPreview,
        }),
      stage_entity_image_export: () =>
        handleStageEntityImageExport(value, exportDeps),
    };
    return handlers[name]().finally(() => {
      attempt.activeOutboundExports.delete(controller);
    });
  }

  private dispatchImageTransfer(
    attempt: Attempt,
    { name, value, envelope }: BridgeCommand,
    current: () => boolean,
  ): Promise<string | null> | undefined {
    if (!attempt.imageTransfers) return undefined;
    if (name === "request_image_transfer" && attempt.canWrite) {
      return attempt.imageTransfers.request(value, current, envelope);
    }
    if (name === "ingest_image_transfer" && attempt.canWrite) {
      return this.dispatchDirectImageIngest(attempt, value, current, envelope);
    }
    if (name === "get_image_transfer_status") {
      return Promise.resolve(attempt.imageTransfers.status(value, envelope));
    }
    return attempt.imageMutations?.dispatch(name, value, current, envelope);
  }
  private parseTransferId(raw: string): string | null {
    try {
      const parsed = JSON.parse(raw) as { transferId?: unknown };
      return typeof parsed?.transferId === "string" ? parsed.transferId : null;
    } catch {
      return null;
    }
  }

  private dispatchDirectImageIngest(
    attempt: Attempt,
    value: string,
    current: () => boolean,
    envelope?: RequestEnvelope,
  ): Promise<string | null> {
    if (!this.isDirectImageTransferAllowed()) {
      return Promise.resolve(
        JSON.stringify({
          status: "unavailable",
          transferState: "failed",
          errorCode: "consent_required",
          ...(envelope?.contractVersion === 2
            ? { vaultId: envelope.vaultId }
            : {}),
          message:
            "Images are not included in this connection. Ask the user to choose Disconnect in Settings -> AI in Codex Cryptica and connect again, or use browser-local handoff without file.",
        }),
      );
    }
    const controller = new AbortController();
    attempt.activeDirectIngests.set(controller, this.parseTransferId(value));
    const isAllowed = () =>
      current() &&
      !controller.signal.aborted &&
      this.isDirectImageTransferAllowed();
    return attempt
      .imageTransfers!.ingestFromRelay(
        value,
        isAllowed,
        {
          relayUrl: this.deps.relayUrl,
          fetch: this.send,
          signal: controller.signal,
          isConsentAllowed: () => this.isDirectImageTransferAllowed(),
          verifyPreparedImage: this.deps.verifyPreparedImage,
          onTransferReady: this.deps.onTransferReady,
        },
        envelope,
      )
      .finally(() => {
        attempt.activeDirectIngests.delete(controller);
      });
  }
  /** So that a reloaded page and the service worker know the name too. */
  private keepClient(attempt: Attempt, client: string | null | undefined) {
    if (!client || client === attempt.share.client) return;
    attempt.share = { ...attempt.share, client };
    this.deps.remember?.(attempt.share);
  }

  private showClient(
    client: string | null,
    canWrite: boolean,
    selectedVaultId?: string | null,
  ): void {
    this.update({
      ...this.current,
      status: client ? "paired" : "waiting-for-client",
      client,
      canWrite,
      ...(client ? { pairingCode: null, codeExpiresAt: null } : {}),
      ...(selectedVaultId !== undefined ? { selectedVaultId } : {}),
    });
  }

  /** Whether an image could be handed over now, for a probe that asks. */
  private imageReadiness(kind: string): object | null {
    return buildImageReadinessAck(kind, {
      tabVisible: this.isForeground(),
      directTransferConsented: this.isDirectImageTransferAllowed(),
      outboundImageConsented: this.isOutboundImageExportAllowed(),
    });
  }

  private scopedImageReadiness(
    attempt: Attempt,
    kind: string,
    envelope: RequestEnvelope,
  ): object | null {
    return resolveScopedImageProbeReply({
      kind,
      envelope,
      activeVaultId: this.deps.source.activeVaultId(),
      authorisedVaultIds: this.authorisedVaultIdsFor(attempt),
      now: this.now(),
      tabVisible: this.isForeground(),
      directTransferConsented: this.isDirectImageTransferAllowed(),
      outboundImageConsented: this.isOutboundImageExportAllowed(),
    });
  }

  private isLive(attempt: Attempt, socket: BridgeSocket): boolean {
    return this.attempt === attempt && attempt.socket === socket;
  }

  private authorisedVaultIdsFor(attempt: Attempt): ReadonlySet<string> {
    const ids = this.deps.getAuthorisedVaultIds?.();
    if (ids !== undefined) return ids instanceof Set ? ids : new Set(ids);
    return new Set([attempt.share.grant.vaultId]);
  }

  private async answerVaultAvailability(
    attempt: Attempt,
    socket: BridgeSocket,
    id: string | undefined,
    value: string,
  ): Promise<void> {
    if (this.hasExpired(attempt)) return;
    const provider =
      this.deps.vaultAccess ??
      createActiveOnlyVaultAccessProvider(this.deps.source);
    const text = await answerVaultAvailabilityProbe(
      value,
      this.authorisedVaultIdsFor(attempt),
      provider,
    ).catch(() => null);
    if (this.isLive(attempt, socket)) {
      socket.send(
        JSON.stringify(text === null ? { id, refused: true } : { id, text }),
      );
    }
  }

  private resolveEnvelope(
    rawEnvelope: unknown,
  ): { ok: true; envelope: RequestEnvelope | undefined } | { ok: false } {
    if (rawEnvelope === undefined) return { ok: true, envelope: undefined };
    const envelope = parseRequestEnvelope(rawEnvelope);
    return envelope ? { ok: true, envelope } : { ok: false };
  }

  private async answer(
    attempt: Attempt,
    socket: BridgeSocket,
    { id, name = "", value = "", envelope: rawEnvelope }: RelayMessage,
  ): Promise<void> {
    if (!this.isLive(attempt, socket)) return;
    if (name === "vault_availability") {
      await this.answerVaultAvailability(attempt, socket, id, value);
      return;
    }
    const parsed = this.resolveEnvelope(rawEnvelope);
    if (!parsed.ok) {
      if (this.isLive(attempt, socket)) {
        socket.send(JSON.stringify({ id, refused: true }));
      }
      return;
    }
    // What is known at once goes out at once, as a probe does not wait long.
    const command = { name, value, envelope: parsed.envelope };
    const reply =
      this.replyAtOnce(attempt, name, value, parsed.envelope) ??
      (await this.replyWhenReady(attempt, socket, command));
    // The share may have ended, or the socket changed, while the note loaded.
    if (reply && this.isLive(attempt, socket))
      socket.send(JSON.stringify({ id, ...reply }));
  }

  private async replyWhenReady(
    attempt: Attempt,
    socket: BridgeSocket,
    command: BridgeCommand,
  ): Promise<object | null> {
    const { name, value, envelope } = command;
    if (name === "awake") return this.replyTo(attempt, socket, command);
    await this.deps.beforeReply?.();
    if (!this.isLive(attempt, socket)) return null;
    // Another vault may have been opened meanwhile.
    return (
      this.replyAtOnce(attempt, name, value, envelope) ??
      this.replyTo(attempt, socket, command)
    );
  }

  private replyAtOnce(
    attempt: Attempt,
    name: string,
    value: string,
    envelope?: RequestEnvelope,
  ): object | null {
    if (envelope?.contractVersion === 2 && this.deps.vaultAccess) {
      if (this.hasExpired(attempt)) return null;
      if (name === "awake") {
        return this.scopedImageReadiness(attempt, value, envelope);
      }
      return null;
    }
    if (!this.canUseVault(attempt)) return PAUSED;
    const ack = name === "awake" ? this.imageReadiness(value) : null;
    return ack && { text: JSON.stringify(ack) };
  }

  private buildVaultMismatchReply(
    envelope: RequestEnvelope,
    vaultId: string,
  ): object {
    if (envelope.contractVersion !== 2) return { refused: true };
    return {
      text: JSON.stringify({
        status: "invalid",
        errorCode: "vault_mismatch",
        vaultId,
        message: "Nothing was changed. Request envelope vault mismatch.",
      }),
    };
  }

  private isEnvelopeValidForGrant(
    envelope: RequestEnvelope | undefined,
    capturedGrantId: string | undefined,
    currentGrantId: string | undefined,
  ): boolean {
    if (!envelope) return true;
    if (!isEnvelopeCurrent(envelope, this.now(), false)) return false;
    return (
      !capturedGrantId || !currentGrantId || currentGrantId === capturedGrantId
    );
  }

  private isAttemptUnchanged(
    attempt: Attempt,
    socket: BridgeSocket,
    command: BridgeCommand,
    snapshot: {
      edits: Attempt["edits"];
      labelEdits: Attempt["labelEdits"];
      aliasEdits: Attempt["aliasEdits"];
      moves: Attempt["moves"];
      imageMutations: Attempt["imageMutations"];
      relationships: Attempt["relationships"];
    },
  ): boolean {
    const grantAllowed =
      !this.deps.isGrantAllowed ||
      this.deps.isGrantAllowed(attempt.share, !READS.has(command.name));
    return (
      this.isLive(attempt, socket) &&
      attempt.edits === snapshot.edits &&
      attempt.labelEdits === snapshot.labelEdits &&
      attempt.aliasEdits === snapshot.aliasEdits &&
      attempt.moves === snapshot.moves &&
      attempt.imageMutations === snapshot.imageMutations &&
      attempt.relationships === snapshot.relationships &&
      this.current.status === "paired" &&
      grantAllowed
    );
  }

  private isUnpausedForVault(
    attempt: Attempt,
    pauses: number,
    capturedVaultId: string,
  ): boolean {
    return (
      this.canUseVault(attempt) &&
      attempt.pauses === pauses &&
      attempt.share.grant.vaultId === capturedVaultId
    );
  }

  private createCurrentCheck(
    attempt: Attempt,
    socket: BridgeSocket,
    command: BridgeCommand,
    pauses: number,
    capturedVaultId: string,
    capturedGrantId: string | undefined,
  ): () => boolean {
    const snapshot = {
      edits: attempt.edits,
      labelEdits: attempt.labelEdits,
      aliasEdits: attempt.aliasEdits,
      moves: attempt.moves,
      imageMutations: attempt.imageMutations,
      relationships: attempt.relationships,
    };
    return () =>
      this.isAttemptUnchanged(attempt, socket, command, snapshot) &&
      this.isUnpausedForVault(attempt, pauses, capturedVaultId) &&
      this.isEnvelopeValidForGrant(
        command.envelope,
        capturedGrantId,
        attempt.share.grant.grantId,
      );
  }

  /** Null when nothing certain can be said. */
  private async replyTo(
    attempt: Attempt,
    socket: BridgeSocket,
    command: BridgeCommand,
  ): Promise<object | null> {
    const { name, envelope } = command;
    if (
      envelope?.contractVersion === 2 &&
      this.deps.vaultAccess &&
      envelope.vaultId !== attempt.share.grant.vaultId
    ) {
      return this.replyToScopedVault(attempt, socket, command, envelope);
    }
    const { pauses } = attempt;
    const capturedVaultId = envelope?.vaultId ?? attempt.share.grant.vaultId;
    const capturedGrantId = envelope?.grantId ?? attempt.share.grant.grantId;
    if (envelope && envelope.vaultId !== attempt.share.grant.vaultId) {
      return this.buildVaultMismatchReply(
        envelope,
        attempt.share.grant.vaultId,
      );
    }
    const current = this.createCurrentCheck(
      attempt,
      socket,
      command,
      pauses,
      capturedVaultId,
      capturedGrantId,
    );
    const text = await this.dispatch(attempt, command, current);
    if (!this.isLive(attempt, socket)) return null;
    // A write may have been saved just before the pause, so claim nothing. The
    // relay then reports the outcome as unknown.
    if (!this.isUnpausedForVault(attempt, pauses, capturedVaultId)) {
      return READS.has(name) ? PAUSED : null;
    }
    return text === null ? { refused: true } : { text };
  }

  private buildEffectiveGrant(
    grant: ShareGrant,
    envelope: RequestEnvelope,
  ): ShareGrant {
    return {
      ...grant,
      vaultId: envelope.vaultId,
      expiresAt: envelope.expiresAt,
      grantId: envelope.grantId,
      connectionId: envelope.connectionId,
      clientId: envelope.clientId,
      scope: envelope.scope,
    };
  }

  private hasUnchangedWriters(
    attempt: Attempt,
    snapshot: {
      edits: Attempt["edits"];
      labelEdits: Attempt["labelEdits"];
      aliasEdits: Attempt["aliasEdits"];
      moves: Attempt["moves"];
      imageMutations: Attempt["imageMutations"];
      relationships: Attempt["relationships"];
    },
  ): boolean {
    return (
      attempt.edits === snapshot.edits &&
      attempt.labelEdits === snapshot.labelEdits &&
      attempt.aliasEdits === snapshot.aliasEdits &&
      attempt.moves === snapshot.moves &&
      attempt.imageMutations === snapshot.imageMutations &&
      attempt.relationships === snapshot.relationships
    );
  }

  private async replyToActiveScopedVault(
    attempt: Attempt,
    socket: BridgeSocket,
    command: BridgeCommand,
    envelope: RequestEnvelope,
    effectiveGrant: ShareGrant,
  ): Promise<object | null> {
    const snapshot = {
      edits: attempt.edits,
      labelEdits: attempt.labelEdits,
      aliasEdits: attempt.aliasEdits,
      moves: attempt.moves,
      imageMutations: attempt.imageMutations,
      relationships: attempt.relationships,
    };
    const activeCurrent = () =>
      this.isLive(attempt, socket) &&
      this.hasUnchangedWriters(attempt, snapshot) &&
      this.current.status === "paired" &&
      !this.hasExpired(attempt) &&
      this.deps.source.activeVaultId() === envelope.vaultId &&
      isEnvelopeCurrent(envelope, this.now(), false);
    const text = await this.dispatch(
      attempt,
      command,
      activeCurrent,
      effectiveGrant,
    );
    if (!this.isLive(attempt, socket)) return null;
    return text === null ? { refused: true } : { text };
  }

  private dispatchScopedWrite(
    name: string,
    value: string,
    scoped: ScopedSource,
    scopedCurrent: () => boolean,
    scope: ScopeContext,
  ): Promise<string | null> | undefined {
    if (
      (name === "create_entity" || name === "create_relationship") &&
      scoped.createRecord
    ) {
      return new Creations(scoped.createRecord).apply(
        name,
        value,
        scopedCurrent,
        scope,
      );
    }
    if (RELATIONSHIP_EDITS.has(name) && scoped.commitRelationship) {
      return new RelationshipEdits(
        scoped.commitRelationship,
        this.scopedRelationshipReceipts,
      ).apply(name, value, scopedCurrent, scope);
    }
    const writers: Record<string, (() => Promise<string | null>) | undefined> =
      {
        update_entity: scoped.commitNote
          ? () =>
              new NoteEdits(scoped.commitNote!, scoped.source).apply(
                value,
                scopedCurrent,
                scope,
              )
          : undefined,
        patch_entity_field: scoped.commitNote
          ? () =>
              new NoteFieldPatches(
                scoped.commitNote!,
                scoped.source,
                this.scopedPatchReceipts,
              ).apply(value, scopedCurrent, scope)
          : undefined,
        update_entity_labels: scoped.commitLabels
          ? () =>
              new NoteLabelEdits(scoped.commitLabels!, scoped.source).apply(
                value,
                scopedCurrent,
                scope,
              )
          : undefined,
        update_entity_aliases: scoped.commitAliases
          ? () =>
              new NoteAliasEdits(scoped.commitAliases!, scoped.source).apply(
                value,
                scopedCurrent,
                scope,
              )
          : undefined,
        move_entity: scoped.commitMove
          ? () =>
              new NoteMoves(scoped.commitMove!, scoped.source).apply(
                value,
                scopedCurrent,
                scope,
              )
          : undefined,
      };
    return writers[name]?.();
  }

  private async dispatchScopedCommand(
    attempt: Attempt,
    command: BridgeCommand,
    envelope: RequestEnvelope,
    effectiveGrant: ShareGrant,
    scoped: ScopedSource,
    scopedCurrent: () => boolean,
  ): Promise<string | null> {
    const scope: ScopeContext = {
      envelope,
      grant: effectiveGrant,
      now: this.now,
    };
    if (attempt.canWrite) {
      const written = await this.dispatchScopedWrite(
        command.name,
        command.value,
        scoped,
        () => scopedCurrent() && attempt.canWrite === true,
        scope,
      );
      if (written !== undefined) return written;
    }
    if (
      command.name === "get_image_transfer_status" &&
      attempt.imageTransfers
    ) {
      return attempt.imageTransfers.status(command.value, envelope);
    }
    const hasScopedWriter = Boolean(
      attempt.canWrite &&
      (scoped.commitNote ||
        scoped.commitLabels ||
        scoped.commitAliases ||
        scoped.commitMove),
    );
    const diagnostics = makeClientDiagnostics(
      "foreground",
      this.deps.clientVersion,
    );
    return answerCommand(
      command,
      effectiveGrant,
      scoped.source,
      this.now,
      scopedCurrent,
      {
        includeRevision: hasScopedWriter,
        structuredErrors: true,
        diagnostics,
      },
    ).catch((err) =>
      scopedCurrent() ? buildHandlerErrorReply(err, diagnostics) : null,
    );
  }

  private async replyToInactiveScopedVault(
    attempt: Attempt,
    socket: BridgeSocket,
    command: BridgeCommand,
    envelope: RequestEnvelope,
    effectiveGrant: ShareGrant,
  ): Promise<object | null> {
    const scoped = await this.deps.vaultAccess!.openScopedSource(envelope);
    if (!scoped) {
      return this.isLive(attempt, socket) ? { refused: true } : null;
    }
    try {
      const scopedCurrent = () =>
        this.isLive(attempt, socket) &&
        this.current.status === "paired" &&
        !this.hasExpired(attempt) &&
        isEnvelopeCurrent(envelope, this.now(), false);
      const text = await this.dispatchScopedCommand(
        attempt,
        command,
        envelope,
        effectiveGrant,
        scoped,
        scopedCurrent,
      );
      if (!this.isLive(attempt, socket)) return null;
      return text === null ? { refused: true } : { text };
    } finally {
      scoped.release();
    }
  }

  private async replyToScopedVault(
    attempt: Attempt,
    socket: BridgeSocket,
    command: BridgeCommand,
    envelope: RequestEnvelope,
  ): Promise<object | null> {
    if (!isEnvelopeCurrent(envelope, this.now(), false)) {
      return { refused: true };
    }
    if (
      this.deps.getAuthorisedVaultIds &&
      !this.authorisedVaultIdsFor(attempt).has(envelope.vaultId)
    ) {
      return { refused: true };
    }
    const effectiveGrant = this.buildEffectiveGrant(
      attempt.share.grant,
      envelope,
    );

    if (this.deps.source.activeVaultId() === envelope.vaultId) {
      return this.replyToActiveScopedVault(
        attempt,
        socket,
        command,
        envelope,
        effectiveGrant,
      );
    }

    if (command.name === "awake") {
      return (
        this.scopedImageReadiness(attempt, command.value, envelope) ?? {
          refused: true,
        }
      );
    }

    const foregroundOp = FOREGROUND_ONLY_IMAGE_OPS[command.name];
    if (foregroundOp) {
      return {
        text: JSON.stringify({
          status: "unavailable",
          errorCode: "tab_offline",
          reason: "foreground_required",
          vaultId: envelope.vaultId,
          operation: foregroundOp,
          message:
            "Image transfer, preview, export, and image mutation operations require Codex Cryptica to be open in a browser tab with that vault active.",
        }),
      };
    }

    return this.replyToInactiveScopedVault(
      attempt,
      socket,
      command,
      envelope,
      effectiveGrant,
    );
  }

  private stop(reason: BridgeEndReason, detail?: BridgeEndDetail): void {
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
    if (attempt || this.current.status === "connecting")
      this.fail(reason, detail);
  }

  private fail(endReason: BridgeEndReason, endDetail?: BridgeEndDetail): void {
    this.update({
      ...OFF,
      status: "ended",
      endReason,
      ...(endDetail ? { endDetail } : {}),
    });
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

  private update({ paused: _, ...state }: BridgeState): void {
    this.current = this.attempt?.paused ? { ...state, paused: true } : state;
    this.deps.onChange?.(this.current);
  }
}
