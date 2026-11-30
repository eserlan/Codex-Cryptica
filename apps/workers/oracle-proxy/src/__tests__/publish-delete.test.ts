import { describe, expect, it, vi } from "vitest";
import { handleDeleteVault } from "../publish-delete";

function request(token = "secret") {
  return new Request("https://proxy.local", {
    method: "DELETE",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

describe("published snapshot deletion", () => {
  it("deletes the bundle, paginated snapshot objects and directory listing in order", async () => {
    const bucket = {
      head: vi
        .fn()
        .mockResolvedValue({ customMetadata: { writeToken: "secret" } }),
      delete: vi.fn(),
      list: vi
        .fn()
        .mockResolvedValueOnce({
          objects: [
            { key: "published/world/assets/one" },
            { key: "published/world/notice.json" },
          ],
          truncated: true,
          cursor: "next",
        })
        .mockResolvedValueOnce({
          objects: [{ key: "published/world/assets/two" }],
          truncated: false,
        }),
    };
    const response = await handleDeleteVault(
      request(),
      { BUCKET: bucket },
      "world",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(bucket.delete.mock.calls).toEqual([
      ["published/world/bundle.json"],
      ["published/world/assets/one"],
      ["published/world/notice.json"],
      ["published/world/assets/two"],
      ["directory/listings/world.json"],
    ]);
    expect(bucket.list.mock.calls).toEqual([
      [{ prefix: "published/world/" }],
      [{ prefix: "published/world/", cursor: "next" }],
    ]);
  });

  it("stops listing on an empty page even if it is truncated", async () => {
    const bucket = {
      head: vi
        .fn()
        .mockResolvedValue({ customMetadata: { writeToken: "secret" } }),
      delete: vi.fn(),
      list: vi
        .fn()
        .mockResolvedValue({ objects: [], truncated: true, cursor: "next" }),
    };
    expect(
      (await handleDeleteVault(request(), { BUCKET: bucket }, "world")).status,
    ).toBe(200);
    expect(bucket.list).toHaveBeenCalledOnce();
    expect(bucket.delete).toHaveBeenLastCalledWith(
      "directory/listings/world.json",
    );
  });

  it.each([
    ["", null, 401, "Unauthorized: Missing token"],
    ["secret", null, 404, "Snapshot not found"],
    [
      "wrong",
      { customMetadata: { writeToken: "secret" } },
      401,
      "Unauthorized deletion",
    ],
  ])(
    "refuses unauthorized deletion before removing any objects",
    async (token, object, status, message) => {
      const bucket = {
        head: vi.fn().mockResolvedValue(object),
        delete: vi.fn(),
        list: vi.fn(),
      };
      const response = await handleDeleteVault(
        request(token),
        { BUCKET: bucket },
        "world",
      );
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: { message } });
      expect(bucket.delete).not.toHaveBeenCalled();
      expect(bucket.list).not.toHaveBeenCalled();
    },
  );

  it.each([
    [new Error("delete failed"), "delete failed"],
    [{}, "Failed to delete snapshot"],
  ])(
    "returns the original storage error and fallback",
    async (error, message) => {
      const bucket = {
        head: vi
          .fn()
          .mockResolvedValue({ customMetadata: { writeToken: "secret" } }),
        delete: vi.fn().mockRejectedValue(error),
        list: vi.fn(),
      };
      const response = await handleDeleteVault(
        request(),
        { BUCKET: bucket },
        "world",
      );
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: { message } });
      expect(bucket.list).not.toHaveBeenCalled();
    },
  );

  it("keeps the plain missing-bucket response", async () => {
    const response = await handleDeleteVault(request(), {}, "world");
    expect(response.status).toBe(500);
    expect(await response.text()).toBe("Internal Server Error");
  });
});
