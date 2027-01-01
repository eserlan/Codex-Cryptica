import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import {
  runClaimedAdventureImport,
  runClaimedFallbackNoteSave,
} from "../../../routes/(app)/pending-adventure-import-runner";
import { SeoImportService } from "./import-handler";
import {
  createPendingAdventureEnvelope,
  writePendingAdventureChoices,
} from "./pending-adventure-handoff";
import { MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS } from "./pending-adventure-json-scan";

describe("SeoImportService", () => {
  let mockVaultStore: any;
  let mockRegistryStore: any;
  let service: SeoImportService;

  beforeEach(() => {
    // Stub localStorage
    const storage: Record<string, string> = {};
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage[key] || null,
      setItem: (key: string, val: string) => {
        storage[key] = val;
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
    });
    // window stub removed in favor of DI

    mockVaultStore = {
      isInitialized: true,
      activeVaultId: "v1",
      entities: {},
      // Mirrors the real vault store's relationship between `entities` and
      // the pre-cached `allEntities` array the implementation now reads from.
      get allEntities() {
        return Object.values(this.entities);
      },
      init: vi.fn().mockResolvedValue(undefined),
      switchVault: vi.fn().mockResolvedValue(undefined),
      createEntity: vi.fn().mockResolvedValue("e1"),
      updateEntity: vi.fn().mockResolvedValue(undefined),
      saveImageToVault: vi.fn().mockResolvedValue("images/imported.png"),
      selectedEntityId: null,
    };

    mockRegistryStore = {
      vaultName: "Vault 1",
      availableVaults: [{ id: "v1", name: "Vault 1" }],
      init: vi.fn().mockResolvedValue(undefined),
      createVault: vi.fn().mockResolvedValue("new-v"),
      setActiveVault: vi.fn().mockResolvedValue(undefined),
    };

    service = new SeoImportService(
      mockVaultStore,
      mockRegistryStore,
      undefined,
      undefined,
      {},
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("should return null if no pending import exists", async () => {
    const res = await service.checkAndHandlePendingImport();
    expect(res).toEqual({ status: "none" });
  });

  it("should parse, validate and import a valid draft and select the entity", async () => {
    const draft = {
      type: "character",
      title: "Valen Frost",
      content: "A brave elven warrior.",
      lore: "Strength: 18",
      labels: ["custom-label"],
      discoverySource: "kanka:character:101",
      systemId: "tales-of-the-valiant",
      metadata: { kankaEntityId: 101 },
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    const res = await service.checkAndHandlePendingImport();

    expect(res).toEqual({
      status: "imported",
      rootId: "e1",
      count: 1,
      vaultName: "Vault 1",
      rootTitle: "Valen Frost",
      sourceGeneratorType: null,
      isFirstRunVault: true,
    });
    expect(mockVaultStore.createEntity).toHaveBeenCalledWith(
      "character",
      "Valen Frost",
      {
        content: "A brave elven warrior.",
        lore: "Strength: 18",
        labels: expect.arrayContaining([
          "custom-label",
          expect.stringMatching(/^__codex_pending_import:/),
        ]),
        status: "active",
        discoverySource: "kanka:character:101",
        systemId: "tales-of-the-valiant",
        metadata: { kankaEntityId: 101 },
      },
    );
    expect(mockVaultStore.selectedEntityId).toBe("e1");
    expect(localStorage.getItem("__codex_pending_import")).toBeNull();
  });

  it("returns transient sourceGeneratorType and isFirstRunVault=false for populated vaults without persisting sourceGeneratorType", async () => {
    mockVaultStore.entities["existing-1"] = {
      id: "existing-1",
      title: "Existing",
    };
    const draft = {
      type: "character",
      title: "Lyra Vance",
      content: "Scout",
      sourceGeneratorType: "dnd-npc",
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    const res = await service.checkAndHandlePendingImport();

    expect(res).toEqual({
      status: "imported",
      rootId: "e1",
      count: 1,
      vaultName: "Vault 1",
      rootTitle: "Lyra Vance",
      sourceGeneratorType: "dnd-npc",
      isFirstRunVault: false,
    });
    const createArgs = mockVaultStore.createEntity.mock.calls[0]?.[2];
    expect(createArgs).not.toHaveProperty("sourceGeneratorType");
  });

  it("does not reuse progress for distinct payloads with a colliding 32-bit hash", async () => {
    let calls = 0;
    mockVaultStore.createEntity = vi
      .fn()
      .mockImplementation(async (_type, title, options) => {
        calls++;
        if (calls === 2) throw new Error("disk full");
        const id = `id-${title}-${calls}`;
        mockVaultStore.entities[id] = { id, title, labels: options.labels };
        return id;
      });
    localStorage.setItem(
      "__codex_pending_import",
      JSON.stringify([
        { type: "note", title: "Ad", content: "same" },
        { type: "note", title: "Tail", content: "tail" },
      ]),
    );
    await service.checkAndHandlePendingImport();

    mockVaultStore.createEntity.mockImplementation(
      async (_type: string, title: string, options: { labels: string[] }) => {
        const id = `id-${title}-${++calls}`;
        mockVaultStore.entities[id] = { id, title, labels: options.labels };
        return id;
      },
    );
    localStorage.setItem(
      "__codex_pending_import",
      JSON.stringify([
        { type: "note", title: "BC", content: "same" },
        { type: "note", title: "Tail", content: "tail" },
      ]),
    );

    const result = await service.checkAndHandlePendingImport();

    expect(result).toMatchObject({ status: "imported", rootTitle: "BC" });
    expect(mockVaultStore.createEntity).toHaveBeenCalledTimes(4);
    expect(mockVaultStore.entities["id-BC-3"]).toBeDefined();
  });

  it("recovers created entries without growing the stored progress record", async () => {
    const drafts = Array.from({ length: 26 }, (_, index) => ({
      type: "note",
      title: `Entry ${index}`,
      content: `Content ${index}`,
    }));
    let calls = 0;
    mockVaultStore.createEntity = vi
      .fn()
      .mockImplementation(async (_type, title, options) => {
        calls++;
        if (calls === 26) throw new Error("disk full");
        const id = `id-${title}`;
        mockVaultStore.entities[id] = { id, title, labels: options.labels };
        return id;
      });
    const originalSetItem = localStorage.setItem;
    localStorage.setItem = (key, value) => {
      if (key !== "__codex_pending_import_progress" || value.length < 200) {
        originalSetItem(key, value);
      }
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(drafts));
    await service.checkAndHandlePendingImport();

    expect(Object.keys(mockVaultStore.entities)).toHaveLength(25);
    localStorage.setItem = originalSetItem;
    mockVaultStore.createEntity.mockImplementation(
      async (_type: string, title: string, options: { labels: string[] }) => {
        const id = `id-${title}`;
        mockVaultStore.entities[id] = { id, title, labels: options.labels };
        return id;
      },
    );

    const result = await service.checkAndHandlePendingImport();

    expect(result).toMatchObject({ status: "imported", count: 26 });
    expect(mockVaultStore.createEntity).toHaveBeenCalledTimes(27);
    expect(Object.keys(mockVaultStore.entities)).toHaveLength(26);
  });

  it("removes remote Markdown images before saving imported content", async () => {
    localStorage.setItem(
      "__codex_pending_import",
      JSON.stringify({
        type: "note",
        title: "Remote image",
        content: "Before ![tracking pixel](https://example.test/pixel) after",
      }),
    );

    await service.checkAndHandlePendingImport();

    expect(mockVaultStore.createEntity).toHaveBeenCalledWith(
      "note",
      "Remote image",
      expect.objectContaining({ content: "Before tracking pixel after" }),
    );
  });

  it("should link a rasterized diagram image to the created entity when present", async () => {
    const mockMapLinker = {
      linkImageToEntity: vi.fn().mockResolvedValue("map1"),
    };
    const linkingService = new SeoImportService(
      mockVaultStore,
      mockRegistryStore,
      undefined,
      mockMapLinker as any,
    );

    const draft = {
      type: "location",
      title: "Kesh-9",
      content: "A binary star system.",
      mapImageDataUrl:
        "data:image/png;base64," + btoa("fake-png-bytes-for-test"),
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    await linkingService.checkAndHandlePendingImport();

    expect(mockMapLinker.linkImageToEntity).toHaveBeenCalledOnce();
    const [file, mapName, entityId] =
      mockMapLinker.linkImageToEntity.mock.calls[0];
    expect(file).toBeInstanceOf(File);
    expect(file.type).toBe("image/png");
    expect(mapName).toBe("Kesh-9 Map");
    expect(entityId).toBe("e1");
  });

  it("should not attempt to link a map when mapImageDataUrl is absent", async () => {
    const mockMapLinker = { linkImageToEntity: vi.fn() };
    const linkingService = new SeoImportService(
      mockVaultStore,
      mockRegistryStore,
      undefined,
      mockMapLinker as any,
    );

    const draft = { type: "location", title: "Plain System", content: "" };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    await linkingService.checkAndHandlePendingImport();

    expect(mockMapLinker.linkImageToEntity).not.toHaveBeenCalled();
  });

  it("should not fail the import if linking the map image throws", async () => {
    const mockMapLinker = {
      linkImageToEntity: vi.fn().mockRejectedValue(new Error("upload failed")),
    };
    const linkingService = new SeoImportService(
      mockVaultStore,
      mockRegistryStore,
      undefined,
      mockMapLinker as any,
    );

    const draft = {
      type: "location",
      title: "Kesh-9",
      content: "",
      mapImageDataUrl:
        "data:image/png;base64," + btoa("fake-png-bytes-for-test"),
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    const res = await linkingService.checkAndHandlePendingImport();

    expect(res).toMatchObject({ status: "imported", rootId: "e1" });
  });

  it("should create a new vault if no vault is active", async () => {
    mockVaultStore.activeVaultId = null;
    mockRegistryStore.availableVaults = [];

    const draft = {
      type: "character",
      title: "Hero",
      content: "Simple hero.",
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    await service.checkAndHandlePendingImport();

    expect(mockRegistryStore.createVault).toHaveBeenCalledWith(
      "My Codex Vault",
    );
    expect(mockVaultStore.switchVault).toHaveBeenCalledWith("new-v");
  });

  it("should resolve duplicate titles by appending a suffix", async () => {
    // Existing entity has name "Hero"
    mockVaultStore.entities = {
      "e-existing": { id: "e-existing", title: "Hero" },
    };

    const draft = {
      type: "character",
      title: "Hero",
      content: "Another hero.",
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    await service.checkAndHandlePendingImport();

    expect(mockVaultStore.createEntity).toHaveBeenCalledWith(
      "character",
      "Hero (Imported)",
      expect.anything(),
    );
  });

  it("should resolve multiple duplicate titles correctly", async () => {
    mockVaultStore.entities = {
      e1: { id: "e1", title: "Hero" },
      e2: { id: "e2", title: "Hero (Imported)" },
    };

    const draft = {
      type: "character",
      title: "Hero",
      content: "A third hero.",
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    await service.checkAndHandlePendingImport();

    expect(mockVaultStore.createEntity).toHaveBeenCalledWith(
      "character",
      "Hero (Imported 2)",
      expect.anything(),
    );
  });

  it("should clear localStorage and return null if the payload is invalid", async () => {
    localStorage.setItem("__codex_pending_import", "invalid-json");

    const res = await service.checkAndHandlePendingImport();

    expect(res).toEqual({ status: "invalid" });
    expect(localStorage.getItem("__codex_pending_import")).toBeNull();
  });

  it("should successfully import multiple drafts from an array", async () => {
    const drafts = [
      {
        type: "character",
        title: "Barek Steeleye",
        content: "GM Hook: Barek is looking for a map.",
        labels: ["custom-char"],
      },
      {
        type: "faction",
        title: "The Iron Guild",
        content: "GM Hook: The guild opposes the crown.",
        labels: ["custom-fac"],
      },
    ];
    localStorage.setItem("__codex_pending_import", JSON.stringify(drafts));

    const res = await service.checkAndHandlePendingImport();

    expect(res).toMatchObject({ status: "imported", rootId: "e1", count: 2 });
    expect(mockVaultStore.createEntity).toHaveBeenCalledTimes(2);
    expect(mockVaultStore.createEntity).toHaveBeenNthCalledWith(
      1,
      "character",
      "Barek Steeleye",
      expect.objectContaining({
        content: "GM Hook: Barek is looking for a map.",
      }),
    );
    expect(mockVaultStore.createEntity).toHaveBeenNthCalledWith(
      2,
      "faction",
      "The Iron Guild",
      expect.objectContaining({
        content: "GM Hook: The guild opposes the crown.",
      }),
    );
    expect(localStorage.getItem("__codex_pending_import")).toBeNull();
  });

  it("should strip UTM query parameters if utm_source is present in search", async () => {
    const replaceState = vi.fn();
    const win = {
      location: {
        pathname: "/test-path",
        search: "?utm_source=generator-faction&utm_medium=save-to-vault",
        hash: "#test-hash",
      },
      history: {
        replaceState,
      },
    };
    const doc = {
      title: "Test Page",
    };

    const injectedService = new SeoImportService(
      mockVaultStore,
      mockRegistryStore,
      service["storage"],
      service["mapLinker"],
      win,
      doc,
    );

    const res = await injectedService.checkAndHandlePendingImport();
    expect(res).toEqual({ status: "none" });
    expect(replaceState).toHaveBeenCalledWith(
      {},
      "Test Page",
      "/test-path#test-hash",
    );
  });

  it("should not strip query parameters if utm_source is not present", async () => {
    const replaceState = vi.fn();
    const win = {
      location: {
        pathname: "/test-path",
        search: "?other_param=123",
        hash: "#test-hash",
      },
      history: {
        replaceState,
      },
    };

    const injectedService = new SeoImportService(
      mockVaultStore,
      mockRegistryStore,
      service["storage"],
      service["mapLinker"],
      win,
      undefined,
    );

    await injectedService.checkAndHandlePendingImport();
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("should clear localStorage only after entity creation, not before", async () => {
    let removedBeforeCreate = false;
    const storage: Record<string, string> = {};
    const draft = { type: "character", title: "Erasmus", content: "A mage." };
    storage["__codex_pending_import"] = JSON.stringify(draft);

    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage[k] ?? null,
      setItem: (k: string, v: string) => {
        storage[k] = v;
      },
      removeItem: (k: string) => {
        delete storage[k];
      },
    });

    mockVaultStore.createEntity = vi.fn().mockImplementation(async () => {
      // At point of creation the key should still be present
      if (!storage["__codex_pending_import"]) removedBeforeCreate = true;
      return "e1";
    });

    await service.checkAndHandlePendingImport();

    expect(removedBeforeCreate).toBe(false);
    expect(storage["__codex_pending_import"]).toBeUndefined();
  });

  it("should wire [[wiki link]] connections between imported entities", async () => {
    mockVaultStore.addConnection = vi.fn().mockResolvedValue(undefined);
    // createEntity returns unique IDs per call
    mockVaultStore.createEntity = vi
      .fn()
      .mockResolvedValueOnce("id-valen")
      .mockResolvedValueOnce("id-guild");

    const drafts = [
      {
        type: "character",
        title: "Valen Frost",
        content: "Member of [[The Iron Guild]].",
        labels: ["world-anvil-import"],
      },
      {
        type: "faction",
        title: "The Iron Guild",
        content: "A secret society.",
        labels: ["world-anvil-import"],
      },
    ];
    localStorage.setItem("__codex_pending_import", JSON.stringify(drafts));

    await service.checkAndHandlePendingImport();

    expect(mockVaultStore.addConnection).toHaveBeenCalledWith(
      "id-valen",
      "id-guild",
      "references",
      "The Iron Guild",
    );
  });

  it("should not wire connection to self or unknown entities", async () => {
    mockVaultStore.addConnection = vi.fn().mockResolvedValue(undefined);
    mockVaultStore.createEntity = vi.fn().mockResolvedValue("id-solo");

    const draft = {
      type: "character",
      title: "Solo",
      content: "Mentions [[Solo]] and [[Unknown Entity]].",
      labels: [],
    };
    localStorage.setItem("__codex_pending_import", JSON.stringify(draft));

    await service.checkAndHandlePendingImport();

    expect(mockVaultStore.addConnection).not.toHaveBeenCalled();
  });

  it("reads and clears the pending import via an injected storage", async () => {
    const mem = new Map<string, string>([
      [
        "__codex_pending_import",
        JSON.stringify({ type: "note", title: "Injected", content: "hi" }),
      ],
    ]);
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };
    const injectedService = new SeoImportService(
      mockVaultStore,
      mockRegistryStore,
      storage,
    );

    const id = await injectedService.checkAndHandlePendingImport();

    expect(id).toMatchObject({ status: "imported", rootId: "e1" });
    expect(mockVaultStore.createEntity).toHaveBeenCalled();
    // Consumed from the injected storage, not the stubbed global.
    expect(mem.has("__codex_pending_import")).toBe(false);
    expect(localStorage.getItem("__codex_pending_import")).toBeNull();
  });

  it("should wire explicit references to connections", async () => {
    mockVaultStore.addConnection = vi.fn().mockResolvedValue(undefined);
    mockVaultStore.createEntity = vi
      .fn()
      .mockResolvedValueOnce("id-elara")
      .mockResolvedValueOnce("id-king");

    const drafts = [
      {
        type: "character",
        title: "Elara",
        content: "A brave warrior.",
        references: ["Goblin King"],
      },
      {
        type: "character",
        title: "Goblin King",
        content: "The evil king.",
      },
    ];
    localStorage.setItem("__codex_pending_import", JSON.stringify(drafts));

    await service.checkAndHandlePendingImport();

    expect(mockVaultStore.addConnection).toHaveBeenCalledWith(
      "id-elara",
      "id-king",
      "references",
      "Goblin King",
    );
  });

  it("should preserve typed relationships, hierarchy, and imported assets", async () => {
    mockVaultStore.addConnection = vi.fn().mockResolvedValue(undefined);
    mockVaultStore.createEntity = vi
      .fn()
      .mockResolvedValueOnce("id-parent")
      .mockResolvedValueOnce("id-quest");

    const drafts = [
      {
        type: "location",
        title: "Greyharbor",
        content: "A port city.",
      },
      {
        type: "quest",
        title: "Protect the Harbor",
        content: "Keep the gates closed.",
        parentReference: "Greyharbor",
        relationships: [
          { title: "Greyharbor", type: "related_to", label: "Protects" },
        ],
        assets: [
          {
            originalName: "harbor.png",
            mimeType: "image/png",
            dataUrl: "data:image/png;base64,iVBORw==",
          },
        ],
      },
    ];
    localStorage.setItem("__codex_pending_import", JSON.stringify(drafts));

    await service.checkAndHandlePendingImport();

    expect(mockVaultStore.createEntity).toHaveBeenNthCalledWith(
      2,
      "quest",
      "Protect the Harbor",
      expect.objectContaining({ content: "Keep the gates closed." }),
    );
    expect(mockVaultStore.updateEntity).toHaveBeenCalledWith("id-quest", {
      parent: "id-parent",
    });
    expect(mockVaultStore.addConnection).toHaveBeenCalledWith(
      "id-quest",
      "id-parent",
      "related_to",
      "Protects",
    );
    expect(mockVaultStore.saveImageToVault).toHaveBeenCalledWith(
      expect.any(File),
      "id-quest",
      "harbor.png",
    );
  });

  describe("recoverable import", () => {
    const PENDING = "__codex_pending_import";
    const PROGRESS = "__codex_pending_import_progress";

    /** createEntity that registers entities like the real store. */
    function trackingCreate(failOn: number[] = []) {
      let n = 0;
      mockVaultStore.createEntity = vi
        .fn()
        .mockImplementation(
          async (
            type: string,
            title: string,
            options: { labels: string[] },
          ) => {
            n++;
            if (failOn.includes(n)) throw new Error("disk full");
            const id = `id-${title}`;
            mockVaultStore.entities[id] = {
              id,
              title,
              labels: options.labels,
              connections: [],
            };
            return id;
          },
        );
    }

    const pair = [
      { type: "character", title: "Alpha", content: "a" },
      { type: "character", title: "Beta", content: "b" },
    ];

    it("keeps the payload on partial failure and retry creates only the rest", async () => {
      trackingCreate([2]);
      localStorage.setItem(PENDING, JSON.stringify(pair));

      const first = await service.checkAndHandlePendingImport();

      expect(first).toEqual({
        status: "failed",
        message: "disk full",
        fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(localStorage.getItem(PENDING)).not.toBeNull();
      expect(localStorage.getItem(PROGRESS)).not.toBeNull();

      trackingCreate();
      const second = await service.checkAndHandlePendingImport();

      expect(second).toMatchObject({ status: "imported", count: 2 });
      expect(mockVaultStore.createEntity).toHaveBeenCalledTimes(1);
      expect(mockVaultStore.createEntity).toHaveBeenCalledWith(
        "character",
        "Beta",
        expect.anything(),
      );
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(PROGRESS)).toBeNull();
    });

    it("consumes the payload before a marker cleanup persistence failure", async () => {
      trackingCreate();
      mockVaultStore.updateEntity = vi
        .fn()
        .mockImplementation(async (id, patch) => {
          // Match the real store: memory changes before persistence can reject.
          mockVaultStore.entities[id].labels = patch.labels;
          throw new Error("disk full while removing marker");
        });
      localStorage.setItem(PENDING, JSON.stringify(pair[0]));

      const first = await service.checkAndHandlePendingImport();

      expect(first).toMatchObject({ status: "imported", count: 1 });
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(await service.checkAndHandlePendingImport()).toEqual({
        status: "none",
      });
      expect(mockVaultStore.createEntity).toHaveBeenCalledTimes(1);
    });

    it("does not relink attachments for an entity recovered after partial failure", async () => {
      trackingCreate([2]);
      const mockMapLinker = {
        linkImageToEntity: vi.fn().mockResolvedValue("map1"),
      };
      const recoverableService = new SeoImportService(
        mockVaultStore,
        mockRegistryStore,
        undefined,
        mockMapLinker as any,
        {},
      );
      const batch = [
        {
          ...pair[0],
          mapImageDataUrl:
            "data:image/png;base64," + btoa("fake-png-bytes-for-test"),
        },
        pair[1],
      ];
      localStorage.setItem(PENDING, JSON.stringify(batch));

      expect(
        await recoverableService.checkAndHandlePendingImport(),
      ).toMatchObject({
        status: "failed",
      });
      expect(mockMapLinker.linkImageToEntity).toHaveBeenCalledOnce();

      trackingCreate();
      expect(
        await recoverableService.checkAndHandlePendingImport(),
      ).toMatchObject({
        status: "imported",
        count: 2,
      });
      expect(mockMapLinker.linkImageToEntity).toHaveBeenCalledOnce();
    });

    it("keeps the payload when switching or creating a vault throws", async () => {
      mockVaultStore.activeVaultId = null;
      mockRegistryStore.availableVaults = [{ id: "v1", name: "Vault 1" }];
      mockVaultStore.switchVault.mockRejectedValue(new Error("nope"));
      localStorage.setItem(PENDING, JSON.stringify(pair[0]));

      expect(await service.checkAndHandlePendingImport()).toMatchObject({
        status: "failed",
      });
      expect(localStorage.getItem(PENDING)).not.toBeNull();

      mockRegistryStore.availableVaults = [];
      mockRegistryStore.createVault.mockRejectedValue(new Error("nope"));
      expect(await service.checkAndHandlePendingImport()).toMatchObject({
        status: "failed",
      });
      expect(localStorage.getItem(PENDING)).not.toBeNull();
    });

    it("discardPendingImport removes the payload and progress", () => {
      localStorage.setItem(PENDING, "x");
      localStorage.setItem(PROGRESS, "y");

      service.discardPendingImport();

      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(PROGRESS)).toBeNull();
    });

    it("removes an empty array payload and reports it invalid", async () => {
      localStorage.setItem(PENDING, "[]");

      expect(await service.checkAndHandlePendingImport()).toEqual({
        status: "invalid",
      });
      expect(localStorage.getItem(PENDING)).toBeNull();
    });

    it("selects the Point Crawl master note rather than the last location", async () => {
      trackingCreate();
      mockVaultStore.addConnection = vi.fn().mockResolvedValue(undefined);
      const batch = [
        {
          type: "location",
          title: "Gate",
          relationships: [{ title: "Hall", type: "route" }],
        },
        {
          type: "location",
          title: "Hall",
          relationships: [{ title: "Gate", type: "route" }],
        },
        {
          type: "note",
          title: "Crawl",
          relationships: [
            { title: "Gate", type: "contains" },
            { title: "Hall", type: "contains" },
          ],
        },
        { type: "location", title: "Vault" },
      ];
      localStorage.setItem(PENDING, JSON.stringify(batch));

      const res = await service.checkAndHandlePendingImport();

      expect(res).toMatchObject({
        status: "imported",
        rootId: "id-Crawl",
        rootTitle: "Crawl",
        count: 4,
      });
      expect(mockVaultStore.selectedEntityId).toBe("id-Crawl");
    });

    it("shares one in-flight run between concurrent calls", async () => {
      trackingCreate();
      localStorage.setItem(PENDING, JSON.stringify(pair));

      const a = service.checkAndHandlePendingImport();
      const b = service.checkAndHandlePendingImport();

      expect(b).toBe(a);
      await a;
      expect(mockVaultStore.createEntity).toHaveBeenCalledTimes(2);
    });

    it("does not duplicate a connection already present on re-run", async () => {
      trackingCreate([2]);
      mockVaultStore.addConnection = vi.fn().mockResolvedValue(undefined);
      const linked = [
        { type: "character", title: "Alpha", content: "see [[Beta]]" },
        { type: "character", title: "Beta", content: "b" },
      ];
      localStorage.setItem(PENDING, JSON.stringify(linked));
      await service.checkAndHandlePendingImport();

      mockVaultStore.entities["id-Alpha"].connections = [
        { target: "id-Beta", type: "references", label: "Beta" },
      ];
      trackingCreate();
      await service.checkAndHandlePendingImport();

      expect(mockVaultStore.addConnection).not.toHaveBeenCalled();
    });

    it("ignores a progress record from a different payload", async () => {
      trackingCreate();
      mockVaultStore.entities["id-Alpha"] = { id: "id-Alpha", title: "Zed" };
      localStorage.setItem(
        PROGRESS,
        JSON.stringify({
          fingerprint: "other",
          vaultId: "v1",
          created: { 0: { id: "id-Alpha", title: "Alpha" } },
        }),
      );
      localStorage.setItem(PENDING, JSON.stringify(pair));

      await service.checkAndHandlePendingImport();

      expect(mockVaultStore.createEntity).toHaveBeenCalledTimes(2);
    });
  });

  describe("Slice B resilience: storage errors, cross-tab claims, multi-vault selection", () => {
    const PENDING = "__codex_pending_import";
    const PROGRESS = "__codex_pending_import_progress";
    const CLAIM = "__codex_pending_import_claim";

    it("distinguishes QuotaExceededError from SecurityError when reading/writing/clearing pending import", async () => {
      const draft = { type: "character", title: "Kael", content: "Rogue" };
      localStorage.setItem(PENDING, JSON.stringify(draft));

      const originalSetItem = localStorage.setItem;
      localStorage.setItem = (key, val) => {
        if (key === PROGRESS) {
          throw new DOMException("Storage full", "QuotaExceededError");
        }
        originalSetItem(key, val);
      };

      const fullRes = await service.checkAndHandlePendingImport();
      expect(fullRes).toMatchObject({
        status: "failed",
        failureKind: "quota_exceeded",
      });
      expect((fullRes as { message: string }).message).toContain("full");
      expect(localStorage.getItem(PENDING)).not.toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();

      localStorage.setItem = (key, val) => {
        if (key === PROGRESS) {
          throw new DOMException("Blocked", "SecurityError");
        }
        originalSetItem(key, val);
      };

      const blockedRes = await service.checkAndHandlePendingImport();
      expect(blockedRes).toMatchObject({
        status: "failed",
        failureKind: "storage_blocked",
      });
      expect((blockedRes as { message: string }).message).toContain("blocked");
      expect(localStorage.getItem(CLAIM)).toBeNull();
    });

    it("surfaces storage_blocked on handoff query when getItem throws SecurityError, without falsely alerting cold visits", async () => {
      localStorage.getItem = () => {
        throw new DOMException("Blocked", "SecurityError");
      };

      const handoffService = new SeoImportService(
        mockVaultStore,
        mockRegistryStore,
        undefined,
        undefined,
        {
          location: {
            pathname: "/",
            search: "?utm_medium=save-to-vault",
            hash: "",
          },
        },
      );
      const handoffRes = await handoffService.checkAndHandlePendingImport();
      expect(handoffRes).toMatchObject({
        status: "failed",
        failureKind: "storage_blocked",
      });

      const coldVisitService = new SeoImportService(
        mockVaultStore,
        mockRegistryStore,
        undefined,
        undefined,
        { location: { pathname: "/", search: "", hash: "" } },
      );
      expect(await coldVisitService.checkAndHandlePendingImport()).toEqual({
        status: "none",
      });
    });

    it.each([
      { errorCode: "quota_exceeded", expectedKind: "quota_exceeded" },
      { errorCode: "storage_denied", expectedKind: "storage_blocked" },
    ])(
      "surfaces boot failure $errorCode from vaultStore.init() as $expectedKind",
      async ({ errorCode, expectedKind }) => {
        localStorage.setItem(
          PENDING,
          JSON.stringify({ type: "note", title: "Boot Fail", content: "c" }),
        );
        mockVaultStore.isInitialized = false;
        mockVaultStore.init = vi.fn().mockImplementation(async () => {
          mockVaultStore.status = "error";
          mockVaultStore.bootDiagnostics = { errorCode };
        });

        const res = await service.checkAndHandlePendingImport();
        expect(res).toMatchObject({
          status: "failed",
          failureKind: expectedKind,
        });
        expect(localStorage.getItem(CLAIM)).toBeNull();
      },
    );

    it("prevents a second tab from importing while a live claim is held and recovers after stale TTL", async () => {
      let now = 1_000;
      const draft = {
        type: "character",
        title: "Twin Guard",
        content: "Only once",
      };
      localStorage.setItem(PENDING, JSON.stringify(draft));

      const memStorage = {
        getItem: (k: string) => localStorage.getItem(k),
        setItem: (k: string, v: string) => localStorage.setItem(k, v),
        removeItem: (k: string) => localStorage.removeItem(k),
      };

      let releaseCreate!: (id: string) => void;
      const vaultA = {
        ...mockVaultStore,
        entities: {},
        get allEntities() {
          return Object.values(this.entities);
        },
        createEntity: vi.fn(
          () =>
            new Promise<string>((resolve) => {
              releaseCreate = (id) => {
                vaultA.entities[id] = { id, title: "Twin Guard", labels: [] };
                resolve(id);
              };
            }),
        ),
      };
      const vaultB = {
        ...mockVaultStore,
        entities: {},
        get allEntities() {
          return Object.values(this.entities);
        },
        createEntity: vi.fn().mockResolvedValue("b-1"),
      };

      const tabA = new SeoImportService(
        vaultA,
        mockRegistryStore,
        memStorage,
        undefined,
        {},
        undefined,
        { clock: () => now, tabId: "tab-a", claimTtlMs: 30_000 },
      );
      const tabB = new SeoImportService(
        vaultB,
        mockRegistryStore,
        memStorage,
        undefined,
        {},
        undefined,
        { clock: () => now, tabId: "tab-b", claimTtlMs: 30_000 },
      );

      const pA = tabA.checkAndHandlePendingImport();
      await vi.waitFor(() =>
        expect(vaultA.createEntity).toHaveBeenCalledTimes(1),
      );

      // Concurrent Tab B sees Tab A's active claim and does not double-import.
      const resB = await tabB.checkAndHandlePendingImport();
      expect(resB).toEqual({ status: "claimed" });
      expect(vaultB.createEntity).not.toHaveBeenCalled();

      // Finish Tab A cleanly.
      releaseCreate("a-1");
      const resA = await pA;
      expect(resA).toMatchObject({ status: "imported", rootId: "a-1" });
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();

      // Simulate a crashed Tab A leaving a stale claim in storage, then Tab B recovers after TTL.
      const crashedDraft = {
        type: "note",
        title: "Recovered",
        content: "post-crash",
      };
      const payload = JSON.stringify(crashedDraft);
      localStorage.setItem(PENDING, payload);
      const bytes = new TextEncoder().encode(payload);
      const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
      const fp = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      localStorage.setItem(
        CLAIM,
        JSON.stringify({
          fingerprint: fp,
          tabId: "crashed-tab",
          acquiredAt: now,
          expiresAt: now + 30_000,
        }),
      );

      expect(await tabB.checkAndHandlePendingImport()).toEqual({
        status: "claimed",
      });
      expect(vaultB.createEntity).not.toHaveBeenCalled();

      now += 30_001;
      const recovered = await tabB.checkAndHandlePendingImport();
      expect(recovered).toMatchObject({ status: "imported", rootId: "b-1" });
      expect(vaultB.createEntity).toHaveBeenCalledTimes(1);
    });

    it("prompts for explicit vault selection when multiple vaults exist and none is active, then imports into chosen vault", async () => {
      mockVaultStore.activeVaultId = null;
      mockRegistryStore.availableVaults = [
        { id: "v1", name: "Fantasy World", entityCount: 4, lastOpenedAt: 100 },
        { id: "v2", name: "Sci-Fi Sector", entityCount: 2, lastOpenedAt: 200 },
      ];
      mockVaultStore.switchVault = vi.fn().mockImplementation(async (id) => {
        mockVaultStore.activeVaultId = id;
        const found = mockRegistryStore.availableVaults.find(
          (v: any) => v.id === id,
        );
        mockRegistryStore.vaultName = found?.name ?? "Local Vault";
      });
      localStorage.setItem(
        PENDING,
        JSON.stringify({
          type: "character",
          title: "Captain Rhea",
          content: "Pilot",
        }),
      );

      const promptRes = await service.checkAndHandlePendingImport();
      expect(promptRes).toEqual({
        status: "needs_vault_selection",
        vaults: [
          {
            id: "v1",
            name: "Fantasy World",
            entityCount: 4,
            lastOpenedAt: 100,
          },
          {
            id: "v2",
            name: "Sci-Fi Sector",
            entityCount: 2,
            lastOpenedAt: 200,
          },
        ],
        draftSummary: { count: 1, rootTitle: "Captain Rhea" },
        fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(mockVaultStore.switchVault).not.toHaveBeenCalled();
      expect(mockVaultStore.createEntity).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING)).not.toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();

      const importRes = await service.checkAndHandlePendingImport({
        targetVaultId: "v2",
        isRetry: true,
      });
      expect(mockVaultStore.switchVault).toHaveBeenCalledWith("v2");
      expect(importRes).toMatchObject({
        status: "imported",
        vaultName: "Sci-Fi Sector",
        rootTitle: "Captain Rhea",
      });
      expect(localStorage.getItem(PENDING)).toBeNull();
    });

    it("auto-imports with zero extra prompts when only 1 vault exists or an active vault is already selected", async () => {
      mockVaultStore.activeVaultId = null;
      mockRegistryStore.availableVaults = [{ id: "only", name: "Solo Vault" }];
      mockVaultStore.switchVault = vi.fn().mockImplementation(async (id) => {
        mockVaultStore.activeVaultId = id;
        mockRegistryStore.vaultName = "Solo Vault";
      });
      localStorage.setItem(
        PENDING,
        JSON.stringify({ type: "note", title: "Auto Note", content: "body" }),
      );

      const singleVaultRes = await service.checkAndHandlePendingImport();
      expect(singleVaultRes).toMatchObject({
        status: "imported",
        vaultName: "Solo Vault",
      });
      expect(mockVaultStore.switchVault).toHaveBeenCalledWith("only");

      // Multiple vaults with an active vault already selected must also import seamlessly.
      mockVaultStore.switchVault.mockClear();
      mockVaultStore.activeVaultId = "v1";
      mockRegistryStore.availableVaults = [
        { id: "v1", name: "Primary Vault" },
        { id: "v2", name: "Secondary Vault" },
      ];
      localStorage.setItem(
        PENDING,
        JSON.stringify({ type: "note", title: "Active Note", content: "body" }),
      );
      const activeVaultRes = await service.checkAndHandlePendingImport();
      expect(activeVaultRes).toMatchObject({
        status: "imported",
        vaultName: "Primary Vault",
        rootTitle: "Active Note",
      });
      expect(mockVaultStore.switchVault).not.toHaveBeenCalled();
    });

    it("returns failure details when discardPendingImport fails to remove the pending payload", () => {
      localStorage.removeItem = () => {
        throw new DOMException("Blocked", "SecurityError");
      };
      const res = service.discardPendingImport();
      expect(res).toMatchObject({
        ok: false,
        failureKind: "storage_blocked",
      });
    });
  });

  describe("structured adventure handoff (#6809a)", () => {
    const PENDING = "__codex_pending_import";
    const CLAIM = "__codex_pending_import_claim";

    function sampleEnvelope(packageId = "adv-pkg-1") {
      return {
        kind: "codex-pending-adventure" as const,
        version: 1 as const,
        packageId,
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot" as const,
        data: { title: "The Millrace Ultimatum" },
      };
    }

    it("returns needs_adventure_confirmation without auto-creating entries or deleting the payload", async () => {
      const envelope = sampleEnvelope("adv-confirm-1");
      localStorage.setItem(PENDING, JSON.stringify(envelope));
      mockRegistryStore.availableVaults = [
        { id: "v1", name: "Vault 1", entityCount: 3, lastOpenedAt: 100 },
        { id: "v2", name: "Vault 2", entityCount: 7, lastOpenedAt: 200 },
      ];

      const res = await service.checkAndHandlePendingImport();

      expect(res).toMatchObject({
        status: "needs_adventure_confirmation",
        envelope,
        activeVaultId: "v1",
        activeVaultName: "Vault 1",
        vaults: [
          { id: "v1", name: "Vault 1", entityCount: 3, lastOpenedAt: 100 },
          { id: "v2", name: "Vault 2", entityCount: 7, lastOpenedAt: 200 },
        ],
      });
      expect((res as { fingerprint: string }).fingerprint).toMatch(
        /^[a-f0-9]{64}$/,
      );
      expect(mockVaultStore.createEntity).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING)).not.toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();
    });

    it("prompts for vault selection when multiple vaults exist and none is active, then prepares confirmation on retry", async () => {
      const envelope = sampleEnvelope("adv-pick-1");
      localStorage.setItem(PENDING, JSON.stringify(envelope));
      mockVaultStore.activeVaultId = null;
      mockRegistryStore.availableVaults = [
        { id: "v1", name: "Alpha", entityCount: 1, lastOpenedAt: 10 },
        { id: "v2", name: "Beta", entityCount: 5, lastOpenedAt: 20 },
      ];
      mockVaultStore.switchVault = vi.fn().mockImplementation(async (id) => {
        mockVaultStore.activeVaultId = id;
        const found = mockRegistryStore.availableVaults.find(
          (v: any) => v.id === id,
        );
        mockRegistryStore.vaultName = found?.name ?? "Local Vault";
      });

      const selectRes = await service.checkAndHandlePendingImport();
      expect(selectRes).toEqual({
        status: "needs_vault_selection",
        vaults: [
          { id: "v1", name: "Alpha", entityCount: 1, lastOpenedAt: 10 },
          { id: "v2", name: "Beta", entityCount: 5, lastOpenedAt: 20 },
        ],
        draftSummary: { count: 1, rootTitle: "The Millrace Ultimatum" },
        fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
        packageId: "adv-pick-1",
      });
      expect(mockVaultStore.createEntity).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING)).not.toBeNull();

      const confirmRes = await service.checkAndHandlePendingImport({
        targetVaultId: "v2",
        isRetry: true,
      });
      expect(confirmRes).toMatchObject({
        status: "needs_adventure_confirmation",
        activeVaultId: "v2",
        activeVaultName: "Beta",
        envelope,
      });
      expect(mockVaultStore.createEntity).not.toHaveBeenCalled();
    });

    it("discards invalid or oversized adventure envelopes, clears their choices, and returns invalid with a message", async () => {
      const badVerChoicesKey =
        "__codex_pending_adventure_choices:adv-bad-version";
      localStorage.setItem(
        PENDING,
        JSON.stringify({
          kind: "codex-pending-adventure",
          version: 99,
          packageId: "adv-bad-version",
          sourceGeneratorType: "adventure-generator",
          adventureKind: "one-shot",
          data: {},
        }),
      );
      localStorage.setItem(
        badVerChoicesKey,
        JSON.stringify({ noteTitle: "Stale" }),
      );

      const invalidRes = await service.checkAndHandlePendingImport();
      expect(invalidRes).toMatchObject({
        status: "invalid",
        message: expect.any(String),
      });
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(badVerChoicesKey)).toBeNull();

      const oversizedChoicesKey =
        "__codex_pending_adventure_choices:adv-oversized";
      localStorage.setItem(
        PENDING,
        JSON.stringify({
          ...sampleEnvelope("adv-oversized"),
          data: { title: "Huge", blob: "x".repeat(1024 * 1024 + 50) },
        }),
      );
      localStorage.setItem(
        oversizedChoicesKey,
        JSON.stringify({ noteTitle: "Huge" }),
      );
      const oversizedRes = await service.checkAndHandlePendingImport();
      expect(oversizedRes).toMatchObject({
        status: "invalid",
        message: expect.stringContaining("1 MiB"),
      });
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(oversizedChoicesKey)).toBeNull();

      localStorage.setItem(
        PENDING,
        JSON.stringify({
          kind: "codex-pending-adventure",
          version: 1,
          packageId: "",
          sourceGeneratorType: "adventure-generator",
          adventureKind: "one-shot",
          data: {},
        }),
      );
      const blankIdRes = await service.checkAndHandlePendingImport();
      expect(blankIdRes).toMatchObject({
        status: "invalid",
        message: expect.any(String),
      });
      expect(localStorage.getItem(PENDING)).toBeNull();
    });

    it("discards an envelope with a 129-char packageId as invalid and leaves no orphaned choices in localStorage", async () => {
      const overlongId = "a".repeat(MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS + 1);
      const choicesKey = `__codex_pending_adventure_choices:${overlongId}`;

      expect(
        writePendingAdventureChoices(overlongId, { noteTitle: "Orphan" }),
      ).toBe(false);
      expect(localStorage.getItem(choicesKey)).toBeNull();

      localStorage.setItem(PENDING, JSON.stringify(sampleEnvelope(overlongId)));

      const res = await service.checkAndHandlePendingImport();

      expect(res).toMatchObject({
        status: "invalid",
        message: expect.any(String),
      });
      expect(mockVaultStore.createEntity).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(choicesKey)).toBeNull();
    });

    it("clears per-package choices when discardPendingImport removes a staged adventure envelope", () => {
      const envelope = sampleEnvelope("adv-discard-1");
      const choicesKey = "__codex_pending_adventure_choices:adv-discard-1";
      localStorage.setItem(PENDING, JSON.stringify(envelope));
      localStorage.setItem(
        choicesKey,
        JSON.stringify({ noteTitle: "Renamed" }),
      );

      expect(service.discardPendingImport()).toEqual({ ok: true });
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(choicesKey)).toBeNull();
    });

    it("executeClaimedPendingAdventure consumes payload & choices on success, preserves them on failure, and blocks cross-tab conflicts", async () => {
      const envelope = sampleEnvelope("adv-exec-1");
      const payload = JSON.stringify(envelope);
      const choicesKey = "__codex_pending_adventure_choices:adv-exec-1";
      localStorage.setItem(PENDING, payload);
      localStorage.setItem(choicesKey, JSON.stringify({ gmOnly: false }));

      const prep = await service.checkAndHandlePendingImport();
      expect(prep.status).toBe("needs_adventure_confirmation");
      if (prep.status !== "needs_adventure_confirmation") return;

      // Cross-tab conflict: another tab holds the claim for this fingerprint
      localStorage.setItem(
        CLAIM,
        JSON.stringify({
          fingerprint: prep.fingerprint,
          tabId: "other-tab",
          acquiredAt: Date.now(),
          expiresAt: Date.now() + 30_000,
        }),
      );
      const conflictSpy = vi.fn();
      const conflictRes = await service.executeClaimedPendingAdventure(
        prep.fingerprint,
        envelope.packageId,
        conflictSpy,
      );
      expect(conflictRes).toEqual({ status: "claimed" });
      expect(conflictSpy).not.toHaveBeenCalled();
      expect(localStorage.getItem(PENDING)).toBe(payload);
      expect(localStorage.getItem(choicesKey)).not.toBeNull();
      localStorage.removeItem(CLAIM);

      // Failure path preserves payload & choices and releases claim
      const failedRes = await service.executeClaimedPendingAdventure(
        prep.fingerprint,
        envelope.packageId,
        async () => {
          throw new Error("OPFS write failed");
        },
      );
      expect(failedRes).toEqual({
        status: "failed",
        message: "OPFS write failed",
      });
      expect(localStorage.getItem(PENDING)).toBe(payload);
      expect(localStorage.getItem(choicesKey)).not.toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();

      // Success path consumes payload & choices and reports isFirstRunVault captured pre-write
      const okRes = await service.executeClaimedPendingAdventure(
        prep.fingerprint,
        envelope.packageId,
        async (assertOwned) => {
          expect(assertOwned()).toBe(true);
          mockVaultStore.entities["root-1"] = {
            id: "root-1",
            title: "The Millrace Ultimatum",
          };
          return { rootEntityId: "root-1", createdCount: 14 };
        },
      );
      expect(okRes).toEqual({
        status: "ok",
        value: { rootEntityId: "root-1", createdCount: 14 },
        vaultName: "Vault 1",
        isFirstRunVault: true,
      });
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(choicesKey)).toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();
    });

    it("cancels A, rolls back writes, and preserves a newer payload B and B's choices if PENDING_IMPORT_KEY is overwritten while A is materialising", async () => {
      const envelopeA = sampleEnvelope("adv-pkg-a");
      const envelopeB = sampleEnvelope("adv-pkg-b");
      const rawA = JSON.stringify(envelopeA);
      const rawB = JSON.stringify(envelopeB);
      const choicesKeyA = "__codex_pending_adventure_choices:adv-pkg-a";
      const choicesKeyB = "__codex_pending_adventure_choices:adv-pkg-b";
      localStorage.setItem(PENDING, rawA);
      localStorage.setItem(
        choicesKeyA,
        JSON.stringify({ noteTitle: "Title A" }),
      );

      const prepA = await service.checkAndHandlePendingImport();
      expect(prepA.status).toBe("needs_adventure_confirmation");
      if (prepA.status !== "needs_adventure_confirmation") return;

      const rollbackSpy = vi.fn().mockResolvedValue(undefined);
      const resA = await service.executeClaimedPendingAdventure(
        prepA.fingerprint,
        envelopeA.packageId,
        async (_assertOwned, _signal, registerRollback) => {
          registerRollback(rollbackSpy);
          localStorage.setItem(PENDING, rawB);
          localStorage.setItem(
            choicesKeyB,
            JSON.stringify({ noteTitle: "Title B" }),
          );
          return { rootEntityId: "root-a" };
        },
      );

      expect(resA).toMatchObject({
        status: "cancelled",
        message: expect.any(String),
      });
      expect(rollbackSpy).toHaveBeenCalledWith({ rootEntityId: "root-a" });
      expect(localStorage.getItem(PENDING)).toBe(rawB);
      expect(localStorage.getItem(choicesKeyB)).toBe(
        JSON.stringify({ noteTitle: "Title B" }),
      );
      expect(localStorage.getItem(choicesKeyA)).toBeNull();
    });

    it("aborts and rolls back all vault entities when another tab discards or replaces the staged adventure mid-materialisation", async () => {
      const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const envelope = createPendingAdventureEnvelope({
        packageId: "adv-discard-mid-1",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventure as unknown as Record<string, unknown>,
      });
      const raw = JSON.stringify(envelope);

      const makeStatefulVault = (onCreateCount: (count: number) => void) => {
        const entities: Record<string, any> = {};
        let seq = 0;
        return {
          isInitialized: true,
          activeVaultId: "v1",
          entities,
          get allEntities() {
            return Object.values(this.entities);
          },
          selectedEntityId: null as string | null,
          init: vi.fn().mockResolvedValue(undefined),
          switchVault: vi.fn().mockResolvedValue(undefined),
          createEntity: vi.fn(
            async (type: string, title: string, data: any) => {
              const id = `ent-${++seq}`;
              entities[id] = {
                id,
                type,
                title,
                labels: data?.labels ?? [],
                connections: [],
                ...data,
              };
              onCreateCount(seq);
              return id;
            },
          ),
          updateEntity: vi.fn(async (id: string, patch: any) => {
            if (!entities[id]) return false;
            Object.assign(entities[id], patch);
            return true;
          }),
          addConnection: vi.fn().mockResolvedValue(true),
          bulkDelete: vi.fn(async (ids: string[]) => {
            for (const id of ids) delete entities[id];
            return { failedIds: [], cancelledIds: [] };
          }),
          deleteInVault: vi.fn(async (_vaultId: string, ids: string[]) => {
            for (const id of ids) delete entities[id];
            return { failedIds: [], cancelledIds: [] };
          }),
        };
      };

      // Case 1: Tab B discards mid-materialisation -> Tab A aborts, rolls back (0 entities), never reports ok
      localStorage.setItem(PENDING, raw);
      const storageApi = {
        getItem: (k: string) => localStorage.getItem(k),
        setItem: (k: string, v: string) => localStorage.setItem(k, v),
        removeItem: (k: string) => localStorage.removeItem(k),
      };
      const tabB = new SeoImportService(
        mockVaultStore,
        mockRegistryStore,
        storageApi,
        undefined,
        {},
        undefined,
        { tabId: "tab-b" },
      );
      const vaultDiscard = makeStatefulVault((count) => {
        if (count === 2) {
          expect(tabB.discardPendingImport()).toEqual({ ok: true });
        }
      });
      const tabA = new SeoImportService(
        vaultDiscard as never,
        mockRegistryStore,
        storageApi,
        undefined,
        {},
        undefined,
        { tabId: "tab-a" },
      );

      const prepDiscard = await tabA.checkAndHandlePendingImport();
      expect(prepDiscard.status).toBe("needs_adventure_confirmation");
      if (prepDiscard.status !== "needs_adventure_confirmation") return;

      const outcomeDiscard = await runClaimedAdventureImport(
        prepDiscard,
        { noteTitle: adventure.title, gmOnly: true, confirmedReuse: {} },
        {
          vaultStore: vaultDiscard as never,
          executeClaimed: (fp, pkgId, run) =>
            tabA.executeClaimedPendingAdventure(fp, pkgId, run),
        },
      );

      expect(outcomeDiscard.status).toBe("error");
      expect(Object.keys(vaultDiscard.entities)).toHaveLength(0);
      expect(localStorage.getItem(PENDING)).toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();

      // Case 2: Tab B replaces PENDING_IMPORT_KEY with payload B mid-materialisation -> Tab A aborts, rolls back (0 entities), preserves B
      const envelopeB = sampleEnvelope("adv-replace-b");
      const rawB = JSON.stringify(envelopeB);
      localStorage.setItem(PENDING, raw);
      const vaultReplace = makeStatefulVault((count) => {
        if (count === 2) {
          localStorage.setItem(PENDING, rawB);
        }
      });
      const tabAReplace = new SeoImportService(
        vaultReplace as never,
        mockRegistryStore,
        storageApi,
        undefined,
        {},
        undefined,
        { tabId: "tab-a-replace" },
      );
      const prepReplace = await tabAReplace.checkAndHandlePendingImport();
      expect(prepReplace.status).toBe("needs_adventure_confirmation");
      if (prepReplace.status !== "needs_adventure_confirmation") return;

      const outcomeReplace = await runClaimedAdventureImport(
        prepReplace,
        { noteTitle: adventure.title, gmOnly: true, confirmedReuse: {} },
        {
          vaultStore: vaultReplace as never,
          executeClaimed: (fp, pkgId, run) =>
            tabAReplace.executeClaimedPendingAdventure(fp, pkgId, run),
        },
      );

      expect(outcomeReplace.status).toBe("error");
      expect(Object.keys(vaultReplace.entities)).toHaveLength(0);
      expect(localStorage.getItem(PENDING)).toBe(rawB);
      expect(localStorage.getItem(CLAIM)).toBeNull();

      // Case 3: Discarding before executeClaimedPendingAdventure starts refuses to run or write
      localStorage.setItem(PENDING, raw);
      const prepPreDiscard = await tabA.checkAndHandlePendingImport();
      expect(prepPreDiscard.status).toBe("needs_adventure_confirmation");
      if (prepPreDiscard.status !== "needs_adventure_confirmation") return;
      tabB.discardPendingImport();

      const preDiscardSpy = vi.fn();
      const preDiscardRes = await tabA.executeClaimedPendingAdventure(
        prepPreDiscard.fingerprint,
        envelope.packageId,
        preDiscardSpy,
      );
      expect(preDiscardRes.status).toBe("cancelled");
      expect(preDiscardSpy).not.toHaveBeenCalled();
    });

    it("continues to auto-import legacy Markdown ImportDraft payloads unchanged", async () => {
      localStorage.setItem(
        PENDING,
        JSON.stringify({
          type: "note",
          kind: "adventure",
          title: "Legacy Flat Adventure",
          content: "Plain markdown",
          labels: ["adventure"],
        }),
      );

      const res = await service.checkAndHandlePendingImport();
      expect(res).toMatchObject({
        status: "imported",
        rootTitle: "Legacy Flat Adventure",
      });
      expect(mockVaultStore.createEntity).toHaveBeenCalledOnce();
    });

    it("guards discardPendingImport by captured fingerprint and refuses unknown fingerprints", async () => {
      const envelopeA = sampleEnvelope("adv-cond-a");
      const envelopeB = sampleEnvelope("adv-cond-b");
      const rawA = JSON.stringify(envelopeA);
      const rawB = JSON.stringify(envelopeB);
      const choicesB = "__codex_pending_adventure_choices:adv-cond-b";

      localStorage.setItem(PENDING, rawA);
      const prepA = await service.checkAndHandlePendingImport();
      expect(prepA.status).toBe("needs_adventure_confirmation");
      if (prepA.status !== "needs_adventure_confirmation") return;

      // Tab B replaces PENDING_IMPORT_KEY with B and writes B's choices
      localStorage.setItem(PENDING, rawB);
      localStorage.setItem(choicesB, JSON.stringify({ noteTitle: "Keep B" }));

      const staleDiscard = service.discardPendingImport({
        fingerprint: prepA.fingerprint,
        choicesPackageId: envelopeA.packageId,
      });
      expect(staleDiscard).toMatchObject({ ok: false, stale: true });
      expect(localStorage.getItem(PENDING)).toBe(rawB);
      expect(localStorage.getItem(choicesB)).toBe(
        JSON.stringify({ noteTitle: "Keep B" }),
      );

      // Unknown fingerprint must return stale instead of deleting storage unconditionally
      const unknownDiscard = service.discardPendingImport({
        fingerprint: "f".repeat(64),
        choicesPackageId: "adv-cond-b",
      });
      expect(unknownDiscard).toMatchObject({ ok: false, stale: true });
      expect(localStorage.getItem(PENDING)).toBe(rawB);
      expect(localStorage.getItem(choicesB)).toBe(
        JSON.stringify({ noteTitle: "Keep B" }),
      );
    });

    it("completes legacy importDrafts cleanly when PENDING_IMPORT_KEY is replaced before consume", async () => {
      const draftA = {
        type: "note",
        title: "Legacy A",
        content: "Body A",
        labels: ["origin-a"],
      };
      const envelopeB = sampleEnvelope("adv-newer-b");
      const rawB = JSON.stringify(envelopeB);
      const choicesB = "__codex_pending_adventure_choices:adv-newer-b";
      localStorage.setItem(PENDING, JSON.stringify(draftA));

      mockVaultStore.createEntity = vi
        .fn()
        .mockImplementation(
          async (type: string, title: string, data: { labels: string[] }) => {
            const id = "legacy-a-1";
            mockVaultStore.entities[id] = {
              id,
              type,
              title,
              labels: [...data.labels],
              connections: [],
            };
            // Tab B overwrites PENDING_IMPORT_KEY and stages B's choices after A finishes creating
            localStorage.setItem(PENDING, rawB);
            localStorage.setItem(
              choicesB,
              JSON.stringify({ noteTitle: "Newer B" }),
            );
            return id;
          },
        );
      mockVaultStore.updateEntity = vi
        .fn()
        .mockImplementation(async (id: string, patch: { labels: string[] }) => {
          mockVaultStore.entities[id].labels = patch.labels;
          return true;
        });

      const res = await service.checkAndHandlePendingImport();

      expect(res).toMatchObject({
        status: "imported",
        rootId: "legacy-a-1",
        count: 1,
        rootTitle: "Legacy A",
      });
      expect(mockVaultStore.selectedEntityId).toBe("legacy-a-1");
      // Recovery markers on A and A's progress record are cleaned up
      expect(mockVaultStore.entities["legacy-a-1"].labels).toEqual([
        "origin-a",
      ]);
      expect(
        localStorage.getItem("__codex_pending_import_progress"),
      ).toBeNull();
      expect(localStorage.getItem(CLAIM)).toBeNull();
      // Newer payload B and B's choices remain completely intact
      expect(localStorage.getItem(PENDING)).toBe(rawB);
      expect(localStorage.getItem(choicesB)).toBe(
        JSON.stringify({ noteTitle: "Newer B" }),
      );
    });

    it("rolls back fallback note and defers selectedEntityId on non-stale consume failure so retry creates no duplicate", async () => {
      const envelope = createPendingAdventureEnvelope({
        packageId: "adv-fallback-rollback",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: { title: "Fallback Adventure" },
        fallbackDraft: {
          type: "note",
          kind: "adventure",
          title: "Fallback Adventure",
          content: "Single note content",
          labels: ["fallback"],
          status: "active",
        },
      });
      const raw = JSON.stringify(envelope);
      const storageMap = new Map<string, string>([[PENDING, raw]]);
      let failPendingRemove = true;
      const flakyStorage = {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storageMap.set(k, v);
        },
        removeItem: (k: string) => {
          if (failPendingRemove && k === PENDING) {
            throw new DOMException("blocked", "SecurityError");
          }
          storageMap.delete(k);
        },
      };
      const entities: Record<string, any> = {};
      let seq = 0;
      const fallbackVault = {
        isInitialized: true,
        activeVaultId: "v1",
        entities,
        get allEntities() {
          return Object.values(entities);
        },
        selectedEntityId: null as string | null,
        init: vi.fn().mockResolvedValue(undefined),
        switchVault: vi.fn().mockResolvedValue(undefined),
        createEntity: vi.fn(async (type: string, title: string, data: any) => {
          const id = `fb-${++seq}`;
          entities[id] = { id, type, title, ...data };
          return id;
        }),
        deleteInVault: vi.fn(async (_vaultId: string, ids: string[]) => {
          for (const id of ids) delete entities[id];
          return { failedIds: [], cancelledIds: [] };
        }),
        bulkDelete: vi.fn(async (ids: string[]) => {
          for (const id of ids) delete entities[id];
          return { failedIds: [], cancelledIds: [] };
        }),
      };
      const fallbackService = new SeoImportService(
        fallbackVault as never,
        mockRegistryStore,
        flakyStorage,
        undefined,
        {},
      );
      const prep = await fallbackService.checkAndHandlePendingImport();
      expect(prep.status).toBe("needs_adventure_confirmation");
      if (prep.status !== "needs_adventure_confirmation") return;

      const runnerDeps = {
        vaultStore: fallbackVault as never,
        executeClaimed: <T>(
          fp: string,
          pkgId: string,
          run: (
            assertOwned: () => boolean,
            signal?: AbortSignal,
            registerRollback?: (rollback: (value: T) => Promise<void>) => void,
          ) => Promise<T>,
        ) => fallbackService.executeClaimedPendingAdventure(fp, pkgId, run),
      };

      const failedOutcome = await runClaimedFallbackNoteSave(
        prep,
        envelope.fallbackDraft!,
        runnerDeps,
      );
      expect(failedOutcome.status).toBe("error");
      expect(Object.keys(entities)).toHaveLength(0);
      expect(fallbackVault.selectedEntityId).toBeNull();
      expect(storageMap.get(PENDING)).toBe(raw);

      failPendingRemove = false;
      const okOutcome = await runClaimedFallbackNoteSave(
        prep,
        envelope.fallbackDraft!,
        runnerDeps,
      );
      expect(okOutcome).toMatchObject({
        status: "ok",
        entityId: "fb-2",
        title: "Fallback Adventure",
      });
      expect(Object.keys(entities)).toEqual(["fb-2"]);
      expect(fallbackVault.selectedEntityId).toBe("fb-2");
      expect(storageMap.has(PENDING)).toBe(false);
    });

    it("preserves pre-existing adventure:<slug> label on a reused entity while stripping newly added labels on rollbackCreatedOutcome", async () => {
      const { buildPendingAdventurePlan } =
        await import("./pending-adventure-materialise");
      const generated = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      expect(generated.npcs.length).toBeGreaterThanOrEqual(2);
      const adventure = {
        ...generated,
        title: "The Tidewall Lanterns",
      };
      const envelope = createPendingAdventureEnvelope({
        packageId: "adv-rollback-label-preserve",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventure as unknown as Record<string, unknown>,
      });
      const baselinePlan = await buildPendingAdventurePlan(envelope, {
        existingEntities: [],
        choices: { noteTitle: adventure.title, gmOnly: true },
      });
      expect(baselinePlan.ok).toBe(true);
      if (!baselinePlan.ok) return;
      const adventureLabel = baselinePlan.plan.adventureLabel;
      expect(adventureLabel).toBe("adventure:the-tidewall-lanterns");

      const raw = JSON.stringify(envelope);
      localStorage.setItem(PENDING, raw);

      const npcAlreadyLabelled = adventure.npcs[0]!;
      const npcNeedsLabel = adventure.npcs[1]!;
      const entities: Record<string, any> = {
        "reused-prelabelled": {
          id: "reused-prelabelled",
          type: "character",
          title: npcAlreadyLabelled.name,
          labels: ["ally", adventureLabel],
          connections: [],
          adventureSource: {
            packageId: envelope.packageId,
            packageVersion: "1.0.0",
            packageHash: baselinePlan.plan.packageHash,
            sourceFormat: "one-shot/v1",
            sourceRole: "npc",
            sourceId: npcAlreadyLabelled.id,
            adventureLabel,
          },
        },
        "reused-newly-labelled": {
          id: "reused-newly-labelled",
          type: "character",
          title: npcNeedsLabel.name,
          labels: ["scout"],
          connections: [],
        },
      };
      let seq = 0;
      const statefulVault = {
        isInitialized: true,
        activeVaultId: "v1",
        entities,
        get allEntities() {
          return Object.values(this.entities);
        },
        selectedEntityId: null as string | null,
        init: vi.fn().mockResolvedValue(undefined),
        switchVault: vi.fn().mockResolvedValue(undefined),
        createEntity: vi.fn(async (type: string, title: string, data: any) => {
          const id = `created-${++seq}`;
          entities[id] = {
            id,
            type,
            title,
            labels: data?.labels ?? [],
            connections: [],
            ...data,
          };
          return id;
        }),
        updateEntity: vi.fn(async (id: string, patch: any) => {
          if (!entities[id]) return false;
          entities[id] = { ...entities[id], ...patch };
          return true;
        }),
        addConnection: vi.fn().mockResolvedValue(true),
        bulkDelete: vi.fn(async (ids: string[]) => {
          for (const id of ids) delete entities[id];
          return { failedIds: [], cancelledIds: [] };
        }),
        deleteInVault: vi.fn(async (_vaultId: string, ids: string[]) => {
          for (const id of ids) delete entities[id];
          return { failedIds: [], cancelledIds: [] };
        }),
      };

      const storageApi = {
        getItem: (k: string) => localStorage.getItem(k),
        setItem: (k: string, v: string) => localStorage.setItem(k, v),
        removeItem: (k: string) => localStorage.removeItem(k),
      };
      const tabA = new SeoImportService(
        statefulVault as never,
        mockRegistryStore,
        storageApi,
        undefined,
        {},
        undefined,
        { tabId: "tab-a-label" },
      );
      const tabB = new SeoImportService(
        mockVaultStore,
        mockRegistryStore,
        storageApi,
        undefined,
        {},
        undefined,
        { tabId: "tab-b-label" },
      );

      const prep = await tabA.checkAndHandlePendingImport();
      expect(prep.status).toBe("needs_adventure_confirmation");
      if (prep.status !== "needs_adventure_confirmation") return;

      let capturedOutcomeAddedLabels: unknown;
      const outcomeRes = await runClaimedAdventureImport(
        prep,
        {
          noteTitle: adventure.title,
          gmOnly: true,
          confirmedReuse: {
            [npcAlreadyLabelled.id]: "reused-prelabelled",
            [npcNeedsLabel.id]: "reused-newly-labelled",
          },
        },
        {
          vaultStore: statefulVault as never,
          executeClaimed: (fp, pkgId, run) =>
            tabA.executeClaimedPendingAdventure(
              fp,
              pkgId,
              async (assertOwned, signal, registerRollback) => {
                const outcome = await run(
                  assertOwned,
                  signal,
                  registerRollback,
                );
                capturedOutcomeAddedLabels = (
                  outcome as { addedLabels?: unknown }
                ).addedLabels;
                // Confirm the newly added label reached the second reused entity before cancellation
                expect(entities["reused-newly-labelled"].labels).toEqual([
                  "scout",
                  adventureLabel,
                ]);
                // Cancel after materialisePendingAdventure resolved so finalizeClaimedExecution
                // triggers rollbackCreatedOutcome(outcome) directly
                expect(tabB.discardPendingImport()).toEqual({ ok: true });
                return outcome;
              },
            ),
        },
      );

      expect(outcomeRes.status).toBe("error");
      expect(capturedOutcomeAddedLabels).toEqual([
        { entityId: "reused-newly-labelled", labels: [adventureLabel] },
      ]);
      expect(Object.keys(entities).sort()).toEqual([
        "reused-newly-labelled",
        "reused-prelabelled",
      ]);
      expect(entities["reused-prelabelled"].labels).toEqual([
        "ally",
        adventureLabel,
      ]);
      expect(entities["reused-newly-labelled"].labels).toEqual(["scout"]);
    });
  });
});
