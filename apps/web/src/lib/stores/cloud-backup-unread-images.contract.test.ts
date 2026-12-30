/**
 * A full save against the real worker: files this device cannot read must keep
 * the copy the backup already holds. The worker deletes whatever a save leaves
 * out, so only the two together show whether a copy survives.
 */
import { describe, expect, it, vi } from "vitest";
import {
  createMemoryStorage,
  enableCloudBackup,
  fetchCloudBackupAsset,
  getLocalCloudBackupRecord,
  restoreVaultFromCloudBackup,
  type CloudBackupRuntime,
} from "@codex/cloud-backup-sync";
import {
  handleCommitCloudBackup,
  handleEnableCloudBackup,
  handleGetCloudBackupBundle,
} from "../../../../workers/oracle-proxy/src/cloud-backup";
import {
  handleCloudBackupAssetUpload,
  handleGetCloudBackupAsset,
} from "../../../../workers/oracle-proxy/src/cloud-backup-assets";
import { handleCloudBackupDelta } from "../../../../workers/oracle-proxy/src/cloud-backup-delta";
import { Bucket } from "../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import {
  buildCloudBackupDelta,
  buildCloudBackupPayload,
} from "#lib/services/cloud-backup-payload.js";
import { CloudBackupUploads } from "./cloud-backup-uploads";
import type { CloudBackupDeps } from "./cloud-backup-types";

const PORTRAIT = "images/mira.webp";
const MAP = "maps/fens.webp";
const FOG = "maps/fens_mask.png";

async function setup() {
  const env = { BUCKET: new Bucket() } as any;
  /** Set to make the backup unable to say what it holds. */
  const offline = { bundle: false };
  const runtime = {
    baseUrl: "https://worker.test",
    storage: createMemoryStorage(),
    fetch: async (url: string, init?: RequestInit) => {
      const request = new Request(url, init);
      const [, , id, action, assetId] = new URL(url).pathname
        .split("/")
        .filter(Boolean);
      if (id === "enable") return handleEnableCloudBackup(request, env);
      if (action === "commit") return handleCommitCloudBackup(request, env, id);
      if (action === "delta") return handleCloudBackupDelta(request, env, id);
      if (action === "bundle" && offline.bundle)
        return new Response("{}", { status: 503 });
      if (action === "bundle")
        return handleGetCloudBackupBundle(request, env, id);
      const name = decodeURIComponent(assetId);
      if (init?.method === "PUT")
        return handleCloudBackupAssetUpload(request, env, id, name);
      return handleGetCloudBackupAsset(request, env, id, name);
    },
  } as unknown as CloudBackupRuntime;

  const files = new Map([
    [PORTRAIT, new Uint8Array([1, 1])],
    [MAP, new Uint8Array([2, 2])],
  ]);
  /** Files that exist but cannot be read. */
  const broken = new Set<string>();
  const local = {
    entities: [{ id: "e1", title: "Mira", image: PORTRAIT }] as unknown[],
    maps: [
      {
        id: "m1",
        name: "Fens",
        assetPath: MAP,
        fogOfWar: { maskPath: FOG },
        pins: [] as string[],
      },
    ],
  };
  const state = {
    lastPushedAt: null as string | null,
    skippedAssets: [] as string[],
    keptAssets: [] as string[],
    skippedEntities: [] as string[],
    uploadProgress: null,
  };
  const isMissing = async (path: string) =>
    !files.has(path) && !broken.has(path);
  const deps = {
    runtime,
    dirty: {
      snapshot: async () => [{ kind: "maps", id: "m1", deleted: false }],
      clearSent: async () => {},
    },
    readLocalFile: async (_vaultId: string, path: string) =>
      files.has(path)
        ? { bytes: files.get(path)!, mimeType: "image/webp" }
        : null,
    isLocalFileMissing: async (_vaultId: string, path: string) =>
      isMissing(path),
    buildDelta: (
      _vaultId: string,
      rows: any,
      uploadedAssetIds: ReadonlySet<string>,
      signal: AbortSignal,
      prepareMapAssets: any,
    ) =>
      buildCloudBackupDelta(
        "Vault",
        rows,
        {
          getEntity: () => undefined,
          hydrateEntities: {
            isContentLoaded: () => true,
            readFullEntity: async () => null,
          },
          uploadedAssetIds,
          referencedAssetIds: ["images_mira.webp"],
          signal,
        },
        { maps: local.maps, prepareMapAssets },
      ),
    activeVaultId: () => "v",
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    buildPayload: () =>
      buildCloudBackupPayload(
        "Vault",
        local.entities,
        {
          resolveImageUrl: async (path) => (files.has(path) ? path : ""),
          isFileMissing: isMissing,
          fetch: (async (path: string) =>
            new Response(files.get(path)!, {
              headers: { "Content-Type": "image/webp" },
            })) as unknown as typeof fetch,
        },
        { maps: local.maps },
      ),
  } as unknown as CloudBackupDeps;
  await enableCloudBackup(runtime, "v", { vaultTitle: "Vault", bundle: {} });
  const uploads = new CloudBackupUploads(state, () => deps);
  const record = (await getLocalCloudBackupRecord(runtime, "v"))!;

  /** What a restore on another device would get: path to first byte. */
  const restored = async () => {
    const backup = await restoreVaultFromCloudBackup(runtime, record);
    if (!backup.ok) throw new Error(backup.error);
    const listed = (backup.value.bundle as any).assetManifest as {
      assetId: string;
      path: string;
    }[];
    const out: Record<string, number | null> = {};
    for (const { assetId, path } of listed) {
      const file = await fetchCloudBackupAsset(runtime, record, assetId);
      out[path] = file.ok ? file.value[0] : null;
    }
    return out;
  };
  const save = () => uploads.pushSnapshot("v", { guarded: false });
  /** An automatic save: only the changed map goes up. */
  const autoSave = () => uploads.pushSnapshot("v", { guarded: true });
  const savedPins = async () => {
    const backup = await restoreVaultFromCloudBackup(runtime, record);
    if (!backup.ok) throw new Error(backup.error);
    return (backup.value.bundle as any).maps[0].pins as string[];
  };
  return {
    files,
    broken,
    offline,
    local,
    state,
    uploads,
    restored,
    save,
    autoSave,
    savedPins,
  };
}

