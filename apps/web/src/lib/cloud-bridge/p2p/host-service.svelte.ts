import { vault as defaultVault } from "../../stores/vault.svelte";
import { isPlayerSafeEntity } from "schema";
import { HiddenInverseFamilyLinkIndex } from "@codex/family-engine";
import { debugStore } from "../../stores/debug.svelte";
import { themeStore as defaultThemeStore } from "../../stores/theme.svelte";
import { guestStore as defaultGuestStore } from "../../stores/guest.svelte";
import { mapStore as defaultMapStore } from "../../stores/map.svelte";
import { sessionModeStore as defaultSessionModeStore } from "../../stores/ui/session-mode.svelte";
import { notificationStore as defaultNotificationStore } from "../../stores/ui/notification.svelte";
import { mapSession } from "../../stores/map-session.svelte";
import { p2pRuntimeState } from "../../stores/ui/p2p-runtime-state.svelte";
import { encodeSessionSnapshot, type P2PMessage } from "./p2p-protocol";
import {
  sanitizeSessionForGuestTransport,
  sanitizeVttMessageForGuestTransport,
} from "./p2p-helpers";
import type {
  P2PTransport,
  P2PConnection,
} from "./transport/transport-interface";
import { P2PDispatcher } from "./dispatcher/p2p-dispatcher";
import { VTTHandler } from "./handlers/vtt-handler";
import { VoiceHandler } from "./handlers/voice-handler";
import { voiceChat } from "./voice/voice-chat.svelte";
import { VaultHandler } from "./handlers/vault-handler";
import { FileHandler } from "./handlers/file-handler";
import { HostCharChatHandler } from "./handlers/host-char-chat-handler";
import { createPeer, type PeerFactory } from "./peer-factory";
import { PeerJSTransport } from "./transport/peerjs-transport";
import {
  PeerJSConnectionManager,
  type ConnectionState,
} from "./connection-manager.svelte";
import {
  type IdGenerator,
  systemIdGenerator,
  systemClock,
} from "#lib/utils/runtime-deps.js";

type HostDeps = {
  vault?: typeof defaultVault;
  themeStore?: typeof defaultThemeStore;
  guestStore?: typeof defaultGuestStore;
  mapStore?: typeof defaultMapStore;
  sessionModeStore?: typeof defaultSessionModeStore;
  notificationStore?: typeof defaultNotificationStore;
  peerFactory?: PeerFactory;
  transport?: P2PTransport;
  dispatcher?: P2PDispatcher;
  connectionManager?: PeerJSConnectionManager;
  idGenerator?: IdGenerator;
};

const SHARE_ENDED_FLUSH_MS = 200;

export class P2PHostService {
  private readonly connectionManager: PeerJSConnectionManager;
  private transport: P2PTransport;
  private dispatcher: P2PDispatcher;
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;

  connections = $state<P2PConnection[]>([]);
  _isHosting = $state(false);

  state = $state<ConnectionState>({
    status: "idle",
    latencyMs: -1,
    peerId: null,
    remotePeerId: null,
    retryCount: 0,
  });

  private readonly vault: typeof defaultVault;
  private readonly themeStore: typeof defaultThemeStore;
  private readonly guestStore: typeof defaultGuestStore;
  private readonly mapStore: typeof defaultMapStore;
  private readonly sessionModeStore: typeof defaultSessionModeStore;
  private readonly notificationStore: typeof defaultNotificationStore;
  private idGenerator: IdGenerator;

  constructor(deps: HostDeps = {}) {
    this.vault = deps.vault ?? defaultVault;
    this.themeStore = deps.themeStore ?? defaultThemeStore;
    this.guestStore = deps.guestStore ?? defaultGuestStore;
    this.mapStore = deps.mapStore ?? defaultMapStore;
    this.sessionModeStore = deps.sessionModeStore ?? defaultSessionModeStore;
    this.notificationStore = deps.notificationStore ?? defaultNotificationStore;
    this.idGenerator = deps.idGenerator ?? systemIdGenerator;

    this.connectionManager =
      deps.connectionManager ??
      new PeerJSConnectionManager(deps.peerFactory ?? createPeer);
    this.transport =
      deps.transport ??
      new PeerJSTransport({
        peerFactory: deps.peerFactory,
        idGenerator: this.idGenerator,
      });
    this.dispatcher = deps.dispatcher ?? new P2PDispatcher();

    this.setupDispatcher();
    this.setupTransportListeners();
  }

