import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.stubGlobal("$state", (v: any) => v);
(globalThis as any).$state = (v: any) => v;
(globalThis as any).$state.snapshot = (v: any) => v;
(globalThis as any).$derived = (v: any) => v;

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("../../stores/ui/notification.svelte", () => {
  return {
    notificationStore: {
      notify: vi.fn(),
    },
  };
});

const { mockMapSession, mockTokens } = vi.hoisted(() => {
  const tokens: any = {};
  const mms: any = {
    clearSession: vi.fn(),
    setBroadcaster: vi.fn(),
    addToken: vi.fn().mockImplementation((t) => {
      const id = t.id || "t-" + Math.random();
      tokens[id] = { id, ...t };
      return tokens[id];
    }),
    removeToken: vi.fn().mockImplementation((id) => {
      delete tokens[id];
    }),
    moveToken: vi.fn().mockImplementation((id, x, y) => {
      if (tokens[id]) {
        tokens[id].x = x;
        tokens[id].y = y;
      }
    }),
    tokens,
    initiativeManager: {
      setSnapshotData: vi.fn(),
    },
    vttEnabled: false,
    mapId: null,
    round: 1,
    createSnapshot: vi.fn().mockReturnValue({ tokens: {} }),
    handleRemoteChatMessage: vi.fn(),
    handleRemotePing: vi.fn(),
    handleRemoteMeasurement: vi.fn(),
    canMoveToken: vi.fn().mockReturnValue(true),
    canAdvanceTurn: vi.fn().mockReturnValue(true),
    advanceTurn: vi.fn().mockImplementation(() => {
      mms.round++;
    }),
    rebindGuestOwnership: vi.fn(),
    clearGuestOwnership: vi.fn(),
    remoteSelection: {} as Record<string, string>,
    myPeerId: null as string | null,
  };
  return { mockMapSession: mms, mockTokens: tokens };
});

vi.mock("../../stores/map-session.svelte", () => {
  return {
    mapSession: mockMapSession,
  };
});

import { P2PHostService } from "./host-service.svelte";
import { vault } from "../../stores/vault.svelte";
import { themeStore } from "../../stores/theme.svelte";
import { guestStore } from "../../stores/guest.svelte";
import { mapStore } from "../../stores/map.svelte";
import { EntityPersistenceService } from "../../stores/vault/entity-persistence";
import { EntityWriteMutations } from "../../stores/vault/entity-write-mutations";
import { PerformanceRecorder } from "@codex/performance-observability";
const { MockConnection, MockPeer } = vi.hoisted(() => {
  class MockConnection {
    peer: string;
    open = true;
    handlers: Record<string, ((...args: any[]) => any)[]> = {};

    constructor(peer: string) {
      this.peer = peer;
    }

    on(event: string, handler: (...args: any[]) => any) {
      if (!this.handlers[event]) this.handlers[event] = [];
      this.handlers[event].push(handler);
    }

    off(event: string, handler: (...args: any[]) => any) {
      if (this.handlers[event]) {
        this.handlers[event] = this.handlers[event].filter(
          (h) => h !== handler,
        );
      }
    }

    send = vi.fn();
    close = vi.fn();

    emit(event: string, ...args: any[]) {
      if (this.handlers[event]) {
        [...this.handlers[event]].forEach((h) => h(...args));
      }
    }
  }

  class MockPeer {
    handlers: Record<string, ((...args: any[]) => any)[]> = {};
    id: string;
    open = true;

    constructor(id = "mock-peer-id") {
      this.id = id;
    }

    on(event: string, handler: (...args: any[]) => any) {
      if (!this.handlers[event]) this.handlers[event] = [];
      this.handlers[event].push(handler);
    }

    emit(event: string, ...args: any[]) {
      if (this.handlers[event]) {
        [...this.handlers[event]].forEach((h) => h(...args));
      }
    }

    connect = vi
      .fn()
      .mockImplementation((id: string) => new MockConnection(id));
    destroy = vi.fn();
  }

  return { MockConnection, MockPeer };
});

vi.mock("peerjs", () => {
  return {
    default: MockPeer,
  };
});

vi.stubGlobal("Peer", MockPeer);
vi.stubGlobal(
  "CompressionStream",
  class {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
    constructor() {
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      this.readable = stream.readable;
      this.writable = stream.writable;
    }
  } as any,
);
vi.stubGlobal(
  "DecompressionStream",
  class {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
    constructor() {
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      this.readable = stream.readable;
      this.writable = stream.writable;
    }
  } as any,
);

vi.mock("svelte", async (importOriginal) => {
  const actual = await importOriginal<any>();
  const $state = (v: any) => v;
  $state.snapshot = (v: any) => v;
  return {
    ...actual,
    $state,
    $derived: (v: any) => v,
    $effect: (v: any) => v,
  };
});