describe("a full save with images this device cannot read", () => {
  it("keeps the backup's copies, on every later save too", async () => {
    const { files, state, restored, save } = await setup();
    expect(await save()).toEqual({ ok: true });
    expect(await restored()).toEqual({ [PORTRAIT]: 1, [MAP]: 2 });

    files.clear();
    for (let i = 0; i < 2; i++) {
      expect(await save()).toEqual({ ok: true });
      expect(await restored()).toEqual({ [PORTRAIT]: 1, [MAP]: 2 });
      expect(state.keptAssets.sort()).toEqual([PORTRAIT, MAP].sort());
    }
  });

  it("sends the image again once it can be read", async () => {
    const { files, state, uploads, restored, save } = await setup();
    await save();
    files.delete(PORTRAIT);
    uploads.media.hashes = {};
    await save();
    files.set(PORTRAIT, new Uint8Array([9, 9]));
    await save();
    expect(await restored()).toEqual({ [PORTRAIT]: 9, [MAP]: 2 });
    expect(state.skippedAssets).toEqual([]);
    expect(state.keptAssets).toEqual([]);
  });

  it("does not claim a copy the backup never had", async () => {
    const { files, state, restored, save } = await setup();
    files.delete(PORTRAIT);
    expect(await save()).toEqual({ ok: true });
    expect(state.skippedAssets).toEqual([PORTRAIT]);
    expect(state.keptAssets).toEqual([]);
    expect(await restored()).toEqual({ [MAP]: 2 });
  });

  it("still removes an image nothing refers to any more", async () => {
    const { files, local, restored, save } = await setup();
    await save();
    files.clear();
    local.entities = [{ id: "e1", title: "Mira" }];
    await save();
    expect(await restored()).toEqual({ [MAP]: 2 });
  });
});

describe("the fog of a map", () => {
  it("is not reported while it was never changed", async () => {
    const { state, restored, save } = await setup();
    expect(await save()).toEqual({ ok: true });
    expect(state.skippedAssets).toEqual([]);
    expect(await restored()).toEqual({ [PORTRAIT]: 1, [MAP]: 2 });
  });

  it("does not hold back automatic saves while it was never changed", async () => {
    const { local, restored, save, autoSave, savedPins } = await setup();
    await save();
    local.maps[0].pins = ["inn"];
    expect(await autoSave()).toEqual({ ok: true });
    expect(await savedPins()).toEqual(["inn"]);
    expect(await restored()).toEqual({ [PORTRAIT]: 1, [MAP]: 2 });
  });

  it("is reported when its file is there but cannot be read", async () => {
    const { broken, state, save } = await setup();
    broken.add(FOG);
    await save();
    expect(state.skippedAssets).toEqual([FOG]);
    expect(state.keptAssets).toEqual([]);
  });

  it("keeps the backup's copy when it is gone from this device", async () => {
    const { files, local, state, restored, save, autoSave, uploads } =
      await setup();
    files.set(FOG, new Uint8Array([3, 3]));
    await save();
    files.delete(FOG);
    const everything = { [PORTRAIT]: 1, [MAP]: 2, [FOG]: 3 };

    local.maps[0].pins = ["inn"];
    await autoSave();
    expect(await restored()).toEqual(everything);

    // Also when this device no longer knows what the backup holds.
    uploads.media.reset("v");
    await autoSave();
    expect(await restored()).toEqual(everything);

    await save();
    expect(state.skippedAssets).toEqual([FOG]);
    expect(state.keptAssets).toEqual([FOG]);
    expect(await restored()).toEqual(everything);
  });

  it("keeps the backup's copy after a save that could not hash its files", async () => {
    const { files, local, uploads, restored, save, autoSave } = await setup();
    files.set(FOG, new Uint8Array([3, 3]));
    vi.spyOn(uploads.media, "planUploads").mockResolvedValue({
      skipAssetUploadIds: [],
      freshHashes: {},
    });
    await save();
    files.delete(FOG);
    local.maps[0].pins = ["inn"];
    await autoSave();
    expect(await restored()).toEqual({ [PORTRAIT]: 1, [MAP]: 2, [FOG]: 3 });
  });

  it("still sends a map with unchanged fog when the local list was lost", async () => {
    const { local, uploads, save, autoSave, savedPins } = await setup();
    await save();
    uploads.media.reset("v");
    local.maps[0].pins = ["inn"];
    await autoSave();
    expect(await savedPins()).toEqual(["inn"]);
  });

  it("holds the map back when the backup cannot be asked", async () => {
    const { local, uploads, save, autoSave, savedPins, offline } =
      await setup();
    await save();
    uploads.media.reset("v");
    local.maps[0].pins = ["inn"];
    offline.bundle = true;
    await autoSave();
    offline.bundle = false;
    expect(await savedPins()).toEqual([]);
  });
});