  private setupDispatcher() {
    this.dispatcher.register(new VTTHandler());
    this.dispatcher.register(new VaultHandler());
    this.dispatcher.register(new FileHandler());
    this.dispatcher.register(new HostCharChatHandler());
    this.dispatcher.register(new VoiceHandler());
  }

  private setupTransportListeners() {
    this.transport.on("connection", (conn: P2PConnection) => {
      debugStore.log("[P2P Host] New guest connected:", conn.peer);
      this.connections.push(conn);
    });

    this.transport.on("data", async ({ conn, data }) => {
      if (data && typeof data === "object") {
        if (data.type === "handshake") {
          debugStore.log("[P2P Host] Received handshake from:", conn.peer);
          const ack = {
            type: "handshake_ack",
            senderId: this.transport.id || "",
            timestamp: systemClock.now(),
            payload: null,
          };
          conn.send(ack);
          return;
        }
        if (data.type === "ping") {
          const pong = {
            type: "pong",
            senderId: this.transport.id || "",
            timestamp: (data as any).timestamp ?? systemClock.now(),
            payload: null,
          };
          conn.send(pong);
          return;
        }
      }
      // Unwrap PeerJSMessage envelope if present (e.g. from connection manager)
      let messageToDispatch = data;
      if (
        data &&
        typeof data === "object" &&
        "senderId" in data &&
        "payload" in data
      ) {
        messageToDispatch = (data as any).payload;
      }
      await this.dispatcher.dispatch(
        messageToDispatch,
        conn,
        this.getHandlerContext(),
      );
    });

    this.transport.on("error", (err) => {
      console.error("[P2P Host] Transport error:", err);
      this.state.status = "failed";
    });

    this.transport.on("close", (peerId) => {
      if (peerId) {
        this.connections = this.connections.filter((c) => c.peer !== peerId);
        // Restore cleanup on disconnect
        mapSession.clearGuestOwnership(peerId);
        const { [peerId]: _, ...rest } = this.guestStore.guestRoster;
        this.guestStore.guestRoster = rest;
      }
    });
  }

  private getHandlerContext() {
    // Lazy singleton reference — avoids circular import, resolved at runtime
    const oracle = (globalThis as any).__codex_oracle_instance__;
    return {
      vault: this.vault,
      sessionModeStore: this.sessionModeStore,
      notificationStore: this.notificationStore,
      mapSession: mapSession,
      mapStore: this.mapStore,
      themeStore: this.themeStore,
      guestStore: this.guestStore,
      transport: this.transport,
      oracle,
    };
  }

  get isHosting() {
    return this._isHosting;
  }
  get activePeerId() {
    return this.transport.id;
  }
  /** Underlying media-capable peer for the voice channel, if the transport has one. */
  get rawPeer(): unknown {
    return this.transport.rawPeer ?? null;
  }

  /** A start that has handed out its link but is not hosting yet. */
  private pendingStart: Promise<string> | null = null;

  async startHosting(onPeerId?: (peerId: string) => void): Promise<string> {
    if (this._isHosting && this.transport.id) {
      onPeerId?.(this.transport.id);
      return this.transport.id;
    }
    // Never run two starts at once: join the one in flight.
    if (this.pendingStart) {
      const id = await this.pendingStart;
      onPeerId?.(id);
      return id;
    }

    const start = this.beginHosting(onPeerId);
    this.pendingStart = start;
    try {
      return await start;
    } finally {
      if (this.pendingStart === start) this.pendingStart = null;
    }
  }

