import { BaseHandler, type P2PHandlerContext } from "./base-handler";
import type { P2PMessage } from "../p2p-protocol";
import type { P2PConnection } from "../transport/transport-interface";
import {
  normalizeGuestName,
  upsertGuestRoster,
  removeGuestFromRoster,
  deriveGuestPresenceStatus,
  buildSharedGraphPayload,
  prepareMapPayload,
  snapshotForTransport,
} from "../p2p-helpers";
import { encodeSessionSnapshot } from "../p2p-protocol";

export class VaultHandler extends BaseHandler {
  canHandle(message: P2PMessage): boolean {
    return [
      "GUEST_JOIN",
      "GUEST_LEAVE",
      "GUEST_STATUS",
      "GUEST_CHAT_TRANSCRIPT_SYNC",
    ].includes(message.type);
  }

  async handle(
    message: P2PMessage,
    connection: P2PConnection,
    context: P2PHandlerContext,
  ): Promise<void> {
    switch (message.type) {
      case "GUEST_JOIN":
        await this.handleGuestJoin(connection, message.payload, context);
        break;
      case "GUEST_LEAVE":
        await this.handleGuestLeave(connection, message.payload, context);
        break;
      case "GUEST_STATUS":
        await this.handleGuestStatus(connection.peer, message.payload, context);
        break;
      case "GUEST_CHAT_TRANSCRIPT_SYNC":
        await this.handleTranscriptSync(message.payload, context);
        break;
    }
  }

  private async handleTranscriptSync(payload: any, context: P2PHandlerContext) {
    if (!payload || typeof payload !== "object") return;
    try {
      await context.vault.saveTranscript(payload);
    } catch (err) {
      console.error("[VaultHandler] Failed to save guest transcript:", err);
    }
  }

  private async handleGuestJoin(
    conn: P2PConnection,
    payload: any,
    context: P2PHandlerContext,
  ) {
    const peerId = conn.peer;
    const { guestStore, mapSession } = context;
    const displayName = normalizeGuestName(payload?.displayName, peerId);
    const currentRoster = guestStore.guestRoster as Record<string, any>;

    // ⚡ Bolt Optimization: Loop over keys instead of Object.values() to avoid array allocation
    let hasDuplicateName = false;
    for (const key in currentRoster) {
      if (Object.prototype.hasOwnProperty.call(currentRoster, key)) {
        const guest = currentRoster[key];
        if (
          guest.peerId !== peerId &&
          guest.displayName.localeCompare(displayName, undefined, {
            sensitivity: "base",
          }) === 0
        ) {
          hasDuplicateName = true;
          break;
        }
      }
    }

    if (hasDuplicateName) {
      conn.send({
        type: "GUEST_JOIN_REJECTED",
        payload: { reason: "duplicate-display-name", displayName },
      });
      conn.close();
      return;
    }

    guestStore.guestRoster = upsertGuestRoster(guestStore.guestRoster, peerId, {
      displayName,
      status: "connected",
      currentEntityId: null,
      currentEntityTitle: null,
    });

    mapSession.rebindGuestOwnership(peerId, displayName);
    this.sendGuestRosterSnapshot(conn, context);

    const guest = (guestStore.guestRoster as Record<string, any>)[peerId];
    if (guest) {
      await this.sendInitialState(conn, context);
      context.transport.broadcast({
        type: "GUEST_STATUS",
        payload: {
          peerId: guest.peerId,
          displayName: guest.displayName,
          status: guest.status,
          currentEntityId: guest.currentEntityId,
          currentEntityTitle: guest.currentEntityTitle,
        },
      });
    }
  }

  private sendGuestRosterSnapshot(
    conn: P2PConnection,
    context: P2PHandlerContext,
  ) {
    const roster = context.guestStore.guestRoster as Record<string, any>;
    // ⚡ Bolt Optimization: Loop over keys instead of Object.values() array allocation
    for (const key in roster) {
      if (Object.prototype.hasOwnProperty.call(roster, key)) {
        const guest = roster[key];
        conn.send({
          type: "GUEST_STATUS",
          payload: {
            peerId: guest.peerId,
            displayName: guest.displayName,
            status: guest.status,
            currentEntityId: guest.currentEntityId,
            currentEntityTitle: guest.currentEntityTitle,
          },
        });
      }
    }
  }

  private async handleGuestLeave(
    conn: P2PConnection,
    _payload: any,
    context: P2PHandlerContext,
  ) {
    const peerId = conn.peer;
    const departingGuest = (
      context.guestStore.guestRoster as Record<string, any>
    )[peerId];

    if (departingGuest) {
      context.mapSession.clearGuestOwnership(peerId);
      context.guestStore.guestRoster = removeGuestFromRoster(
        context.guestStore.guestRoster,
        peerId,
      );

      context.transport.broadcast({
        type: "GUEST_STATUS",
        payload: {
          peerId,
          displayName: departingGuest.displayName,
          status: "disconnected" as const,
          currentEntityId: null,
          currentEntityTitle: null,
        },
      });
    }
    conn.close();
  }

  private async handleGuestStatus(
    peerId: string,
    payload: any,
    context: P2PHandlerContext,
  ) {
    const existingGuest = (
      context.guestStore.guestRoster as Record<string, any>
    )[peerId];
    if (!existingGuest) return;

    const currentEntityId = payload?.currentEntityId || null;
    const currentEntityTitle =
      payload?.currentEntityTitle ||
      (currentEntityId
        ? context.vault.entities[currentEntityId]?.title || currentEntityId
        : null);

    const displayName = normalizeGuestName(
      payload?.displayName,
      existingGuest.displayName || peerId,
    );

    context.guestStore.guestRoster = upsertGuestRoster(
      context.guestStore.guestRoster,
      peerId,
      {
        displayName,
        status: deriveGuestPresenceStatus(payload?.status, currentEntityId),
        currentEntityId,
        currentEntityTitle,
      },
    );

    context.mapSession.rebindGuestOwnership(peerId, displayName);
    const guest = (context.guestStore.guestRoster as Record<string, any>)[
      peerId
    ];
    if (guest) {
      context.transport.broadcast({
        type: "GUEST_STATUS",
        payload: {
          peerId: guest.peerId,
          displayName: guest.displayName,
          status: guest.status,
          currentEntityId: guest.currentEntityId,
          currentEntityTitle: guest.currentEntityTitle,
        },
      });
    }
  }

  private async sendInitialState(
    conn: P2PConnection,
    context: P2PHandlerContext,
  ) {
    const { vault, themeStore, mapStore, mapSession } = context;
    await vault.ensureDiskReconciled?.();

    const rawEntities = snapshotForTransport(vault.entities ?? {});
    const graph = buildSharedGraphPayload(
      rawEntities,
      vault.defaultVisibility,
      themeStore.currentThemeId,
    );

    conn.send({ type: "GRAPH_SYNC", payload: graph });

    if (mapStore.activeMap) {
      const mapPayload = await prepareMapPayload(
        mapStore.activeMap,
        mapStore,
        vault,
      );
      conn.send({ type: "MAP_SYNC", payload: mapPayload });
    }

    if (mapSession.mapId && mapSession.vttEnabled) {
      const sessionSnapshot = mapSession.createSnapshot();
      const payload = await encodeSessionSnapshot(sessionSnapshot);
      conn.send(payload);
    }
  }
}
