import { describe, it, expect, beforeEach, vi } from "vitest";
import { GuestVaultStore } from "#lib/stores/guest-vault.svelte.js";
import {
  PublishingService,
  type PublishingServiceDeps,
} from "./PublishingService.svelte";

describe("PublishingService", () => {
  let deps: PublishingServiceDeps;
  let mockFetch: any;
  let registryStore: Record<string, any> = {};

  beforeEach(() => {
    registryStore = {};
    mockFetch = vi.fn().mockImplementation(async (url, _init) => {
      if (url.includes("/api/publish-vault")) {
        return {
          ok: true,
          json: async () => ({
            publishId: "snapshot-456",
            writeToken: "token-456",
            publishedAt: "2026-06-22T22:00:00Z",
          }),
        };
      }
      if (url.includes("/assets/")) {
        return { ok: true, json: async () => ({ success: true }) };
      }
      return { ok: true, json: async () => ({}) };
    });

    deps = {
      fetch: mockFetch,
      baseUrl: "https://mock-proxy.local",
      getPublishTurnstileToken: vi.fn().mockResolvedValue("turnstile-token"),
      getPublishRegistry: async (id) => registryStore[id],
      savePublishRegistry: async (reg) => {
        registryStore[reg.vaultId] = reg;
      },
      deletePublishRegistry: async (id) => {
        delete registryStore[id];
      },
      listPublishRegistries: async () => Object.values(registryStore),
      vault: {
        activeVaultId: "vault-1",
        activeVaultRecord: { name: "Test Vault" },
        defaultVisibility: "visible",
        allEntities: [
          {
            id: "e1",
            title: "Public Note",
            status: "active",
            content: "Public",
          },
          {
            id: "e2",
            title: "Secret Note",
            status: "active",
            labels: ["hidden"],
            content: "Secret",
          },
        ],
        resolveImageUrl: vi.fn().mockResolvedValue("blob:uuid-1"),
      },
      mapRegistry: {
        allMaps: [
          {
            id: "map-1",
            name: "Public Map",
            playerVisible: true,
            assetPath: "maps/public.webp",
            pins: [],
          },
          { id: "map-2", name: "Private Map", playerVisible: false, pins: [] },
        ],
      },
      canvasRegistry: {
        allCanvases: [],
      },
      themeStore: {
        activeTheme: { id: "fantasy", primaryColor: "#ff0000" },
      },
      notificationStore: {
        notify: vi.fn(),
      },
    };
  });

  it("should load registries on init", async () => {
    registryStore["vault-1"] = {
      vaultId: "vault-1",
      publishId: "snapshot-123",
      writeToken: "token-123",
      publishedAt: "2026-06-22T21:00:00Z",
      stats: { entityCount: 1, relationshipCount: 0, assetCount: 0 },
    };

    const service = new PublishingService(deps);
    await service.loadRegistries();

    expect(service.publishedVaults["vault-1"]).toBeDefined();
    expect(service.publishedVaults["vault-1"].publishId).toBe("snapshot-123");
  });

  it("should get publish preview statistics correctly", async () => {
    const service = new PublishingService(deps);
    const preview = await service.getPublishPreview("vault-1");

    expect(preview.included.entityCount).toBe(1); // e1 is public, e2 is hidden
    expect(preview.excluded.entityCount).toBe(1); // e2
    expect(preview.included.mapCount).toBe(1); // map-1 is playerVisible, map-2 is not
    expect(preview.excluded.mapCount).toBe(1); // map-2
  });
  it("never resolves or uploads private artwork snapshots during guest publishing", async () => {
    deps.vault.allEntities = [
      {
        id: "e1",
        type: "note",
        title: "Location",
        status: "active",
        image: "images/artwork_secret.png",
        adventureArtwork: {
          version: 1,
          override: { kind: "snapshot", path: "images/artwork_secret.png" },
        },
      },
    ] as never;
    deps.mapRegistry.allMaps = [];
    const service = new PublishingService(deps);
    const preview = await service.getPublishPreview("vault-1");
    expect(preview.included.assetCount).toBe(0);
    await service.publish("vault-1");
    expect(deps.vault.resolveImageUrl).not.toHaveBeenCalled();
    const publication = mockFetch.mock.calls.find(([url]: [string]) =>
      url.includes("/api/publish-vault"),
    );
    expect(JSON.stringify(publication)).not.toContain("artwork_secret");
  });

  it("includes visible entity.images assets and excludes hidden ones during guest publishing (#6598)", async () => {
    deps.vault.allEntities = [
      {
        id: "tavern",
        type: "place",
        title: "Crooked Copper",
        status: "active",
        images: [
          {
            id: "img_vis",
            image: "images/exterior.webp",
            thumbnail: "images/exterior_thumb.webp",
            role: "exterior",
            visibility: "visible",
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: "img_hid",
            image: "images/cellar.webp",
            role: "floorplan",
            visibility: "hidden",
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      },
    ] as never;
    deps.mapRegistry.allMaps = [];
    const service = new PublishingService(deps);
    const preview = await service.getPublishPreview("vault-1");
    expect(preview.included.assetCount).toBe(2);
  });

  it("excludes leading-slash legacy aliases of hidden attachments and private snapshots during guest publishing (#6598)", async () => {
    deps.vault.allEntities = [
      {
        id: "tavern",
        type: "place",
        title: "Crooked Copper",
        status: "active",
        image: "/images/cellar.webp",
        thumbnail: "/images/cellar_thumb.webp",
        images: [
          {
            id: "img_hid",
            image: "images/cellar.webp",
            role: "floorplan",
            visibility: "hidden",
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: "img_priv",
            image: " /images//artwork_snap.webp ",
            role: "handout",
            visibility: "visible",
            createdAt: 1,
            updatedAt: 1,
          },
          {
            id: "img_vis",
            image: "/images/exterior.webp",
            role: "exterior",
            visibility: "visible",
            createdAt: 1,
            updatedAt: 1,
          },
        ],
      },
    ] as never;
    deps.mapRegistry.allMaps = [];
    const mockBlob = new Blob(["image data"], { type: "image/webp" });
    mockFetch.mockImplementation(async (url: string) => {
      if (url.startsWith("blob:")) {
        return { ok: true, blob: async () => mockBlob };
      }
      if (url.includes("/api/publish-vault")) {
        return {
          ok: true,
          json: async () => ({
            publishId: "snapshot-alias",
            writeToken: "token-alias",
            publishedAt: "2026-06-22T22:00:00Z",
          }),
        };
      }
      return { ok: true, json: async () => ({ success: true }) };
    });

    const service = new PublishingService(deps);
    const preview = await service.getPublishPreview("vault-1");
    expect(preview.included.assetCount).toBe(1);
    await service.publish("vault-1");
    expect(deps.vault.resolveImageUrl).toHaveBeenCalledTimes(1);
    expect(deps.vault.resolveImageUrl).toHaveBeenCalledWith(
      "images/exterior.webp",
    );
    const publication = mockFetch.mock.calls.find(([url]: [string]) =>
      url.includes("/api/publish-vault"),
    );
    expect(JSON.stringify(publication)).not.toContain("cellar");
    expect(JSON.stringify(publication)).not.toContain("artwork_snap");
  });

  it("should publish a new campaign snapshot successfully", async () => {
    const mockBlob = new Blob(["image data"], { type: "image/webp" });
    mockFetch.mockImplementation(async (url: string) => {
      if (url.startsWith("blob:")) {
        return { ok: true, blob: async () => mockBlob };
      }
      return {
        ok: true,
        json: async () => ({
          publishId: "new-publish-123",
          writeToken: "write-token-123",
          publishedAt: "2026-06-22T22:30:00Z",
        }),
      };
    });

    const service = new PublishingService(deps);
    const registry = await service.publish("vault-1");

    expect(registry.publishId).toBe("new-publish-123");
    expect(registry.stats.entityCount).toBe(1);
    expect(service.publishedVaults["vault-1"]).toBeDefined();
    expect(deps.notificationStore.notify).toHaveBeenCalledWith(
      "World snapshot published successfully!",
      "success",
    );
    expect(mockFetch).toHaveBeenCalledWith(
      "https://mock-proxy.local/api/publish-vault",
      expect.objectContaining({
        headers: expect.objectContaining({
          "X-Turnstile-Token": "turnstile-token",
        }),
      }),
    );
  });

  it("should not create a snapshot when verification fails", async () => {
    deps.mapRegistry.allMaps = [];
    deps.getPublishTurnstileToken = vi
      .fn()
      .mockRejectedValue(new Error("Verification failed."));
    const service = new PublishingService(deps);

    await expect(service.publish("vault-1")).rejects.toThrow(
      "Verification failed.",
    );
    expect(
      mockFetch.mock.calls.some(([url]: [string]) =>
        url.includes("/api/publish-vault"),
      ),
    ).toBe(false);
  });

  it("should unpublish a campaign successfully", async () => {
    registryStore["vault-1"] = {
      vaultId: "vault-1",
      publishId: "snapshot-123",
      writeToken: "token-123",
      publishedAt: "2026-06-22T21:00:00Z",
      stats: { entityCount: 1, relationshipCount: 0, assetCount: 0 },
    };

    const service = new PublishingService(deps);
    await service.loadRegistries();

    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });

    await service.unpublish("vault-1");

    expect(mockFetch).toHaveBeenCalledWith(
      "https://mock-proxy.local/api/published/snapshot-123",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(registryStore["vault-1"]).toBeUndefined();
    expect(service.publishedVaults["vault-1"]).toBeUndefined();
  });

  it("uploads changed assets during a publish update", async () => {
    registryStore["vault-1"] = {
      vaultId: "vault-1",
      publishId: "snapshot-123",
      writeToken: "token-123",
      publishedAt: "2026-06-22T21:00:00Z",
      stats: { entityCount: 1, relationshipCount: 0, assetCount: 1 },
    };

    deps.vault.allEntities = [
      {
        id: "e1",
        title: "Public Note",
        status: "active",
        content: "Public",
        image: "images/public.webp",
      },
    ];

    const mockBlob = new Blob(["new image data"], { type: "image/webp" });
    mockFetch.mockImplementation(async (url: string) => {
      if (url.startsWith("blob:")) {
        return { ok: true, blob: async () => mockBlob };
      }
      if (
        url === "https://mock-proxy.local/api/published/snapshot-123/bundle"
      ) {
        return {
          ok: true,
          json: async () => ({
            assetManifest: [
              {
                assetId: "images_public.webp",
                filename: "images/public.webp",
                mimeType: "image/webp",
                hash: "outdated-hash",
              },
            ],
          }),
        };
      }
      if (
        url ===
        "https://mock-proxy.local/api/publish-vault?publishId=snapshot-123"
      ) {
        return {
          ok: true,
          json: async () => ({
            publishId: "snapshot-123",
            writeToken: "token-123",
            publishedAt: "2026-06-22T22:30:00Z",
          }),
        };
      }
      if (
        url ===
        "https://mock-proxy.local/api/published/snapshot-123/assets/images_public.webp"
      ) {
        return { ok: true, json: async () => ({ success: true }) };
      }
      return { ok: true, json: async () => ({}) };
    });

    const service = new PublishingService(deps);
    await service.publish("vault-1");

    expect(
      mockFetch.mock.calls.some(
        ([url]: [string]) =>
          url === "https://mock-proxy.local/api/published/snapshot-123/bundle",
      ),
    ).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      "https://mock-proxy.local/api/published/snapshot-123/assets/images_public.webp",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer token-123",
          "Content-Type": "image/webp",
        }),
      }),
    );
  });

  it("publishes two images with clashing names as two files (#6602)", async () => {
    const paths = ["images/my_map.webp", "images/my map.webp"];
    deps.vault.allEntities = paths.map((image, i) => ({
      id: `e${i}`,
      title: `Place ${i}`,
      status: "active",
      content: "Public",
      image,
    }));
    deps.vault.resolveImageUrl = async (path: string) => `blob:${path}`;
    const uploads = new Map<string, string>();
    let bundle: any;
    mockFetch.mockImplementation(async (url: string, init?: any) => {
      if (url.startsWith("blob:")) {
        return { ok: true, blob: async () => new Blob([url.slice(5)]) };
      }
      if (url.includes("/assets/")) {
        uploads.set(url.split("/assets/")[1]!, await init.body.text());
      } else {
        bundle = JSON.parse(init.body);
      }
      return {
        ok: true,
        json: async () => ({
          publishId: "snapshot-1",
          writeToken: "token-1",
          publishedAt: "2026-06-22T22:30:00Z",
        }),
      };
    });

    await new PublishingService(deps).publish("vault-1");

    const guest = new GuestVaultStore({ baseUrl: "https://guest.test" });
    await guest.loadBundle({ ...bundle, publishId: "snapshot-1" });
    for (const path of paths) {
      const id = guest.resolveImageUrl(path).split("/assets/")[1]!;
      expect(uploads.get(id)).toBe(path);
    }
  });

  describe("merchant catalogues (#3964)", () => {
    const CANARY = "CANARY-GM-ONLY";
    const gp = (units: number) => ({ units, currency: "gp", precision: 0 });

    const shop = (published: boolean) => ({
      id: "shop-1",
      type: "location",
      title: "Tallow's Goods",
      status: "active",
      content: "A shop.",
      connections: [],
      statSheet: {
        templateId: "builtin-shop-merchant",
        fields: [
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
            playerCatalogue: { published, fields: [] },
            tradeLog: [{ tradeId: CANARY }],
            rows: [
              {
                rowId: "r1",
                name: "Rope",
                stock: { quantity: 2, price: gp(1), note: CANARY },
              },
              {
                rowId: "r2",
                name: CANARY,
                stock: { quantity: 1, availability: "hidden" },
              },
            ],
          },
        ],
      },
    });

    async function publishedBundle(published: boolean) {
      deps.vault.allEntities = [shop(published)];
      const service = new PublishingService(deps);
      await service.publish("vault-1");
      const upload = mockFetch.mock.calls.find(([url]: [string]) =>
        url.includes("/api/publish-vault"),
      );
      expect(upload).toBeDefined();
      return JSON.parse(upload[1].body);
    }

    it("uploads a shared shop as its catalogue, never the GM's sheet", async () => {
      const bundle = await publishedBundle(true);
      expect(JSON.stringify(bundle)).not.toContain(CANARY);
      const sheet = bundle.entities[0].statSheet;
      expect(sheet.fields.map((f: any) => f.id)).toEqual(["stock"]);
      expect(sheet.fields[0].rows).toEqual([
        { name: "Rope", stock: { quantity: 2, price: gp(1) } },
      ]);
    });

    it("uploads nothing of a shop that is not shared", async () => {
      const bundle = await publishedBundle(false);
      expect(JSON.stringify(bundle)).not.toContain(CANARY);
      expect(bundle.entities[0].statSheet).toEqual({
        templateId: null,
        fields: [],
      });
    });
  });

  describe("loadFromVault", () => {
    const diskRegistry = {
      vaultId: "vault-1",
      publishId: "disk-pub-999",
      writeToken: "disk-tok-999",
      publishedAt: "2026-06-23T12:00:00Z",
      stats: { entityCount: 3, relationshipCount: 1, assetCount: 0 },
    };

    function makeMockHandle(registry: any) {
      return {
        getDirectoryHandle: vi.fn().mockResolvedValue({
          getFileHandle: vi.fn().mockResolvedValue({
            getFile: vi.fn().mockResolvedValue({
              text: vi.fn().mockResolvedValue(JSON.stringify(registry)),
            }),
          }),
        }),
      } as unknown as FileSystemDirectoryHandle;
    }

    it("restores registry from disk when IDB has nothing", async () => {
      const service = new PublishingService(deps);
      const handle = makeMockHandle(diskRegistry);

      await service.loadFromVault("vault-1", handle);

      expect(registryStore["vault-1"]).toMatchObject({
        publishId: "disk-pub-999",
      });
      expect(service.publishedVaults["vault-1"]).toMatchObject({
        publishId: "disk-pub-999",
      });
    });

    it("prefers disk registry when it is newer than IDB", async () => {
      registryStore["vault-1"] = {
        ...diskRegistry,
        publishId: "old-pub",
        publishedAt: "2026-06-22T00:00:00Z",
      };
      const service = new PublishingService(deps);
      const handle = makeMockHandle(diskRegistry);

      await service.loadFromVault("vault-1", handle);

      expect(service.publishedVaults["vault-1"].publishId).toBe("disk-pub-999");
    });

    it("hydrates in-memory state when disk reconciliation already updated IDB", async () => {
      registryStore["vault-1"] = diskRegistry;
      const service = new PublishingService(deps);
      const handle = makeMockHandle(diskRegistry);

      await service.loadFromVault("vault-1", handle);

      expect(service.publishedVaults["vault-1"]).toMatchObject({
        publishId: "disk-pub-999",
      });
    });

    it("keeps IDB registry when it is newer than disk", async () => {
      const newerIdb = {
        ...diskRegistry,
        publishId: "newer-pub",
        publishedAt: "2026-06-24T00:00:00Z",
      };
      registryStore["vault-1"] = newerIdb;
      const service = new PublishingService(deps);
      const handle = makeMockHandle(diskRegistry);

      await service.loadFromVault("vault-1", handle);

      expect(
        service.publishedVaults["vault-1"]?.publishId ?? newerIdb.publishId,
      ).toBe("newer-pub");
    });

    it("does nothing when disk file is absent", async () => {
      const service = new PublishingService(deps);
      const handle = {
        getDirectoryHandle: vi
          .fn()
          .mockRejectedValue(
            Object.assign(new Error("Not found"), { name: "NotFoundError" }),
          ),
      } as unknown as FileSystemDirectoryHandle;

      await service.loadFromVault("vault-1", handle);

      expect(registryStore["vault-1"]).toBeUndefined();
    });

    it("awaits vault disk reconciliation before compiling preview or publish bundles", async () => {
      deps.vault.allEntities = [
        {
          id: "tobin",
          title: "Tobin",
          type: "character",
          status: "active",
          connections: [
            {
              target: "odile",
              type: "parent_of",
              label: "Mother",
              strength: 1,
            },
          ],
        },
        {
          id: "odile",
          title: "Odile",
          type: "character",
          status: "active",
          connections: [
            {
              target: "tobin",
              type: "child_of",
              label: "Daughter",
              strength: 1,
            },
          ],
        },
      ];
      deps.vault.ensureDiskReconciled = vi.fn(async () => {
        deps.vault.allEntities[0].connections[0].hidden = true;
      });

      const service = new PublishingService(deps);
      const preview = await service.getPublishPreview("vault-1");
      expect(deps.vault.ensureDiskReconciled).toHaveBeenCalledOnce();
      expect(preview.included.relationshipCount).toBe(0);

      await service.publish("vault-1");
      expect(deps.vault.ensureDiskReconciled).toHaveBeenCalledTimes(2);
      const publishCall = mockFetch.mock.calls.find(([url]: [string]) =>
        url.includes("/api/publish-vault"),
      );
      const uploadedBundle = JSON.parse(publishCall[1].body);
      expect(uploadedBundle.relationships).toEqual([]);
    });

    it("fails closed when disk reconciliation rejects before publish", async () => {
      deps.vault.ensureDiskReconciled = vi
        .fn()
        .mockRejectedValue(new Error("unverified disk state"));
      const service = new PublishingService(deps);

      await expect(service.publish("vault-1")).rejects.toThrow(
        "unverified disk state",
      );
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });
});