  private async beginHosting(
    onPeerId?: (peerId: string) => void,
  ): Promise<string> {
    const peerId = this.idGenerator.uuid();
    onPeerId?.(peerId);

    this.state.status = "connecting";
    const id = await this.transport.start(peerId);
    debugStore.log("[P2P Host] Hosting started. ID:", id);

    try {
      await this.vault.ensureDiskReconciled?.();
    } catch (err) {
      this.transport.stop();
      this.state.status = "failed";
      throw err;
    }

    this._isHosting = true;
    p2pRuntimeState.isHosting = true;
    this.state.status = "connected";
    this.state.peerId = id;
    mapSession.setBroadcaster((message) => this.broadcastVttMessage(message));
    mapSession.myPeerId = id;

    this.setupVaultSubscribers();
    this.startHeartbeat();

    return id;
  }

  private setupVaultSubscribers() {
    this.snapshotGuestShare();
    this.vault.onEntityUpdate = (entity) => this.broadcastEntityUpdate(entity);
    this.vault.onEntityDelete = (delId) => this.handleEntityDeleted(delId);
    this.vault.onBatchUpdate = (updates) => this.broadcastBatchUpdate(updates);
    this.vault.onDefaultVisibilityChange = () => this.broadcastGraphSync();
    this.themeStore.onThemeUpdate = (themeId) =>
      this.broadcastThemeUpdate(themeId);
    this.guestStore.guestRoster = {};
  }

  private startHeartbeat() {
    // FR-008: 30s Heartbeat Sync
    this.heartbeatInterval = setInterval(() => {
      if (this._isHosting && mapSession.vttEnabled) {
        this.broadcastSessionSnapshot();
      }
    }, 30000);
  }

  public async broadcastActiveMapSync() {
    if (!this.mapStore.activeMap) return;
    const { prepareMapPayload } = await import("./p2p-helpers");
    const payload = await prepareMapPayload(
      this.mapStore.activeMap,
      this.mapStore,
      this.vault,
    );
    this.transport.broadcast({ type: "MAP_SYNC", payload });
  }

  public async broadcastActiveMapFogSync() {
    if (!this.mapStore.activeMap) return;
    const { prepareFogPayload } = await import("./p2p-helpers");
    const payload = await prepareFogPayload(
      this.mapStore.activeMap,
      this.mapStore,
    );
    this.transport.broadcast({ type: "MAP_FOG_SYNC", payload });
  }

  broadcastVttMessage(message: P2PMessage, excludePeer?: string) {
    if (message.type === "SESSION_SNAPSHOT") {
      void this.broadcastSessionSnapshot(message.session);
      return;
    }

    // Standard mappings for pings/measurements to use mapSession context
    if (message.type === "PING") {
      this.transport.broadcast(
        {
          ...message,
          type: "MAP_PING",
          mapId: mapSession.mapId || this.mapStore.activeMapId || "",
        },
        excludePeer,
      );
      return;
    }

    if (message.type === "MEASUREMENT") {
      this.transport.broadcast(
        {
          ...message,
          type: "MAP_MEASUREMENT",
          mapId: mapSession.mapId || "",
        },
        excludePeer,
      );
      return;
    }

    this.transport.broadcast(
      sanitizeVttMessageForGuestTransport(
        message,
        (tokenId) => mapSession.tokens[tokenId],
      ),
      excludePeer,
    );
  }

  private async broadcastSessionSnapshot(
    session = mapSession.createSnapshot(),
  ) {
    const payload = await encodeSessionSnapshot(
      sanitizeSessionForGuestTransport(session),
    );
    this.transport.broadcast(payload);
  }

  /** Lets a published catalogue name a stock line after the Item it links to. */
  private catalogueOptions() {
    return {
      resolveName: (entityId: string): string | undefined =>
        this.vault.entities?.[entityId]?.title,
    };
  }

  /**
   * Which entities guests hold (`shared`) out of the ones the host knew about
   * at the last full sync (`known`). A known entity changing visibility
   * changes what other shared content may name through links to it, so it
   * re-sends the whole filtered graph instead of a single update.
   */
  private guestShare = { known: new Set<string>(), shared: new Set<string>() };
  private hiddenInverseLinks = new HiddenInverseFamilyLinkIndex();
  private hiddenInverseLinksReady = false;

