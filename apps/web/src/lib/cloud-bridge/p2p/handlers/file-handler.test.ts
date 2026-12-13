import { describe, it, expect, vi, beforeEach } from "vitest";
import { isEntityVisible, type Entity } from "schema";
import { FileHandler } from "./file-handler";
import { VTTMediaManager } from "../../../stores/vtt/vtt-media-manager.svelte";

function makeMockContext(overrides: Record<string, any> = {}) {
  return {
    vault: {
      defaultVisibility: "visible" as const,
      entities: {
        visibleHero: {
          id: "visibleHero",
          title: "Hero",
          labels: [],
          image: "test.png",
          thumbnail: "images/hero_thumb.webp",
          soundBite: { audioFile: "audio/test.wav" },
        },
        largeAssetHolder: {
          id: "largeAssetHolder",
          title: "Large",
          labels: [],
          image: "large.png",
        },
        hiddenVillain: {
          id: "hiddenVillain",
          title: "Villain",
          labels: ["hidden"],
          image: "images/secret.webp",
          thumbnail: "images/secret_thumb.webp",
        },
      },
      maps: {
        "map-1": { id: "map-1", assetPath: "maps/arena.webp" },
      },
      getActiveVaultHandle: vi.fn(),
      ...(overrides.vault ?? {}),
    },
    sessionModeStore: {
      sharedMode: false,
      ...(overrides.sessionModeStore ?? {}),
    },
    mapStore: {
      activeMap: { id: "map-1", assetPath: "maps/arena.webp" },
      ...(overrides.mapStore ?? {}),
    },
    mapSession: {
      mapId: "map-1",
      tokens: {
        tVisible: {
          id: "tVisible",
          visibleTo: "all",
          imageUrl: "images/goblin.webp",
        },
        tGmOnly: {
          id: "tGmOnly",
          visibleTo: "gm-only",
          imageUrl: "images/trap.webp",
        },
      },
      sharedTokenImage: null,
      activeSharedImagePath: null,
      ...(overrides.mapSession ?? {}),
    },
  };
}

