import { describe, expect, it, vi } from "vitest";
import { PUBLISH_LIMITS } from "../../../../../packages/schema/src/publishing";
import { exceedsAssetQuota } from "../publish-asset-quota";

describe("published asset quotas", () => {
  it("counts all pages and treats missing object sizes as zero", async () => {
    const bucket = {
      head: vi.fn().mockResolvedValue(null),
      list: vi
        .fn()
        .mockResolvedValueOnce({
          objects: [{ size: 2 }, {}],
          truncated: true,
          cursor: "next",
        })
        .mockResolvedValueOnce({ objects: [{ size: 3 }], truncated: false }),
    };
    expect(await exceedsAssetQuota(bucket, "world", "image", 5)).toBe(false);
    expect(bucket.head).toHaveBeenCalledWith("published/world/assets/image");
    expect(bucket.list.mock.calls).toEqual([
      [{ prefix: "published/world/assets/", cursor: undefined }],
      [{ prefix: "published/world/assets/", cursor: "next" }],
    ]);
  });

  it.each([
    [null, true],
    [{ size: 3 }, false],
  ])(
    "only allows replacement at the asset count limit",
    async (existing, exceeded) => {
      const bucket = {
        head: vi.fn().mockResolvedValue(existing),
        list: vi.fn().mockResolvedValue({
          objects: Array.from({ length: PUBLISH_LIMITS.maxAssets }, () => ({
            size: 3,
          })),
          truncated: false,
        }),
      };
      expect(await exceedsAssetQuota(bucket, "world", "image", 5)).toBe(
        exceeded,
      );
    },
  );

  it.each([
    [PUBLISH_LIMITS.maxSnapshotAssetBytes - 5, null, false],
    [PUBLISH_LIMITS.maxSnapshotAssetBytes - 4, null, true],
    [PUBLISH_LIMITS.maxSnapshotAssetBytes, { size: 5 }, false],
    [PUBLISH_LIMITS.maxSnapshotAssetBytes, {}, true],
    [PUBLISH_LIMITS.maxSnapshotAssetBytes, { size: "5" }, true],
  ])(
    "applies total byte limits with replacement credit",
    async (used, existing, exceeded) => {
      const bucket = {
        head: vi.fn().mockResolvedValue(existing),
        list: vi
          .fn()
          .mockResolvedValue({ objects: [{ size: used }], truncated: false }),
      };
      expect(await exceedsAssetQuota(bucket, "world", "image", 5)).toBe(
        exceeded,
      );
    },
  );

  it("propagates quota lookup failures to the request handler", async () => {
    const bucket = {
      head: vi.fn().mockResolvedValue(null),
      list: vi.fn().mockRejectedValue(new Error("list failed")),
    };
    await expect(
      exceedsAssetQuota(bucket, "world", "image", 5),
    ).rejects.toThrow("list failed");
  });
});