  private ensureHiddenInverseLinksIndex() {
    if (!this.hiddenInverseLinksReady) {
      this.hiddenInverseLinks.rebuild(Object.values(this.vault.entities ?? {}));
      this.hiddenInverseLinksReady = true;
    }
    return this.hiddenInverseLinks.hiddenKeys;
  }

  private snapshotGuestShare() {
    const entities = this.vault.entities ?? {};
    const known = new Set(Object.keys(entities));
    const shared = new Set<string>();
    for (const id of known) {
      if (isPlayerSafeEntity(entities[id], this.vault.defaultVisibility)) {
        shared.add(id);
      }
    }
    this.guestShare = { known, shared };
    this.hiddenInverseLinks.rebuild(Object.values(entities));
    this.hiddenInverseLinksReady = true;
  }

  /** True when a known entity has just been revealed to or hidden from guests. */
  private changesGuestVisibility(entity: any): boolean {
    const { known, shared } = this.guestShare;
    const nowShared = isPlayerSafeEntity(entity, this.vault.defaultVisibility);
    if (!known.has(entity.id)) {
      // New entities cannot have been redacted from anything yet.
      known.add(entity.id);
      if (nowShared) shared.add(entity.id);
      return false;
    }
    return shared.has(entity.id) !== nowShared;
  }

  /**
   * Sends one entity's current state to guests: its player-safe projection,
   * or a delete when it is hidden from them.
   */
  private async broadcastGuestEntityState(entity: any) {
    const entitiesBefore = this.vault.entities;
    await this.vault.ensureDiskReconciled?.();
    const currentEntities = this.vault.entities ?? {};
    const reloaded = currentEntities !== entitiesBefore;
    if (reloaded) {
      this.hiddenInverseLinksReady = false;
    }
    const latestEntity = reloaded
      ? (currentEntities[entity.id] ?? entity)
      : entity;
    const { projectEntityForGuest } = await import("./p2p-helpers");
    const projected = projectEntityForGuest(
      latestEntity,
      currentEntities,
      this.vault.defaultVisibility,
      this.catalogueOptions(),
      this.ensureHiddenInverseLinksIndex(),
    );
    if (projected) {
      this.transport.broadcast({ type: "ENTITY_UPDATE", payload: projected });
    } else {
      this.broadcastEntityDelete(latestEntity.id);
    }
  }

  private async broadcastAffectedInverseOwners(
    ownerIds: Iterable<string>,
    alreadyBroadcastIds: ReadonlySet<string>,
  ) {
    const currentEntities = this.vault.entities ?? {};
    const targets: any[] = [];
    for (const ownerId of ownerIds) {
      if (alreadyBroadcastIds.has(ownerId)) continue;
      const owner = currentEntities[ownerId];
      if (owner && isPlayerSafeEntity(owner, this.vault.defaultVisibility)) {
        targets.push(owner);
      }
    }
    if (targets.length === 0) return;
    const { projectEntityForGuest } = await import("./p2p-helpers");
    const hiddenKeys = this.ensureHiddenInverseLinksIndex();
    for (const owner of targets) {
      const projected = projectEntityForGuest(
        owner,
        currentEntities,
        this.vault.defaultVisibility,
        this.catalogueOptions(),
        hiddenKeys,
      );
      if (projected) {
        this.transport.broadcast({ type: "ENTITY_UPDATE", payload: projected });
      }
    }
  }

  private async broadcastEntityUpdate(entity: any) {
    const affectedInverseOwners = this.hiddenInverseLinksReady
      ? this.hiddenInverseLinks.updateEntity(entity, this.vault.entities ?? {})
      : [];
    if (this.changesGuestVisibility(entity)) {
      await this.broadcastGraphSync();
      return;
    }
    await this.broadcastGuestEntityState(entity);
    await this.broadcastAffectedInverseOwners(
      affectedInverseOwners,
      new Set([entity.id]),
    );
  }

  private broadcastEntityDelete(id: string) {
    this.transport.broadcast({ type: "ENTITY_DELETE", payload: id });
  }

