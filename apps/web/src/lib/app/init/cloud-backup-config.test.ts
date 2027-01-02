import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudBackupDeps } from "#lib/stores/cloud-backup-types.js";
import {
  configureCloudBackup,
  ensureAdventureBackupChangeListener,
} from "./cloud-backup-config";
import { createAssetIds } from "#lib/services/asset-ids.js";

const mocks = vi.hoisted(() => ({
  configure: vi.fn<(deps: CloudBackupDeps) => void>(),
  storage: {},
  vault: {
    vaultName: "World",
    activeVaultId: "vault-1" as string | null,
    entities: { "entity-1": { id: "entity-1", image: "images/art.png" } } as
      | Record<string, unknown>
      | undefined,
    isContentLoaded: vi.fn(),
    readFullEntity: vi.fn(),
    resolveImageUrl: vi.fn(),
    getSpecificVaultHandle: vi.fn(),
  },
  maps: { allMaps: [{ id: "map-1" }] as unknown[] | undefined },
  canvases: { allCanvases: [{ id: "canvas-1" }] as unknown[] | undefined },
  getAllFromIndex: vi.fn(),
  listWhole: vi.fn(),
  getSetting: vi.fn(),
  buildPayload: vi.fn(),
  buildDelta: vi.fn(),
  collectAssetPaths: vi.fn(),
  restore: { importAsset: vi.fn() },
  fetch: vi.fn(),
  readAdventures: vi.fn(),
  setChangeListener: vi.fn(),
  recordLocalChange: vi.fn(),
}));
vi.mock("#lib/services/adventure/adventure-session-repository.js", () => ({
  adventureSessionRepository: {
    readAllForBackup: mocks.readAdventures,
    setChangeListener: mocks.setChangeListener,
    setRootResolver: vi.fn(),
  },
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: mocks.vault }));
vi.mock("#lib/stores/map-registry.svelte.js", () => ({
  mapRegistry: mocks.maps,
}));
vi.mock("#lib/stores/canvas-registry.svelte.js", () => ({
  canvasRegistry: mocks.canvases,
}));
vi.mock("#lib/stores/cloud-backup.svelte.js", () => ({
  cloudBackupStore: {
    configure: mocks.configure,
    recordLocalChange: mocks.recordLocalChange,
  },
  cloudBackupBrowserStorage: () => mocks.storage,
}));
vi.mock("#lib/stores/cloud-backup-base.js", () => ({
  CloudBackupBaseStore: class {
    listWhole = mocks.listWhole;
  },
}));
vi.mock("#lib/stores/cloud-backup-dirty.js", () => ({
  CloudBackupDirtyStore: class {},
}));
vi.mock("#lib/utils/idb.js", () => ({
  getDB: async () => ({
    getAllFromIndex: mocks.getAllFromIndex,
    get: mocks.getSetting,
  }),
}));
vi.mock("../../config/oracle-proxy", () => ({
  resolveOracleProxyUrl: () => "https://worker.test",
}));
vi.mock("#lib/services/cloud-backup-payload.js", () => ({
  buildCloudBackupPayload: mocks.buildPayload,
  buildCloudBackupDelta: mocks.buildDelta,
  collectAssetPaths: mocks.collectAssetPaths,
  isLocalAssetPath: () => true,
}));
vi.mock("./cloud-backup-restore", () => ({
  createCloudBackupRestore: () => mocks.restore,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getAllFromIndex.mockResolvedValue([]);
  mocks.listWhole.mockResolvedValue({});
  mocks.collectAssetPaths.mockReturnValue([]);
  mocks.vault.vaultName = "World";
  mocks.vault.activeVaultId = "vault-1";
  mocks.vault.entities = {
    "entity-1": { id: "entity-1", image: "images/art.png" },
  };
  mocks.maps.allMaps = [{ id: "map-1" }];
  mocks.canvases.allCanvases = [{ id: "canvas-1" }];
});

function configured() {
  configureCloudBackup();
  return mocks.configure.mock.calls[0][0];
}

describe("cloud backup configuration", () => {
  it("keeps the consent scope wired even when the artwork UI is disabled", () => {
    const deps = configured();
    expect(deps.artworkScope).toBeDefined();
    expect(deps.artworkConsent).toBeDefined();
    expect(mocks.setChangeListener).not.toHaveBeenCalled();
  });
  it("does not request adventure documents unless the upload scope has consent", async () => {
    mocks.buildPayload.mockResolvedValue({ snapshot: true });
    const deps = configured();
    await deps.buildPayload("vault-1", undefined, { includeAdventures: false });
    expect(
      mocks.buildPayload.mock.calls[0][2].adventureInclusion,
    ).toBeUndefined();
    expect(mocks.readAdventures).not.toHaveBeenCalled();
    mocks.getSetting.mockResolvedValue({
      enabled: true,
      remoteRemovalPending: false,
    });
    await deps.buildPayload("vault-1", undefined, { includeAdventures: true });
    const inclusion = mocks.buildPayload.mock.calls[1][2].adventureInclusion;
    expect(inclusion.consented).toBe(true);
    await inclusion.readAdventures();
    expect(mocks.readAdventures).toHaveBeenCalledWith("vault-1", undefined);
    expect(mocks.setChangeListener).toHaveBeenCalledOnce();
  });
  it("rejects an inclusion request without stored consent before reading adventures", async () => {
    mocks.getSetting.mockResolvedValue(undefined);
    const deps = configured();
    await expect(
      deps.buildPayload("vault-1", undefined, { includeAdventures: true }),
    ).rejects.toThrow();
    expect(mocks.readAdventures).not.toHaveBeenCalled();
  });
  it("tracks the first Adventure edit after persisted consent is restored", async () => {
    mocks.getSetting.mockResolvedValue({
      enabled: true,
      remoteRemovalPending: false,
    });
    await ensureAdventureBackupChangeListener("vault-1");
    expect(mocks.setChangeListener).toHaveBeenCalledOnce();

    await mocks.setChangeListener.mock.calls[0][0]("vault-1");

    expect(mocks.recordLocalChange).toHaveBeenCalledWith("vault-1");
    expect(mocks.readAdventures).not.toHaveBeenCalled();
  });
  it("refuses expanded payloads for a Vault that is no longer active", async () => {
    const deps = configured();
    await expect(
      deps.buildPayload("other-vault", undefined, { includeAdventures: true }),
    ).rejects.toThrow();
    expect(mocks.readAdventures).not.toHaveBeenCalled();
  });
  it("wires the worker endpoint, storage, restore and lazy fetch adapter", async () => {
    const deps = configured();
    expect(deps.runtime.baseUrl).toBe("https://worker.test");
    expect(deps.runtime.storage).toBe(mocks.storage);
    expect(deps.restore).toBe(mocks.restore);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response());
    try {
      await deps.runtime.fetch!("https://worker.test/request", {
        method: "POST",
      });
      expect(fetchSpy).toHaveBeenCalledWith("https://worker.test/request", {
        method: "POST",
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("reads persisted journals for the requested vault and sorts the snapshot newest first", async () => {
    const older = { id: "old", startedAt: 1 };
    const newer = { id: "new", startedAt: 2 };
    mocks.getAllFromIndex.mockResolvedValue([older, newer]);
    mocks.buildPayload.mockResolvedValue({ snapshot: true });
    const deps = configured();
    const signal = new AbortController().signal;
    expect(await deps.buildPayload("requested-vault", signal)).toEqual({
      snapshot: true,
    });
    expect(mocks.getAllFromIndex).toHaveBeenCalledWith(
      "session_journals",
      "by-vault",
      "requested-vault",
    );
    expect(mocks.buildPayload).toHaveBeenCalledWith(
      "World",
      Object.values(mocks.vault.entities!),
      expect.objectContaining({ signal }),
      {
        maps: mocks.maps.allMaps,
        canvases: mocks.canvases.allCanvases,
        sessionJournals: [newer, older],
      },
    );
    const options = mocks.buildPayload.mock.calls[0][2];
    options.hydrateEntities.isContentLoaded("entity-1");
    options.hydrateEntities.readFullEntity("entity-1");
    options.resolveImageUrl("images/art.png");
    expect(mocks.vault.isContentLoaded).toHaveBeenCalledWith("entity-1");
    expect(mocks.vault.readFullEntity).toHaveBeenCalledWith("entity-1");
    expect(mocks.vault.resolveImageUrl).toHaveBeenCalledWith("images/art.png");
  });

  it("propagates journal read failures rather than making a partial snapshot", async () => {
    mocks.getAllFromIndex.mockRejectedValue(new Error("journal read failed"));
    await expect(configured().buildPayload("vault-1")).rejects.toThrow(
      "journal read failed",
    );
    expect(mocks.buildPayload).not.toHaveBeenCalled();
  });

  it("builds deltas from current entities, references, hydration and cancellation", async () => {
    mocks.collectAssetPaths.mockReturnValue(["images/art.png"]);
    mocks.buildDelta.mockResolvedValue(null);
    const deps = configured();
    const uploaded = new Set<string>();
    const signal = new AbortController().signal;
    const changes = [
      {
        kind: "entity" as const,
        id: "entity-1",
        vaultId: "vault-1",
        version: "v1",
        deleted: false,
      },
    ];
    const prepare = vi.fn();
    mocks.listWhole.mockImplementation(async (_vaultId, kind) =>
      kind === "map" ? { "map-1": { id: "map-1" } } : {},
    );
    expect(
      await deps.buildDelta!("vault-1", changes, uploaded, signal, prepare),
    ).toBeNull();
    expect(mocks.buildDelta).toHaveBeenCalledWith(
      "World",
      changes,
      expect.objectContaining({
        uploadedAssetIds: uploaded,
        signal,
        referencedAssetIds: ["images_art.png"],
      }),
      {
        maps: mocks.maps.allMaps,
        canvases: mocks.canvases.allCanvases,
        mapBases: { "map-1": { id: "map-1" } },
        canvasBases: {},
        prepareMapAssets: prepare,
      },
    );
    const options = mocks.buildDelta.mock.calls[0][2];
    expect(options.getEntity("entity-1")).toBe(
      mocks.vault.entities!["entity-1"],
    );
    expect(options.getEntity("missing")).toBeUndefined();
    options.hydrateEntities.readFullEntity("entity-1");
    expect(mocks.vault.readFullEntity).toHaveBeenCalledWith("entity-1");
    expect(mocks.getAllFromIndex).not.toHaveBeenCalled();
  });

  it("pulls a file whose name clashes by its own id, and falls back to the shared one (#6602)", async () => {
    const paths = ["images/my_map.png", "images/my map.png"];
    const assetIdOf = createAssetIds(paths);
    const own = assetIdOf(paths[1]!);
    const entities = paths.map((image, i) => ({ id: `e${i}`, image }));
    const pull = async (stored: Record<string, string>) => {
      mocks.restore.importAsset.mockClear();
      const hashes = await configured().remote!.ensureAssets(
        "vault-1",
        entities,
        async (id) =>
          id in stored ? new TextEncoder().encode(stored[id]) : null,
      );
      return {
        ids: Object.keys(hashes).sort(),
        files: mocks.restore.importAsset.mock.calls.map(([path, bytes]) => [
          path,
          new TextDecoder().decode(bytes),
        ]),
      };
    };

    expect(await pull({ "images_my_map.png": "A", [own]: "B" })).toEqual({
      ids: ["images_my_map.png", own].sort(),
      files: [
        [paths[0], "A"],
        [paths[1], "B"],
      ],
    });
    // A backup made before this change only has the shared id.
    expect((await pull({ "images_my_map.png": "A" })).files).toEqual([
      [paths[0], "A"],
      [paths[1], "A"],
    ]);
  });

  it("lists local loading state and reads the active vault at call time", () => {
    mocks.vault.isContentLoaded.mockReturnValue(false);
    const deps = configured();
    expect(deps.listLocalEntities!()).toEqual([
      {
        id: "entity-1",
        loaded: false,
        entity: mocks.vault.entities!["entity-1"],
      },
    ]);
    mocks.vault.activeVaultId = "vault-2";
    expect(deps.activeVaultId()).toBe("vault-2");
    mocks.vault.activeVaultId = null;
    expect(deps.activeVaultId()).toBeNull();
  });

  it("supports an empty vault and missing registries", async () => {
    mocks.vault.vaultName = "";
    mocks.vault.entities = undefined;
    mocks.maps.allMaps = undefined;
    mocks.canvases.allCanvases = undefined;
    const deps = configured();
    await deps.buildPayload("empty");
    expect(mocks.buildPayload).toHaveBeenCalledWith(
      "Vault",
      [],
      expect.any(Object),
      { maps: [], canvases: [], sessionJournals: [] },
    );
    const prepare = vi.fn();
    await deps.buildDelta!(
      "empty",
      [],
      new Set(),
      new AbortController().signal,
      prepare,
    );
    expect(mocks.buildDelta).toHaveBeenCalledWith(
      "Vault",
      [],
      expect.any(Object),
      {
        maps: [],
        canvases: [],
        mapBases: {},
        canvasBases: {},
        prepareMapAssets: prepare,
      },
    );
    expect(deps.listLocalEntities!()).toEqual([]);
  });

  it("logs stage timings with optional counts and bytes only", () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
    try {
      const deps = configured();
      deps.timing!({ stage: "hydrate", durationMs: 1.25 });
      deps.timing!({ stage: "hydrate", durationMs: 2, count: 0, bytes: 12 });
      expect(debug).toHaveBeenNthCalledWith(1, "[CloudBackup:hydrate] 1.3ms");
      expect(debug).toHaveBeenNthCalledWith(
        2,
        "[CloudBackup:hydrate] 2.0ms count=0 bytes=12",
      );
    } finally {
      debug.mockRestore();
    }
  });

  it("configures withPendingChangesLock to require cross-context Web Locks", async () => {
    const withPendingLock = vi.fn(
      async (_vaultId: string, work: () => Promise<string>) => work(),
    );
    vi.doMock("#lib/stores/chat-bridge-changes.svelte.js", () => ({
      chatBridgeChanges: { withPendingLock },
    }));
    try {
      const deps = configured();
      const result = await deps.withPendingChangesLock!(
        "vault-1",
        async () => "ok",
      );
      expect(result).toBe("ok");
      expect(withPendingLock).toHaveBeenCalledWith(
        "vault-1",
        expect.any(Function),
        { requireCrossContext: true },
      );
    } finally {
      vi.doUnmock("#lib/stores/chat-bridge-changes.svelte.js");
    }
  });
});
