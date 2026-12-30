import { describe, expect, it } from "vitest";
import { uploadSnapshotAssets } from "@codex/cloud-backup-sync";
import { handleCloudBackupAssetUpload } from "../../../../workers/oracle-proxy/src/cloud-backup-assets";
import {
  acquireBackupMutationLock,
  getAssetKey,
} from "../../../../workers/oracle-proxy/src/cloud-backup-storage";
import { createBackupFixture } from "../../../../workers/oracle-proxy/src/__tests__/cloud-backup-fixtures";

async function setup() {
  const { env, backupId, ownerCode } = await createBackupFixture();
  const statuses: number[] = [];
  // Real storage takes time to answer, which is when uploads overlap.
  for (const name of ["head", "get", "put", "list"] as const) {
    const real = (env.BUCKET as any)[name].bind(env.BUCKET);
    (env.BUCKET as any)[name] = async (...args: unknown[]) => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return real(...args);
    };
  }
  const runtime = {
    baseUrl: "https://example.test",
    fetch: async (url: string, init: RequestInit) => {
      const assetId = decodeURIComponent(url.split("/assets/")[1]);
      const response = await handleCloudBackupAssetUpload(
        new Request(url, init),
        env,
        backupId,
        assetId,
      );
      statuses.push(response.status);
      return response;
    },
  } as any;
  return { env, record: { backupId, ownerCode }, runtime, statuses };
}

const files = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    assetId: `images_${i}.webp`,
    bytes: new Uint8Array([i, 1, 2]),
    mimeType: "image/webp",
  }));

describe("cloud backup media upload against the real worker", () => {
  it.each([1, 2, 20])("stores %i new files in one save", async (count) => {
    const { env, runtime, record, statuses } = await setup();
    const out = await uploadSnapshotAssets(runtime, record, files(count));
    expect(out).toEqual({ ok: true, value: null });
    // No file was refused along the way, and each one is really stored.
    expect(statuses).toEqual(Array(count).fill(200));
    for (const { assetId } of files(count)) {
      expect(
        await env.BUCKET.head(getAssetKey(record.backupId, assetId)),
      ).not.toBeNull();
    }
  });

  it("waits for another writer instead of failing the save", async () => {
    const { env, runtime, record, statuses } = await setup();
    const release = await acquireBackupMutationLock(env, record.backupId);
    setTimeout(() => void release!(), 50);
    expect(await uploadSnapshotAssets(runtime, record, files(1))).toEqual({
      ok: true,
      value: null,
    });
    expect(statuses).toEqual([503, 200]);
  });
});