  private handleEntityDeleted(id: string) {
    this.guestShare.known.delete(id);
    this.guestShare.shared.delete(id);
    const affectedInverseOwners = this.hiddenInverseLinksReady
      ? this.hiddenInverseLinks.removeEntity(id)
      : [];
    this.broadcastEntityDelete(id);
    if (affectedInverseOwners.length > 0) {
      void this.broadcastAffectedInverseOwners(
        affectedInverseOwners,
        new Set([id]),
      );
    }
  }

  /**
   * A batch carries patches, which cannot say whether an entity is now
   * visible to guests, so each entity's full current state is used. When the
   * batch reveals or hides anything, one filtered graph replaces it all.
   */
  private async broadcastBatchUpdate(updates: Record<string, any>) {
    const allEntities = this.vault.entities ?? {};
    const entities = Object.keys(updates)
      .map((id) => allEntities[id])
      .filter((entity) => !!entity);
    const affectedInverseOwners = new Set<string>();
    if (this.hiddenInverseLinksReady) {
      for (const entity of entities) {
        for (const ownerId of this.hiddenInverseLinks.updateEntity(
          entity,
          allEntities,
        )) {
          affectedInverseOwners.add(ownerId);
        }
      }
    }
    // Check every entity, so new ones are recorded even when a resync follows.
    const visibilityChanged = entities
      .map((entity) => this.changesGuestVisibility(entity))
      .some(Boolean);
    if (visibilityChanged) {
      await this.broadcastGraphSync();
      return;
    }
    const sentIds = new Set<string>();
    for (const entity of entities) {
      sentIds.add(entity.id);
      await this.broadcastGuestEntityState(entity);
    }
    await this.broadcastAffectedInverseOwners(affectedInverseOwners, sentIds);
  }

  /** Re-sends the whole shared graph, e.g. after the default visibility changes. */
  private async broadcastGraphSync() {
    await this.vault.ensureDiskReconciled?.();
    const { buildSharedGraphPayload, snapshotForTransport } =
      await import("./p2p-helpers");
    this.snapshotGuestShare();
    this.transport.broadcast({
      type: "GRAPH_SYNC",
      payload: buildSharedGraphPayload(
        snapshotForTransport(this.vault.entities ?? {}),
        this.vault.defaultVisibility,
        this.themeStore.currentThemeId,
      ),
    });
  }

  private broadcastThemeUpdate(themeId: string) {
    this.transport.broadcast({ type: "THEME_UPDATE", payload: themeId });
  }

  public broadcastSoundBitePlay(entityId: string) {
    this.transport.broadcast({
      type: "SOUND_BITE_PLAY",
      entityId,
    });
  }

  /**
   * Ends the live share on purpose: tells guests first, so they drop the
   * shared world and stop trying to reconnect, then stops hosting. The old
   * link stops working; the next session gets a new one.
   */
  async endSession(flushMs = SHARE_ENDED_FLUSH_MS) {
    // A start in flight has already handed out its link: let it finish, then
    // stop it, so it cannot come up afterwards as a live share.
    if (this.pendingStart) {
      try {
        await this.pendingStart;
      } catch {
        // A failed start left nothing running.
      }
    }
    if (!this._isHosting) return;
    this.transport.broadcast({ type: "SHARE_ENDED" });
    // Give the message a moment to leave before the connections close.
    if (flushMs > 0) await new Promise((r) => setTimeout(r, flushMs));
    this.stopHosting();
  }

  stopHosting() {
    voiceChat.reset();
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    this.vault.onEntityUpdate = undefined;
    this.vault.onEntityDelete = undefined;
    this.vault.onBatchUpdate = undefined;
    this.vault.onDefaultVisibilityChange = undefined;
    this.themeStore.onThemeUpdate = undefined;
    this.guestStore.guestRoster = {};
    this.hiddenInverseLinks.clear();
    this.hiddenInverseLinksReady = false;
    mapSession.setBroadcaster(null);
    mapSession.myPeerId = null;
    this.transport.stop();
    this._isHosting = false;
    p2pRuntimeState.isHosting = false;
    this.state.status = "disconnected";
    this.state.peerId = null;
    this.connections = [];
  }
}

export const p2pHost = new P2PHostService();

if (typeof window !== "undefined") {
  (window as any).p2pHostService = p2pHost;
}