vi.mock("../../stores/vault.svelte", () => {
  return {
    vault: {
      activeVaultId: "v1",
      entities: {
        "entity-1": { id: "entity-1", title: "Entity 1", lore: "secrets" },
      },
      defaultVisibility: "visible",
      onEntityUpdate: null,
      onEntityDelete: null,
      onBatchUpdate: null,
      resolveImageUrl: vi.fn().mockResolvedValue("blob:url"),
      getActiveVaultHandle: vi.fn(),
      updateEntity: vi.fn(),
      saveImageToVault: vi.fn(),
    },
  };
});

vi.mock("../../stores/theme.svelte", () => {
  return {
    themeStore: {
      currentThemeId: "t1",
      onThemeUpdate: null,
    },
  };
});

vi.mock("../../stores/map.svelte", () => {
  return {
    mapStore: {
      activeMapId: "map-1",
      activeMap: {
        id: "map-1",
        assetPath: "maps/test.webp",
        dimensions: { width: 400, height: 300 },
        pins: [],
        fogOfWar: { maskPath: "maps/test_mask.png" },
      },
      selectMap: vi.fn(),
      gridSize: 50,
      showGrid: true,
      showFog: true,
      loadMask: vi.fn().mockResolvedValue({
        toBlob: (cb: (blob: Blob | null) => void) =>
          cb(new Blob(["fog"], { type: "image/png" })),
      }),
    },
  };
});

