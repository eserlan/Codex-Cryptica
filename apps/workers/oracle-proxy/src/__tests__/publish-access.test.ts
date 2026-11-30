import { describe, expect, it, vi } from "vitest";
import {
  authorizePublishedMutation,
  getPublishedReadError,
  verifyPublishWriteToken,
  withPublishedMutation,
} from "../publish-access";

const messages = {
  notFound: "Snapshot not found",
  unauthorized: "Unauthorized update",
};
const cors = { "Access-Control-Allow-Origin": "https://reader.example" };

describe("publish access checks", () => {
  it("runs authorized mutations and returns the shared success response", async () => {
    const head = vi
      .fn()
      .mockResolvedValue({ customMetadata: { writeToken: "secret" } });
    const operation = vi.fn().mockResolvedValue(undefined);
    const req = new Request("https://proxy.local", {
      headers: {
        Authorization: "Bearer secret",
        Origin: "https://reader.example",
      },
    });
    const response = await withPublishedMutation(
      req,
      { BUCKET: { head } },
      "world",
      { ...messages, failure: "Mutation failed" },
      operation,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(operation).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining(cors),
    );
  });

  it("preserves a validation response returned by the mutation", async () => {
    const head = vi
      .fn()
      .mockResolvedValue({ customMetadata: { writeToken: "secret" } });
    const rejected = new Response("Invalid asset", { status: 415 });
    const req = new Request("https://proxy.local", {
      headers: { Authorization: "Bearer secret" },
    });
    expect(
      await withPublishedMutation(
        req,
        { BUCKET: { head } },
        "world",
        { ...messages, failure: "Mutation failed" },
        async () => rejected,
      ),
    ).toBe(rejected);
  });

  it("rejects unauthorized mutations without invoking their operation", async () => {
    const operation = vi.fn();
    const req = new Request("https://proxy.local");
    const response = await withPublishedMutation(
      req,
      { BUCKET: {} },
      "world",
      { ...messages, failure: "Mutation failed" },
      operation,
    );
    expect(response.status).toBe(401);
    expect(operation).not.toHaveBeenCalled();
  });

  it.each([
    [new Error("write failed"), "write failed"],
    [{}, "Mutation failed"],
  ])(
    "handles mutation failures without changing their message",
    async (error, message) => {
      const head = vi
        .fn()
        .mockResolvedValue({ customMetadata: { writeToken: "secret" } });
      const req = new Request("https://proxy.local", {
        headers: { Authorization: "Bearer secret" },
      });
      const response = await withPublishedMutation(
        req,
        { BUCKET: { head } },
        "world",
        { ...messages, failure: "Mutation failed" },
        vi.fn().mockRejectedValue(error),
      );
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: { message } });
    },
  );

  it("authorizes a matching write token", async () => {
    const head = vi
      .fn()
      .mockResolvedValue({ customMetadata: { writeToken: "secret" } });
    expect(
      await authorizePublishedMutation(
        "secret",
        { BUCKET: { head } },
        "world",
        cors,
        messages,
      ),
    ).toBeNull();
    expect(head).toHaveBeenCalledWith("published/world/bundle.json");
  });

  it("rejects a missing mutation token before accessing storage", async () => {
    const head = vi.fn();
    const response = await authorizePublishedMutation(
      null,
      { BUCKET: { head } },
      "world",
      cors,
      messages,
    );
    expect(response?.status).toBe(401);
    expect(await response?.json()).toEqual({
      error: { message: "Unauthorized: Missing token" },
    });
    expect(head).not.toHaveBeenCalled();
  });

  it.each([
    [null, "secret", 404, messages.notFound],
    [{ customMetadata: {} }, "secret", 401, messages.unauthorized],
    [
      { customMetadata: { writeToken: "secret" } },
      "wrong",
      401,
      messages.unauthorized,
    ],
    [
      { customMetadata: { writeToken: "secret" } },
      null,
      401,
      messages.unauthorized,
    ],
  ])(
    "preserves lookup and token errors",
    async (object, token, status, message) => {
      const head = vi.fn().mockResolvedValue(object);
      const response = await verifyPublishWriteToken(
        { BUCKET: { head } },
        "world",
        token,
        cors,
        messages,
      );
      expect(response?.status).toBe(status);
      expect(response?.headers.get("Access-Control-Allow-Origin")).toBe(
        cors["Access-Control-Allow-Origin"],
      );
      expect(await response?.json()).toEqual({ error: { message } });
    },
  );

  it("returns the missing-snapshot response without a bucket", async () => {
    const response = await authorizePublishedMutation(
      "secret",
      {},
      "world",
      cors,
      messages,
    );
    expect(response?.status).toBe(404);
  });

  it("allows reads without a suspension marker or with a delist marker", async () => {
    const get = vi.fn().mockResolvedValue(null);
    expect(
      await getPublishedReadError({ BUCKET: { get } }, "world", cors),
    ).toBeNull();
    expect(get).toHaveBeenCalledWith("moderation/suspensions/world.json");
    get.mockResolvedValue({
      text: async () =>
        JSON.stringify({
          schemaVersion: 1,
          publishId: "world",
          mode: "delist",
          reason: "Under review",
          createdAt: "2026-06-22T22:00:00Z",
        }),
    });
    expect(
      await getPublishedReadError({ BUCKET: { get } }, "world", cors),
    ).toBeNull();
  });

  it("blocks disabled snapshots with the existing JSON error", async () => {
    const get = vi.fn().mockResolvedValue({
      text: async () =>
        JSON.stringify({
          schemaVersion: 1,
          publishId: "world",
          mode: "disable",
          createdAt: "2026-06-22T22:00:00Z",
        }),
    });
    const response = await getPublishedReadError(
      { BUCKET: { get } },
      "world",
      cors,
    );
    expect(response?.status).toBe(451);
    expect(await response?.json()).toEqual({
      error: { message: "This world is temporarily unavailable." },
    });
  });

  it("returns the plain missing-bucket response", async () => {
    const response = await getPublishedReadError({}, "world", cors);
    expect(response?.status).toBe(500);
    expect(await response?.text()).toBe("Internal Server Error");
  });
});