describe("FileHandler", () => {
  let handler: FileHandler;
  let mockContext: any;
  let mockConn: any;

  beforeEach(() => {
    handler = new FileHandler();
    mockContext = makeMockContext();
    mockConn = { peer: "g1", send: vi.fn() };
  });

  it("should handle GET_FILE for a visible entity asset", async () => {
    const mockFileHandle = {
      getFile: vi.fn().mockResolvedValue({
        size: 1024,
        type: "image/png",
        arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(1024)),
      }),
    };
    const mockVaultHandle = {
      getFileHandle: vi.fn().mockResolvedValue(mockFileHandle),
    };
    mockContext.vault.getActiveVaultHandle.mockResolvedValue(mockVaultHandle);

    const msg = {
      type: "GET_FILE",
      path: "test.png",
      requestId: "req1",
    } as any;
    await handler.handle(msg, mockConn, mockContext);

    expect(mockConn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "FILE_RESPONSE",
        requestId: "req1",
        found: true,
        mime: "image/png",
      }),
    );
  });

  it("should handle allowlisted file not found on disk", async () => {
    mockContext.vault.entities.missingHolder = {
      id: "missingHolder",
      labels: [],
      image: "missing.png",
    };
    mockContext.vault.getActiveVaultHandle.mockResolvedValue({
      getFileHandle: vi.fn().mockRejectedValue(new Error("Not found")),
    });

    const msg = {
      type: "GET_FILE",
      path: "missing.png",
      requestId: "req2",
    } as any;
    await handler.handle(msg, mockConn, mockContext);

    expect(mockConn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "FILE_RESPONSE",
        requestId: "req2",
        found: false,
      }),
    );
  });

  it("should chunk large allowlisted files into 16KB pieces", async () => {
    const largeSize = 40 * 1024; // 40KB -> 3 chunks (16, 16, 8)
    const mockFileHandle = {
      getFile: vi.fn().mockResolvedValue({
        size: largeSize,
        type: "image/png",
        arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(largeSize)),
      }),
    };
    const mockVaultHandle = {
      getFileHandle: vi.fn().mockResolvedValue(mockFileHandle),
    };
    mockContext.vault.getActiveVaultHandle.mockResolvedValue(mockVaultHandle);

    const msg = {
      type: "GET_FILE",
      path: "large.png",
      requestId: "req3",
    } as any;
    await handler.handle(msg, mockConn, mockContext);

    expect(mockConn.send).toHaveBeenCalledTimes(3);
    expect(mockConn.send).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        chunkIndex: 0,
        totalChunks: 3,
      }),
    );
    expect(mockConn.send).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        chunkIndex: 1,
        totalChunks: 3,
      }),
    );
    expect(mockConn.send).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        chunkIndex: 2,
        totalChunks: 3,
      }),
    );
  });

  it("should handle GET_FILE for visible entity subdirectories (e.g. audio/test.wav)", async () => {
    const mockFileHandle = {
      getFile: vi.fn().mockResolvedValue({
        size: 2048,
        type: "audio/wav",
        arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(2048)),
      }),
    };
    const mockAudioDirHandle = {
      getFileHandle: vi.fn().mockResolvedValue(mockFileHandle),
    };
    const mockVaultHandle = {
      getDirectoryHandle: vi.fn().mockResolvedValue(mockAudioDirHandle),
    };
    mockContext.vault.getActiveVaultHandle.mockResolvedValue(mockVaultHandle);

    const msg = {
      type: "GET_FILE",
      path: "audio/test.wav",
      requestId: "reqSub",
    } as any;
    await handler.handle(msg, mockConn, mockContext);

    expect(mockVaultHandle.getDirectoryHandle).toHaveBeenCalledWith("audio");
    expect(mockAudioDirHandle.getFileHandle).toHaveBeenCalledWith("test.wav");
    expect(mockConn.send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "FILE_RESPONSE",
        requestId: "reqSub",
        found: true,
        mime: "audio/wav",
      }),
    );
  });

  it("refuses hidden entity images, .md, .json, .codex/*, and path tricks without touching OPFS", async () => {
    const refusedPaths = [
      "images/secret.webp",
      "images/secret_thumb.webp",
      "entities/secret.md",
      ".codex/maps.json",
      "vault.json",
      "../images/secret.webp",
      "/images/secret.webp",
      "images/../.codex/maps.json",
      "images\\secret.webp",
      "images/secret.webp\0.png",
      "images/trap.webp", // gm-only token
    ];

    for (const path of refusedPaths) {
      mockConn.send.mockClear();
      await handler.handle(
        { type: "GET_FILE", path, requestId: `refuse-${path}` } as any,
        mockConn,
        mockContext,
      );
      expect(mockConn.send).toHaveBeenCalledWith({
        type: "FILE_RESPONSE",
        requestId: `refuse-${path}`,
        found: false,
      });
    }

    expect(mockContext.vault.getActiveVaultHandle).not.toHaveBeenCalled();
  });

  it("fails closed when vaultHandle or session stores are missing", async () => {
    mockContext.vault.getActiveVaultHandle.mockResolvedValue(undefined);
    await handler.handle(
      { type: "GET_FILE", path: "test.png", requestId: "no-handle" } as any,
      mockConn,
      mockContext,
    );
    expect(mockConn.send).toHaveBeenCalledWith({
      type: "FILE_RESPONSE",
      requestId: "no-handle",
      found: false,
    });

    mockConn.send.mockClear();
    await handler.handle(
      { type: "GET_FILE", path: "test.png", requestId: "empty-ctx" } as any,
      mockConn,
      {} as any,
    );
    expect(mockConn.send).toHaveBeenCalledWith({
      type: "FILE_RESPONSE",
      requestId: "empty-ctx",
      found: false,
    });
  });

  it("serves active map, visible tokens, and allowlisted .jpg -> .webp fallback without prefix-scanning", async () => {
    mockContext.vault.entities.portrait = {
      id: "portrait",
      labels: [],
      image: "images/a.png",
    };
    mockContext.vault.entities.heroWebp = {
      id: "heroWebp",
      labels: [],
      image: "images/hero.webp",
    };
    mockContext.vault.entities.hiddenAssassin = {
      id: "hiddenAssassin",
      labels: ["hidden"],
      image: "images/assassin.webp",
    };

    const filesByDir: Record<string, Record<string, Uint8Array>> = {
      maps: { "arena.webp": new Uint8Array([1, 2, 3]) },
      images: {
        "goblin.webp": new Uint8Array([4, 5, 6]),
        "hero.webp": new Uint8Array([7, 8, 9]),
        "assassin.webp": new Uint8Array([10, 11, 12]),
      },
    };

    const mockVaultHandle = {
      getDirectoryHandle: vi.fn(async (dir: string) => ({
        getFileHandle: vi.fn(async (name: string) => {
          const bytes = filesByDir[dir]?.[name];
          if (!bytes) throw new Error("NotFoundError");
          return {
            getFile: async () => ({
              name,
              type: "",
              size: bytes.byteLength,
              arrayBuffer: async () => bytes.buffer.slice(0),
            }),
          };
        }),
        // Verify FileHandler never scans directory entries
        entries: vi.fn(() => {
          throw new Error("Directory entries scan should not be called");
        }),
      })),
    };
    mockContext.vault.getActiveVaultHandle.mockResolvedValue(mockVaultHandle);

    // 1. Active map
    await handler.handle(
      {
        type: "GET_FILE",
        path: "maps/arena.webp",
        requestId: "map-req",
      } as any,
      mockConn,
      mockContext,
    );
    expect(mockConn.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        requestId: "map-req",
        found: true,
        mime: "image/webp",
      }),
    );

    // 2. Visible token
    await handler.handle(
      {
        type: "GET_FILE",
        path: "images/goblin.webp",
        requestId: "tok-req",
      } as any,
      mockConn,
      mockContext,
    );
    expect(mockConn.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        requestId: "tok-req",
        found: true,
        mime: "image/webp",
      }),
    );

    // 3. Exact-stem .jpg -> .webp fallback for allowlisted images/hero.webp
    await handler.handle(
      {
        type: "GET_FILE",
        path: "images/hero.jpg",
        requestId: "webp-fallback",
      } as any,
      mockConn,
      mockContext,
    );
    expect(mockConn.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        requestId: "webp-fallback",
        found: true,
        mime: "image/webp",
      }),
    );

    // 4. Visible images/a.png (missing on disk) must NOT prefix-match hidden images/assassin.webp
    await handler.handle(
      {
        type: "GET_FILE",
        path: "images/a.png",
        requestId: "prefix-collision",
      } as any,
      mockConn,
      mockContext,
    );
    expect(mockConn.send).toHaveBeenLastCalledWith({
      type: "FILE_RESPONSE",
      requestId: "prefix-collision",
      found: false,
    });
  });

  describe("cross-layer contract with real schema.isEntityVisible and VTTMediaManager", () => {
    it("enforces real isEntityVisible precedence and mid-session visibility toggles", async () => {
      const entity = (
        id: string,
        image: string,
        overrides: Partial<Entity> = {},
      ): Entity =>
        ({
          id,
          type: "character",
          title: id,
          labels: [],
          aliases: [],
          connections: [],
          content: "",
          status: "active",
          image,
          ...overrides,
        }) as Entity;

      const hiddenByLabel = entity("e-hidden", "images/hidden.webp", {
        labels: ["hidden"],
      });
      const hiddenPrecedence = entity(
        "e-precedence",
        "images/precedence.webp",
        {
          labels: ["revealed", "hidden"],
        },
      );
      const revealedInHiddenWorld = entity(
        "e-revealed",
        "images/revealed.webp",
        {
          labels: ["revealed"],
        },
      );
      const toggleable = entity("e-toggle", "images/toggle.webp", {
        labels: ["revealed"],
      });

      const entities: Record<string, Entity> = {
        [hiddenByLabel.id]: hiddenByLabel,
        [hiddenPrecedence.id]: hiddenPrecedence,
        [revealedInHiddenWorld.id]: revealedInHiddenWorld,
        [toggleable.id]: toggleable,
      };

      const settings = {
        sharedMode: true,
        defaultVisibility: "hidden" as const,
      };
      // Sanity check against real schema.isEntityVisible
      expect(isEntityVisible(hiddenByLabel, settings)).toBe(false);
      expect(isEntityVisible(hiddenPrecedence, settings)).toBe(false);
      expect(isEntityVisible(revealedInHiddenWorld, settings)).toBe(true);
      expect(isEntityVisible(toggleable, settings)).toBe(true);

      const fileBytes = new Uint8Array([1, 2, 3, 4]).buffer;
      const mockVaultHandle = {
        getDirectoryHandle: vi.fn(async () => ({
          getFileHandle: vi.fn(async (name: string) => ({
            getFile: async () => ({
              name,
              type: "image/webp",
              size: 4,
              arrayBuffer: async () => fileBytes,
            }),
          })),
        })),
      };

      const contractContext = {
        vault: {
          defaultVisibility: "hidden" as const,
          entities,
          getActiveVaultHandle: vi.fn().mockResolvedValue(mockVaultHandle),
        },
        // Host is in GM view locally; guest requests must still respect Fog of War
        sessionModeStore: { sharedMode: false },
        mapStore: { activeMap: null },
        mapSession: {
          mapId: null,
          tokens: {},
          sharedTokenImage: null,
          activeSharedImagePath: null,
        },
      } as any;

      await handler.handle(
        {
          type: "GET_FILE",
          path: "images/hidden.webp",
          requestId: "c-hidden",
        } as any,
        mockConn,
        contractContext,
      );
      expect(mockConn.send).toHaveBeenLastCalledWith({
        type: "FILE_RESPONSE",
        requestId: "c-hidden",
        found: false,
      });

      await handler.handle(
        {
          type: "GET_FILE",
          path: "images/precedence.webp",
          requestId: "c-prec",
        } as any,
        mockConn,
        contractContext,
      );
      expect(mockConn.send).toHaveBeenLastCalledWith({
        type: "FILE_RESPONSE",
        requestId: "c-prec",
        found: false,
      });

      await handler.handle(
        {
          type: "GET_FILE",
          path: "images/revealed.webp",
          requestId: "c-rev",
        } as any,
        mockConn,
        contractContext,
      );
      expect(mockConn.send).toHaveBeenLastCalledWith(
        expect.objectContaining({ requestId: "c-rev", found: true }),
      );

      // Toggle entity from visible -> hidden mid-session
      await handler.handle(
        {
          type: "GET_FILE",
          path: "images/toggle.webp",
          requestId: "c-tog-1",
        } as any,
        mockConn,
        contractContext,
      );
      expect(mockConn.send).toHaveBeenLastCalledWith(
        expect.objectContaining({ requestId: "c-tog-1", found: true }),
      );

      toggleable.labels = ["hidden"];
      expect(isEntityVisible(toggleable, settings)).toBe(false);

      await handler.handle(
        {
          type: "GET_FILE",
          path: "images/toggle.webp",
          requestId: "c-tog-2",
        } as any,
        mockConn,
        contractContext,
      );
      expect(mockConn.send).toHaveBeenLastCalledWith({
        type: "FILE_RESPONSE",
        requestId: "c-tog-2",
        found: false,
      });
    });

    it("permits an image just shared via VTTMediaManager.showImageToPlayers", async () => {
      const fileBytes = new Uint8Array([9, 8, 7]).buffer;
      const mockVaultHandle = {
        getDirectoryHandle: vi.fn(async () => ({
          getFileHandle: vi.fn(async (name: string) => ({
            getFile: async () => ({
              name,
              type: "image/webp",
              size: 3,
              arrayBuffer: async () => fileBytes,
            }),
          })),
        })),
      };

      const vault = {
        defaultVisibility: "hidden" as const,
        entities: {
          secretMap: {
            id: "secretMap",
            title: "Secret Handout",
            labels: ["hidden"],
            image: "images/handout.webp",
          },
        },
        updateEntity: vi.fn(async () => true),
        getActiveVaultHandle: vi.fn().mockResolvedValue(mockVaultHandle),
      };

      const mediaManager = new VTTMediaManager({
        emit: vi.fn(),
        getTokens: () => ({}),
        getVault: () => vault as any,
      });

      const ctx = {
        vault,
        sessionModeStore: { sharedMode: false },
        mapStore: { activeMap: null },
        mapSession: mediaManager,
      } as any;

      // Before sharing: refused
      await handler.handle(
        {
          type: "GET_FILE",
          path: "images/handout.webp",
          requestId: "share-before",
        } as any,
        mockConn,
        ctx,
      );
      expect(mockConn.send).toHaveBeenLastCalledWith({
        type: "FILE_RESPONSE",
        requestId: "share-before",
        found: false,
      });

      // GM shares the image
      mediaManager.showImageToPlayers(
        "Secret Handout",
        "images/handout.webp",
        "secretMap",
      );

      await handler.handle(
        {
          type: "GET_FILE",
          path: "images/handout.webp",
          requestId: "share-after",
        } as any,
        mockConn,
        ctx,
      );
      expect(mockConn.send).toHaveBeenLastCalledWith(
        expect.objectContaining({
          requestId: "share-after",
          found: true,
          mime: "image/webp",
        }),
      );
    });
  });
});