describe("P2P Services", () => {
  describe("P2PHostService", () => {
    let hostService: P2PHostService;

    beforeEach(() => {
      vi.clearAllMocks();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          blob: () =>
            Promise.resolve(new Blob(["image"], { type: "image/webp" })),
        }),
      );
      guestStore.guestRoster = {};

      // Reset mockMapSession
      for (const key in mockTokens) delete mockTokens[key];
      mockMapSession.round = 1;
      mockMapSession.vttEnabled = false;
      mockMapSession.mapId = null;

      hostService = new P2PHostService({
        vault,
        themeStore,
        guestStore,
        mapStore,
        peerFactory: (id?: string) => new MockPeer(id ?? "mock-peer-id"),
      });
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    const startHostingHelper = async (hs: P2PHostService) => {
      const idPromise = hs.startHosting();
      const transport = (hs as any).transport;
      const peerInstance = (transport as any).peer;
      peerInstance.emit("open", "mock-peer-id");
      return idPromise;
    };

    it("should start hosting and return a peer ID", async () => {
      const seenIds: string[] = [];
      const idPromise = hostService.startHosting((peerId) => {
        seenIds.push(peerId);
      });
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;
      peerInstance.emit("open", "mock-peer-id");
      const id = await idPromise;
      expect(id).toBe("mock-peer-id");
    });

    it("should handle new connections and send initial graph", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const mockConn = new MockConnection("guest-1");
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      expect(hostService.connections).toHaveLength(1);

      mockConn.emit("data", {
        type: "GUEST_JOIN",
        payload: { displayName: "Ava" },
      });

      await vi.waitFor(
        () => {
          expect(mockConn.send).toHaveBeenCalledWith(
            expect.objectContaining({ type: "GRAPH_SYNC" }),
          );
        },
        { timeout: 1000 },
      );
    });

    it("should rebroadcast the active map with fresh fog data", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);

      await hostService.broadcastActiveMapSync();

      expect(mapStore.loadMask).toHaveBeenCalled();
      expect(mockConn.send).toHaveBeenCalledWith(
        expect.objectContaining({ type: "MAP_SYNC" }),
      );
    });

    it("should broadcast initiative snapshot updates to guests", async () => {
      vi.useFakeTimers();
      await startHostingHelper(hostService);
      const currentMapSession = (hostService as any).getHandlerContext()
        .mapSession;
      currentMapSession.vttEnabled = true;
      currentMapSession.mapId = "map-1";

      const transport = (hostService as any).transport;
      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);

      currentMapSession.addToken({ name: "Broadcast Trigger", x: 0, y: 0 });

      hostService.broadcastVttMessage({
        type: "TOKEN_ADDED",
        token: { id: "t1" } as any,
      });

      await vi.waitFor(
        () => {
          expect(mockConn.send).toHaveBeenCalledWith(
            expect.objectContaining({ type: "TOKEN_ADDED" }),
          );
        },
        { timeout: 1000 },
      );
      vi.useRealTimers();
    });

    it("should convert host ping and measurement broadcasts to guest map messages", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);

      mockMapSession.mapId = "map-1";

      hostService.broadcastVttMessage({
        type: "PING",
        x: 10,
        y: 20,
        color: "#f00",
        timestamp: 123,
      } as any);

      hostService.broadcastVttMessage({
        type: "MEASUREMENT",
        startX: 1,
        startY: 2,
        endX: 3,
        endY: 4,
        active: true,
      } as any);

      expect(mockConn.send).toHaveBeenCalledWith(
        expect.objectContaining({ type: "MAP_PING", mapId: "map-1" }),
      );
      expect(mockConn.send).toHaveBeenCalledWith(
        expect.objectContaining({ type: "MAP_MEASUREMENT", mapId: "map-1" }),
      );
    });

    it("should sanitize entity broadcasts before sending data to guests", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);

      await vault.onEntityUpdate?.({
        id: "entity-1",
        title: "Entity 1",
        lore: "host secret",
        _fsHandle: { private: true },
      } as any);

      vault.onBatchUpdate?.({
        "entity-1": {
          id: "entity-1",
          title: "Entity 1",
          lore: "batch secret",
          _fsHandle: { private: true },
        },
      } as any);

      await vi.waitFor(() => {
        const updates = mockConn.send.mock.calls
          .map(([message]: any[]) => message)
          .filter((message: any) => message.type === "ENTITY_UPDATE");
        // The batch goes out as the entity's full current state.
        expect(updates).toEqual([
          {
            type: "ENTITY_UPDATE",
            payload: { id: "entity-1", title: "Entity 1" },
          },
          {
            type: "ENTITY_UPDATE",
            payload: { id: "entity-1", title: "Entity 1" },
          },
        ]);
      });
    });

    it("broadcasts newly created entities to guests through immediate persistence", async () => {
      const originalEntities = vault.entities;
      try {
        vault.entities = {
          "entity-1": {
            id: "entity-1",
            title: "Entity 1",
            lore: "secrets",
          } as any,
        };
        await startHostingHelper(hostService);
        const transport = (hostService as any).transport;
        const mockConn = new MockConnection("guest-1");
        (transport as any)._connections.push(mockConn as any);

        const saveToDisk = vi.fn().mockResolvedValue(undefined);
        const persistence = new EntityPersistenceService({
          repository: {
            get entities() {
              return vault.entities as any;
            },
            enqueueSave: async (_id: string, task: () => Promise<unknown>) =>
              task(),
            saveToDisk,
          } as any,
          activeVaultId: () => vault.activeVaultId,
          isGuest: () => false,
          getSpecificVaultHandle: vi.fn().mockResolvedValue({ name: "v1" }),
          setStatus: vi.fn(),
          setErrorMessage: vi.fn(),
          onEntityUpdate: (entity) => vault.onEntityUpdate?.(entity),
          isContentLoaded: () => true,
          loadContent: vi.fn(),
          markContentLoaded: vi.fn(),
        });

        const writes = new EntityWriteMutations(
          {
            deps: {
              repository: {
                enqueueSave: async (
                  _id: string,
                  task: () => Promise<unknown>,
                ) => task(),
                saveToDisk,
              } as any,
              persistence,
              loader: {
                markContentLoaded: vi.fn(),
                unmarkContentLoaded: vi.fn(),
              } as any,
              activeVaultId: () => vault.activeVaultId,
              isGuest: () => false,
              getActiveVaultHandle: vi.fn().mockResolvedValue({ name: "v1" }),
              getActiveFolderHandle: vi.fn().mockResolvedValue(undefined),
              updateEntityCount: vi.fn().mockResolvedValue(undefined),
              getServices: () => null,
            },
            get entities() {
              return vault.entities as any;
            },
            set entities(next) {
              vault.entities = next;
            },
          },
          new PerformanceRecorder(),
        );

        const id = await writes.createEntity("character", "Lyra", {
          lore: "gm secret",
        });

        expect(id).toBe("lyra");
        expect(saveToDisk).toHaveBeenCalledOnce();
        await vi.waitFor(() => {
          const updates = mockConn.send.mock.calls
            .map(([message]: any[]) => message)
            .filter((message: any) => message.type === "ENTITY_UPDATE");
          expect(updates).toEqual([
            {
              type: "ENTITY_UPDATE",
              payload: expect.objectContaining({
                id: "lyra",
                title: "Lyra",
                type: "character",
              }),
            },
          ]);
          expect(updates[0].payload.lore).toBeUndefined();
        });
      } finally {
        vault.entities = originalEntities;
      }
    });

    describe("ending a live session", () => {
      it("tells guests the share ended before it stops hosting", async () => {
        await startHostingHelper(hostService);
        const transport = (hostService as any).transport;
        const conn = new MockConnection("guest-1");
        (transport as any)._connections.push(conn as any);
        const stop = vi.spyOn(transport, "stop");

        await hostService.endSession(0);

        expect(conn.send).toHaveBeenCalledWith({ type: "SHARE_ENDED" });
        const sentAt = conn.send.mock.invocationCallOrder.at(-1)!;
        expect(stop).toHaveBeenCalled();
        expect(stop.mock.invocationCallOrder[0]).toBeGreaterThan(sentAt);
        expect(hostService.isHosting).toBe(false);
      });

      it("stops a session that is still starting instead of letting it come up", async () => {
        const transport = (hostService as any).transport;
        const stop = vi.spyOn(transport, "stop");
        const starting = hostService.startHosting();
        const ending = hostService.endSession(0);

        (transport as any).peer.emit("open", "mock-peer-id");
        await starting;
        await ending;

        expect(stop).toHaveBeenCalled();
        expect(hostService.isHosting).toBe(false);
      });

      it("joins a start already in flight instead of starting twice", async () => {
        const transport = (hostService as any).transport;
        const start = vi.spyOn(transport, "start");
        const seen: string[] = [];
        const first = hostService.startHosting();
        const second = hostService.startHosting((id) => seen.push(id));

        (transport as any).peer.emit("open", "mock-peer-id");

        await expect(first).resolves.toBe("mock-peer-id");
        await expect(second).resolves.toBe("mock-peer-id");
        expect(start).toHaveBeenCalledTimes(1);
        expect(seen).toEqual(["mock-peer-id"]);
      });

      it("does nothing when not hosting", async () => {
        const transport = (hostService as any).transport;
        const broadcast = vi.spyOn(transport, "broadcast");
        const stop = vi.spyOn(transport, "stop");

        await hostService.endSession(0);

        expect(broadcast).not.toHaveBeenCalled();
        expect(stop).not.toHaveBeenCalled();
      });
    });

    describe("hidden entities stay with the GM", () => {
      const sent = (conn: { send: { mock: { calls: any[][] } } }) =>
        conn.send.mock.calls.map(([message]) => message);

      const withEntities = async (
        entities: Record<string, any>,
        defaultVisibility: "visible" | "hidden",
        run: (conn: any) => Promise<void>,
      ) => {
        const previous = { ...(vault.entities as any) };
        const previousVisibility = vault.defaultVisibility;
        Object.assign(vault.entities as any, entities);
        (vault as any).defaultVisibility = defaultVisibility;
        try {
          await startHostingHelper(hostService);
          const transport = (hostService as any).transport;
          const conn = new MockConnection("guest-1");
          (transport as any)._connections.push(conn as any);
          await run(conn);
        } finally {
          for (const id of Object.keys(entities)) {
            delete (vault.entities as any)[id];
          }
          Object.assign(vault.entities as any, previous);
          (vault as any).defaultVisibility = previousVisibility;
        }
      };

      it("sends an edit to a shared entity as a single update", async () => {
        await withEntities(
          { spy: { id: "spy", title: "The Spy", labels: ["revealed"] } },
          "hidden",
          async (conn) => {
            await vault.onEntityUpdate?.({
              id: "spy",
              title: "The Spy, renamed",
              labels: ["revealed"],
            } as any);

            await vi.waitFor(() => {
              expect(sent(conn)).toContainEqual({
                type: "ENTITY_UPDATE",
                payload: expect.objectContaining({ title: "The Spy, renamed" }),
              });
            });
            expect(
              sent(conn).some((message: any) => message.type === "GRAPH_SYNC"),
            ).toBe(false);
          },
        );
      });

      it("re-sends the graph with links redacted when a shared entity is hidden", async () => {
        await withEntities(
          {
            spy: { id: "spy", title: "The Spy", labels: ["revealed"] },
            tavern: {
              id: "tavern",
              title: "Tavern",
              labels: ["revealed"],
              content: "Ask for [[spy|Mira the Spy]].",
            },
          },
          "hidden",
          async (conn) => {
            (vault.entities as any).spy = {
              id: "spy",
              title: "The Spy",
              labels: [],
            };
            await vault.onEntityUpdate?.((vault.entities as any).spy);

            await vi.waitFor(() => {
              const graph = sent(conn).find(
                (message: any) => message.type === "GRAPH_SYNC",
              );
              expect(graph?.payload.entities.spy).toBeUndefined();
              expect(graph?.payload.entities.tavern.content).toBe(
                "Ask for [Redacted].",
              );
            });
            expect(JSON.stringify(sent(conn))).not.toContain("Mira");
          },
        );
      });

      it("re-sends the graph with links restored when a hidden entity is revealed", async () => {
        await withEntities(
          {
            spy: { id: "spy", title: "The Spy", labels: [] },
            tavern: {
              id: "tavern",
              title: "Tavern",
              labels: ["revealed"],
              content: "Ask for [[spy|Mira the Spy]].",
            },
          },
          "hidden",
          async (conn) => {
            (vault.entities as any).spy = {
              id: "spy",
              title: "The Spy",
              labels: ["revealed"],
            };
            vault.onBatchUpdate?.({ spy: { labels: ["revealed"] } } as any);

            await vi.waitFor(() => {
              const graph = sent(conn).find(
                (message: any) => message.type === "GRAPH_SYNC",
              );
              expect(graph?.payload.entities.spy).toBeDefined();
              expect(graph?.payload.entities.tavern.content).toBe(
                "Ask for [[spy|Mira the Spy]].",
              );
            });
          },
        );
      });

      it("sends a new entity as an update without re-sending the graph", async () => {
        await withEntities({}, "visible", async (conn) => {
          (vault.entities as any).fresh = { id: "fresh", title: "Fresh" };
          try {
            await vault.onEntityUpdate?.((vault.entities as any).fresh);
            await vi.waitFor(() => {
              expect(sent(conn)).toContainEqual({
                type: "ENTITY_UPDATE",
                payload: expect.objectContaining({ id: "fresh" }),
              });
            });
            expect(
              sent(conn).some((message: any) => message.type === "GRAPH_SYNC"),
            ).toBe(false);
          } finally {
            delete (vault.entities as any).fresh;
          }
        });
      });

      it("never sends hidden entities in a batch update", async () => {
        await withEntities(
          {
            villain: { id: "villain", title: "Secret Villain", labels: [] },
            tavern: { id: "tavern", title: "Tavern", labels: ["revealed"] },
          },
          "hidden",
          async (conn) => {
            vault.onBatchUpdate?.({
              villain: { labels: [] },
              tavern: { labels: ["revealed"] },
            } as any);

            await vi.waitFor(() => {
              expect(sent(conn)).toEqual(
                expect.arrayContaining([
                  { type: "ENTITY_DELETE", payload: "villain" },
                  {
                    type: "ENTITY_UPDATE",
                    payload: expect.objectContaining({ id: "tavern" }),
                  },
                ]),
              );
            });
            expect(JSON.stringify(sent(conn))).not.toContain("Secret Villain");
          },
        );
      });

      it("stops listening for visibility changes when hosting stops", async () => {
        await startHostingHelper(hostService);
        expect(vault.onDefaultVisibilityChange).toBeTypeOf("function");
        hostService.stopHosting();
        expect(vault.onDefaultVisibilityChange).toBeUndefined();
      });

      it("re-sends the shared graph when the default visibility changes", async () => {
        await withEntities(
          { villain: { id: "villain", title: "Secret Villain", labels: [] } },
          "hidden",
          async (conn) => {
            expect(vault.onDefaultVisibilityChange).toBeTypeOf("function");
            vault.onDefaultVisibilityChange?.("hidden");

            await vi.waitFor(() => {
              const graph = sent(conn).find(
                (message: any) => message.type === "GRAPH_SYNC",
              );
              expect(graph?.payload.defaultVisibility).toBe("hidden");
              expect(graph?.payload.entities.villain).toBeUndefined();
            });
          },
        );
      });
    });

    describe("merchant catalogue sharing (#3964)", () => {
      const CANARY = "CANARY-GM-ONLY";
      const gp = (units: number) => ({ units, currency: "gp", precision: 0 });

      const shop = (published: boolean) => ({
        id: "shop-1",
        title: "Tallow's Goods",
        type: "location",
        lore: CANARY,
        statSheet: {
          templateId: "builtin-shop-merchant",
          fields: [
            {
              id: "services",
              label: "Services",
              type: "longtext",
              value: "Repairs",
            },
            {
              id: "gm_notes",
              label: "GM notes",
              type: "longtext",
              value: CANARY,
            },
            {
              id: "stock",
              label: "Stock",
              type: "item-table",
              stockLedger: true,
              playerCatalogue: { published, fields: ["services"] },
              tradeLog: [{ tradeId: CANARY }],
              rows: [
                {
                  rowId: "rope",
                  name: "Rope",
                  stock: {
                    quantity: 2,
                    price: gp(1),
                    availability: "available",
                    note: CANARY,
                  },
                },
                {
                  rowId: "ring",
                  name: CANARY,
                  stock: { quantity: 1, availability: "hidden" },
                },
              ],
            },
          ],
        },
      });

      const sentTo = (
        conn: { send: { mock: { calls: any[][] } } },
        type: string,
      ): any[] =>
        conn.send.mock.calls
          .map(([message]) => message)
          .filter((message) => message.type === type);

      it("sends guests the published catalogue in live and batch updates, never the GM sheet", async () => {
        await startHostingHelper(hostService);
        const transport = (hostService as any).transport;
        const conn = new MockConnection("guest-1");
        (transport as any)._connections.push(conn as any);

        (vault.entities as any)["shop-1"] = shop(true);
        try {
          await vault.onEntityUpdate?.(shop(true) as any);
          vault.onBatchUpdate?.({ "shop-1": shop(true) } as any);

          await vi.waitFor(() => {
            expect(sentTo(conn, "ENTITY_UPDATE")).toHaveLength(2);
          });
        } finally {
          delete (vault.entities as any)["shop-1"];
        }
        const [update, batch] = sentTo(conn, "ENTITY_UPDATE").map(
          (message) => message.payload,
        );

        for (const sent of [update, batch]) {
          expect(JSON.stringify(sent)).not.toContain(CANARY);
          expect(sent.statSheet.fields.map((f: any) => f.id)).toEqual([
            "services",
            "stock",
          ]);
          expect(sent.statSheet.fields[1].rows).toEqual([
            { name: "Rope", stock: expect.objectContaining({ quantity: 2 }) },
          ]);
        }
      });

      it("withdraws a catalogue with an explicit empty sheet when it is unpublished", async () => {
        await startHostingHelper(hostService);
        const transport = (hostService as any).transport;
        const conn = new MockConnection("guest-1");
        (transport as any)._connections.push(conn as any);

        await vault.onEntityUpdate?.(shop(false) as any);

        await vi.waitFor(() => {
          expect(sentTo(conn, "ENTITY_UPDATE")).toHaveLength(1);
        });
        const sent = sentTo(conn, "ENTITY_UPDATE")[0].payload;
        // Guests merge updates over what they hold, so the sheet must be
        // present and empty rather than missing.
        expect(sent.statSheet).toEqual({ templateId: null, fields: [] });
        expect(JSON.stringify(sent)).not.toContain(CANARY);
      });

      it("gives a joining guest the catalogue, not the GM sheet, in the initial graph", async () => {
        (vault.entities as any)["shop-1"] = shop(true);
        try {
          await startHostingHelper(hostService);
          const transport = (hostService as any).transport;
          const peerInstance = (transport as any).peer;
          const conn = new MockConnection("guest-1");
          peerInstance.emit("connection", conn);
          conn.emit("open");
          conn.emit("data", {
            type: "GUEST_JOIN",
            payload: { displayName: "Ava" },
          });

          await vi.waitFor(() => {
            expect(sentTo(conn, "GRAPH_SYNC")).toHaveLength(1);
          });
          const graph = sentTo(conn, "GRAPH_SYNC")[0].payload;
          expect(JSON.stringify(graph)).not.toContain(CANARY);
          expect(
            graph.entities["shop-1"].statSheet.fields.map((f: any) => f.id),
          ).toEqual(["services", "stock"]);
        } finally {
          delete (vault.entities as any)["shop-1"];
        }
      });
    });

    it("should debounce token movement broadcasts into a session snapshot", async () => {
      vi.useFakeTimers();
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);

      const currentMapSession = (hostService as any).getHandlerContext()
        .mapSession;
      const token = currentMapSession.addToken({
        name: "Mover",
        x: 0,
        y: 0,
      });
      mockConn.send.mockClear();

      const tokenId = token.id;
      currentMapSession.moveToken(tokenId, 150, 200);

      await (hostService as any).broadcastSessionSnapshot();

      await vi.waitFor(
        () => {
          expect(mockConn.send).toHaveBeenCalledWith(
            expect.objectContaining({
              type: "SESSION_SNAPSHOT",
              session: expect.objectContaining({
                tokens: expect.any(Object),
              }),
            }),
          );
        },
        { timeout: 1000 },
      );

      vi.useRealTimers();
    });

    it("should remove a guest token when the guest sends TOKEN_REMOVED", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const currentMapSession = (hostService as any).getHandlerContext()
        .mapSession;
      const token = currentMapSession.addToken({
        name: "Disposable",
        x: 0,
        y: 0,
        ownerPeerId: "guest-1",
      });
      const tokenId = token.id;

      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      mockConn.emit("data", {
        type: "TOKEN_REMOVED",
        tokenId,
      });

      await vi.waitFor(
        () => {
          expect(currentMapSession.tokens[tokenId]).toBeUndefined();
        },
        { timeout: 1000 },
      );
    });

    it("should let a guest advance the turn when they own the active token", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const currentMapSession = (hostService as any).getHandlerContext()
        .mapSession;
      const guestToken = currentMapSession.addToken({
        name: "Guest Turn",
        x: 0,
        y: 0,
        ownerPeerId: "guest-1",
      });
      currentMapSession.initiativeManager.setSnapshotData(
        [guestToken!.id],
        {},
        1,
        0,
      );

      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      mockConn.emit("data", {
        type: "TURN_ADVANCE",
      });

      await vi.waitFor(
        () => {
          expect(currentMapSession.round).toBe(2);
        },
        { timeout: 1000 },
      );
    });

    it("should rebroadcast only fog updates without re-sending the map image", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);

      await hostService.broadcastActiveMapFogSync();

      expect(mapStore.loadMask).toHaveBeenCalled();
      expect(mockConn.send).toHaveBeenCalledWith(
        expect.objectContaining({ type: "MAP_FOG_SYNC" }),
      );
    });

    it("should track joined guests and their status", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const mockConn = new MockConnection("guest-1");
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      mockConn.emit("data", {
        type: "GUEST_JOIN",
        payload: { displayName: "Ava" },
      });

      expect(guestStore.guestRoster["guest-1"]).toBeDefined();
      expect(guestStore.guestRoster["guest-1"].displayName).toBe("Ava");
    });

    it("should clear guest roster and ownership when a connection closes", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const mockConn = new MockConnection("guest-1");
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      mockConn.emit("data", {
        type: "GUEST_JOIN",
        payload: { displayName: "Ava" },
      });

      expect(guestStore.guestRoster["guest-1"]).toBeDefined();

      mockConn.emit("close");

      expect(guestStore.guestRoster["guest-1"]).toBeUndefined();
      expect(mockMapSession.clearGuestOwnership).toHaveBeenCalledWith(
        "guest-1",
      );
    });

    it("should respond to handshake with a handshake_ack message", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const mockConn = new MockConnection("guest-1");
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      mockConn.emit("data", {
        type: "handshake",
        senderId: "guest-1",
        timestamp: Date.now(),
        payload: { clientPeerId: "guest-1" },
      });

      expect(mockConn.send).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "handshake_ack",
          senderId: "mock-peer-id",
        }),
      );
    });

    it("should respond to ping with a pong message", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const mockConn = new MockConnection("guest-1");
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      const pingTimestamp = 123456789;
      mockConn.emit("data", {
        type: "ping",
        senderId: "guest-1",
        timestamp: pingTimestamp,
        payload: null,
      });

      expect(mockConn.send).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "pong",
          senderId: "mock-peer-id",
          timestamp: pingTimestamp,
        }),
      );
    });

    it("should unwrap a PeerJSMessage envelope before dispatching", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const peerInstance = (transport as any).peer;

      const mockConn = new MockConnection("guest-1");
      peerInstance.emit("connection", mockConn);
      mockConn.emit("open");

      const dispatchSpy = vi
        .spyOn((hostService as any).dispatcher, "dispatch")
        .mockResolvedValue(true);

      const wrappedPayload = {
        type: "GET_FILE",
        path: "images/test.png",
        requestId: "req-123",
      };

      mockConn.emit("data", {
        type: "GET_FILE",
        senderId: "guest-1",
        timestamp: Date.now(),
        payload: wrappedPayload,
      });

      expect(dispatchSpy).toHaveBeenCalledWith(
        wrappedPayload,
        expect.any(Object),
        expect.any(Object),
      );

      dispatchSpy.mockRestore();
    });

    it("should stop hosting and clear connections", async () => {
      await startHostingHelper(hostService);
      const transport = (hostService as any).transport;
      const mockConn = new MockConnection("guest-1");
      (transport as any)._connections.push(mockConn as any);

      hostService.stopHosting();

      expect(hostService.connections.length).toBe(0);
      expect((hostService as any)._isHosting).toBe(false);
      expect(mockMapSession.myPeerId).toBeNull();
    });

    it("waits for disk reconciliation before hosting and suppresses hidden inverse family links incrementally on live updates", async () => {
      const originalEntities = vault.entities;
      const originalEnsure = (vault as any).ensureDiskReconciled;
      try {
        const tobin = {
          id: "tobin",
          type: "character",
          title: "Tobin",
          connections: [
            {
              target: "odile",
              type: "parent_of",
              label: "Mother",
              strength: 1,
              hidden: false,
            },
          ],
        };
        const odile = {
          id: "odile",
          type: "character",
          title: "Odile",
          connections: [
            {
              target: "tobin",
              type: "child_of",
              label: "Daughter",
              strength: 1,
              hidden: false,
            },
          ],
        };
        vault.entities = { tobin, odile } as any;
        const ensureDiskReconciled = vi.fn(async () => {
          vault.entities.tobin.connections[0].hidden = true;
        });
        (vault as any).ensureDiskReconciled = ensureDiskReconciled;

        await startHostingHelper(hostService);
        expect(ensureDiskReconciled).toHaveBeenCalledOnce();

        const transport = (hostService as any).transport;
        const mockConn = new MockConnection("guest-1");
        (transport as any)._connections.push(mockConn as any);

        await vault.onEntityUpdate?.(vault.entities.odile as any);
        const firstUpdate = mockConn.send.mock.calls.at(-1)?.[0];
        expect(firstUpdate?.type).toBe("ENTITY_UPDATE");
        expect(firstUpdate?.payload.connections).toEqual([]);

        // Unhiding Tobin updates the reusable index so Odile's inverse link is projected again.
        vault.entities.tobin = {
          ...tobin,
          connections: [{ ...tobin.connections[0], hidden: false }],
        } as any;
        await vault.onBatchUpdate?.({
          tobin: { connections: vault.entities.tobin.connections },
          odile: { connections: vault.entities.odile.connections },
        } as any);
        const batchCalls = mockConn.send.mock.calls
          .slice(-2)
          .map(([m]: any[]) => m);
        expect(batchCalls[1]?.payload.connections).toHaveLength(1);
      } finally {
        vault.entities = originalEntities;
        (vault as any).ensureDiskReconciled = originalEnsure;
      }
    });

    it("re-projects affected inverse family owners on single-entity hide and unhide without leaking GM-only owners", async () => {
      const originalEntities = vault.entities;
      const originalVisibility = vault.defaultVisibility;
      try {
        (vault as any).defaultVisibility = "visible";
        const tobin = {
          id: "tobin",
          type: "character",
          title: "Tobin",
          connections: [
            {
              target: "odile",
              type: "parent_of",
              label: "Mother",
              strength: 1,
              hidden: false,
            },
            {
              target: "secret-sibling",
              type: "sibling_of",
              label: "Brother",
              strength: 1,
              hidden: false,
            },
          ],
        };
        const odile = {
          id: "odile",
          type: "character",
          title: "Odile",
          connections: [
            {
              target: "tobin",
              type: "child_of",
              label: "Daughter",
              strength: 1,
              hidden: false,
            },
          ],
        };
        const secretSibling = {
          id: "secret-sibling",
          type: "character",
          title: "Secret Sibling",
          labels: ["hidden"],
          connections: [
            {
              target: "tobin",
              type: "sibling_of",
              label: "Brother",
              strength: 1,
              hidden: false,
            },
          ],
        };
        vault.entities = {
          tobin,
          odile,
          "secret-sibling": secretSibling,
        } as any;

        await startHostingHelper(hostService);
        const transport = (hostService as any).transport;
        const mockConn = new MockConnection("guest-1");
        (transport as any)._connections.push(mockConn as any);

        // Single-entity update hiding Tobin's links must also re-broadcast Odile with her inverse link stripped,
        // while never broadcasting or leaking the GM-only sibling.
        vault.entities.tobin = {
          ...tobin,
          connections: tobin.connections.map((c) => ({ ...c, hidden: true })),
        } as any;
        await vault.onEntityUpdate?.(vault.entities.tobin as any);

        const hideMessages = mockConn.send.mock.calls.map(([m]: any[]) => m);
        expect(hideMessages).toEqual([
          expect.objectContaining({
            type: "ENTITY_UPDATE",
            payload: expect.objectContaining({ id: "tobin", connections: [] }),
          }),
          expect.objectContaining({
            type: "ENTITY_UPDATE",
            payload: expect.objectContaining({ id: "odile", connections: [] }),
          }),
        ]);
        expect(JSON.stringify(hideMessages)).not.toContain("secret-sibling");

        // Single-entity update unhiding Tobin's links must also re-broadcast Odile with her inverse link restored.
        mockConn.send.mockClear();
        vault.entities.tobin = {
          ...tobin,
          connections: tobin.connections.map((c) => ({ ...c, hidden: false })),
        } as any;
        await vault.onEntityUpdate?.(vault.entities.tobin as any);

        const unhideMessages = mockConn.send.mock.calls.map(([m]: any[]) => m);
        expect(unhideMessages).toEqual([
          expect.objectContaining({
            type: "ENTITY_UPDATE",
            payload: expect.objectContaining({
              id: "tobin",
              connections: [expect.objectContaining({ target: "odile" })],
            }),
          }),
          expect.objectContaining({
            type: "ENTITY_UPDATE",
            payload: expect.objectContaining({
              id: "odile",
              connections: [
                expect.objectContaining({ target: "tobin", type: "child_of" }),
              ],
            }),
          }),
        ]);
        expect(JSON.stringify(unhideMessages)).not.toContain("secret-sibling");
      } finally {
        vault.entities = originalEntities;
        (vault as any).defaultVisibility = originalVisibility;
      }
    });
  });
});
