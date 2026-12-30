/**
 * A full save against the real worker: files this device cannot read must keep
 * the copy the backup already holds. The worker deletes whatever a save leaves
 * out, so only the two together show whether a copy survives.
 */
import { describe, expect, it } from "vitest";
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
import { Bucket } from "../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";
import { buildCloudBackupPayload } from "#lib/services/cloud-backup-payload.js";
import { CloudBackupUploads } from "./cloud-backup-uploads";
import type { CloudBackupDeps } from "./cloud-backup-types";

const PORTRAIT = "images/mira.webp";
const MAP = "maps/fens.webp";

async function setup() {
  const env = { BUCKET: new Bucket() } as any;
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
  const local = {
    entities: [{ id: "e1", title: "Mira", image: PORTRAIT }] as unknown[],
    maps: [{ id: "m1", name: "Fens", assetPath: MAP }] as unknown[],
  };
  const state = {
    lastPushedAt: null,
    skippedAssets: [] as string[],
    keptAssets: [] as string[],
    skippedEntities: [] as string[],
    uploadProgress: null,
  };
  const deps = {
    runtime,
    activeVaultId: () => "v",
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    buildPayload: () =>
      buildCloudBackupPayload(
        "Vault",
        local.entities,
        {
          resolveImageUrl: async (path) => (files.has(path) ? path : ""),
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
  return { files, local, state, uploads, restored, save };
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
