import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadSnapshotAssets } from "./asset-upload";
import { makeRuntime } from "./test-helpers";

const credentials = { backupId: "backup", ownerCode: "owner" };
const asset = {
  assetId: "a/b.png",
  bytes: new Uint8Array([1, 2]),
  mimeType: "",
};

const busy = {
  ok: false,
  status: 503,
  body: { error: { message: "Try again shortly." } },
};
const several = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    ...asset,
    assetId: `${index}`,
  }));

afterEach(() => vi.useRealTimers());

describe("asset uploads", () => {
  it("encodes asset ids and sends raw bytes, authentication, MIME fallback and signal", async () => {
    const { runtime, calls } = makeRuntime();
    const signal = new AbortController().signal;
    expect(
      await uploadSnapshotAssets(runtime, credentials, [asset], undefined, {
        skip: new Set(),
        signal,
      }),
    ).toEqual({ ok: true, value: null });
    expect(calls).toEqual([
      {
        url: "https://worker.test/api/cloud-backup/backup/assets/a%2Fb.png",
        init: {
          method: "PUT",
          headers: {
            Authorization: "Bearer owner",
            "Content-Type": "application/octet-stream",
          },
          body: asset.bytes,
          signal,
        },
      },
    ]);
  });

  it("neither uploads nor counts skipped assets", async () => {
    const { runtime, calls } = makeRuntime();
    const progress = vi.fn();
    await uploadSnapshotAssets(runtime, credentials, [asset], progress, {
      skip: new Set([asset.assetId]),
    });
    expect(calls).toEqual([]);
    expect(progress).not.toHaveBeenCalled();

    await uploadSnapshotAssets(runtime, credentials, several(3), progress, {
      skip: new Set(["0", "2"]),
    });
    expect(calls).toHaveLength(1);
    expect(progress.mock.calls).toEqual([
      [{ uploaded: 0, total: 1 }],
      [{ uploaded: 1, total: 1 }],
    ]);
  });

  it("sends one PUT at a time, as the worker takes only one per backup", async () => {
    const { runtime } = makeRuntime();
    let active = 0;
    let peak = 0;
    runtime.fetch = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active--;
      return {
        ok: true,
        status: 200,
        json: async () => ({}),
        arrayBuffer: async () => new ArrayBuffer(0),
      };
    });
    const assets = several(5);
    expect(await uploadSnapshotAssets(runtime, credentials, assets)).toEqual({
      ok: true,
      value: null,
    });
    expect(peak).toBe(1);
    expect(runtime.fetch).toHaveBeenCalledTimes(assets.length);
  });

  it("stops at the first refused file without asking again", async () => {
    const { runtime, calls } = makeRuntime([
      { ok: false, status: 413, body: { error: { message: "Too large" } } },
    ]);
    const onProgress = vi.fn();
    expect(
      await uploadSnapshotAssets(runtime, credentials, several(3), onProgress),
    ).toEqual({ ok: false, error: "Too large", status: 413 });
    expect(calls).toHaveLength(1);
    expect(onProgress).toHaveBeenCalledExactlyOnceWith({
      uploaded: 0,
      total: 3,
    });
  });

  it("asks again when the backup is busy, then goes on", async () => {
    vi.useFakeTimers();
    const { runtime, calls } = makeRuntime([busy, busy]);
    const upload = uploadSnapshotAssets(runtime, credentials, several(2));
    await vi.runAllTimersAsync();
    expect(await upload).toEqual({ ok: true, value: null });
    expect(calls.map((call) => call.url.split("/").at(-1))).toEqual([
      "0",
      "0",
      "0",
      "1",
    ]);
  });

  it("gives up with the reason when the backup stays busy", async () => {
    vi.useFakeTimers();
    const { runtime, calls } = makeRuntime(Array(10).fill(busy));
    const upload = uploadSnapshotAssets(runtime, credentials, several(2));
    await vi.runAllTimersAsync();
    expect(await upload).toEqual({
      ok: false,
      error: "Try again shortly.",
      status: 503,
    });
    expect(calls).toHaveLength(5);
  });

  it("stops waiting for a busy backup when cancelled", async () => {
    vi.useFakeTimers();
    const { runtime, calls } = makeRuntime([busy]);
    const controller = new AbortController();
    const upload = uploadSnapshotAssets(
      runtime,
      credentials,
      [asset],
      undefined,
      { skip: new Set(), signal: controller.signal },
    );
    const settled = expect(upload).rejects.toMatchObject({
      name: "AbortError",
    });
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await settled;
    expect(calls).toHaveLength(1);
  });

  it("does not start PUTs when already cancelled", async () => {
    const { runtime, calls } = makeRuntime();
    const controller = new AbortController();
    controller.abort();
    await expect(
      uploadSnapshotAssets(runtime, credentials, [asset], undefined, {
        skip: new Set(),
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toEqual([]);
  });

  it("propagates transport failures", async () => {
    const { runtime } = makeRuntime();
    runtime.fetch = vi.fn().mockRejectedValue(new Error("Offline"));
    await expect(
      uploadSnapshotAssets(runtime, credentials, [asset]),
    ).rejects.toThrow("Offline");
  });
});
