import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLISH_LIMITS } from "../../../../../packages/schema/src/publishing";
import { handlePublishVault } from "../publish-bundle";
import { verifyTurnstile } from "../turnstile";

vi.mock("../turnstile", () => ({ verifyTurnstile: vi.fn() }));

function validBundle(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    publishId: "",
    vaultTitle: "World",
    publishedAt: "2026-06-22T22:00:00Z",
    publisherVersion: "1.0.0",
    activeTheme: {},
    entities: [],
    relationships: [],
    assetManifest: [],
    ...overrides,
  };
}

function request(
  body = JSON.stringify(validBundle()),
  query = "",
  token?: string,
) {
  return new Request(`https://proxy.local/api/publish-vault${query}`, {
    method: "POST",
    body,
    headers: {
      Origin: "https://reader.example",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

describe("bundle publishing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(verifyTurnstile).mockResolvedValue(true);
  });

  it("creates a validated snapshot with generated identity and metadata", async () => {
    const put = vi.fn();
    const response = await handlePublishVault(request(), {
      BUCKET: { put },
      TURNSTILE_SECRET_KEY: "turnstile-secret",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://reader.example",
    );
    const data = await response.json();
    expect(data).toEqual({
      publishId: expect.any(String),
      writeToken: expect.any(String),
      publishedAt: expect.any(String),
      isUpdate: false,
    });
    expect(data.publishId).not.toBe(data.writeToken);
    expect(verifyTurnstile).toHaveBeenCalledWith(
      expect.any(Request),
      "turnstile-secret",
      "publish_snapshot",
    );
    expect(put).toHaveBeenCalledWith(
      `published/${data.publishId}/bundle.json`,
      JSON.stringify({
        ...validBundle(),
        publishId: data.publishId,
        publishedAt: data.publishedAt,
      }),
      {
        contentType: "application/json",
        customMetadata: {
          writeToken: data.writeToken,
          vaultTitle: "World",
          publishedAt: data.publishedAt,
          entityCount: "0",
          relationshipCount: "0",
          assetCount: "0",
        },
      },
    );
  });

  it("updates an authorized snapshot without requiring Turnstile", async () => {
    const bucket = {
      head: vi
        .fn()
        .mockResolvedValue({ customMetadata: { writeToken: "secret" } }),
      put: vi.fn(),
    };
    const response = await handlePublishVault(
      request(JSON.stringify(validBundle()), "?publishId=world", "secret"),
      { BUCKET: bucket },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      publishId: "world",
      writeToken: "secret",
      isUpdate: true,
    });
    expect(bucket.head).toHaveBeenCalledWith("published/world/bundle.json");
    expect(verifyTurnstile).not.toHaveBeenCalled();
  });

  it.each([
    ["", 400, "A JSON bundle is required."],
    ["{", 400, "Invalid JSON format"],
    ["{}", 400, "Invalid published snapshot"],
  ])(
    "rejects invalid input %j without storing it",
    async (body, status, message) => {
      const put = vi.fn();
      const response = await handlePublishVault(request(body), {
        BUCKET: { put },
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: { message } });
      expect(put).not.toHaveBeenCalled();
    },
  );

  it("parses JSON before checking update authorization", async () => {
    const head = vi.fn();
    expect(
      (
        await handlePublishVault(request("{", "?publishId=world"), {
          BUCKET: { head },
        })
      ).status,
    ).toBe(400);
    expect(head).not.toHaveBeenCalled();
  });

  it.each([
    [null, undefined, 404, "Snapshot not found"],
    [
      { customMetadata: { writeToken: "secret" } },
      undefined,
      401,
      "Unauthorized update",
    ],
    [
      { customMetadata: { writeToken: "secret" } },
      "wrong",
      401,
      "Unauthorized update",
    ],
  ])(
    "preserves update lookup and token errors",
    async (object, token, status, message) => {
      const bucket = { head: vi.fn().mockResolvedValue(object), put: vi.fn() };
      const response = await handlePublishVault(
        request(JSON.stringify(validBundle()), "?publishId=world", token),
        { BUCKET: bucket },
      );
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: { message } });
      expect(bucket.put).not.toHaveBeenCalled();
    },
  );

  it("rejects a failed Turnstile verification before validating the schema", async () => {
    vi.mocked(verifyTurnstile).mockResolvedValue(false);
    const put = vi.fn();
    const response = await handlePublishVault(request("{}"), {
      BUCKET: { put },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { message: "Verification required to publish a snapshot" },
    });
    expect(put).not.toHaveBeenCalled();
  });

  it("rejects an oversized bundle before reading or authorizing it", async () => {
    const req = request();
    req.headers.set(
      "Content-Length",
      String(PUBLISH_LIMITS.maxBundleBytes + 1),
    );
    const put = vi.fn();
    const response = await handlePublishVault(req, { BUCKET: { put } });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: {
        message: "Payload too large. Maximum size for JSON bundle is 10MB.",
      },
    });
    expect(req.bodyUsed).toBe(false);
    expect(verifyTurnstile).not.toHaveBeenCalled();
  });

  it("rejects unsupported asset manifest types", async () => {
    const put = vi.fn();
    const response = await handlePublishVault(
      request(
        JSON.stringify(
          validBundle({
            assetManifest: [
              {
                assetId: "image",
                mimeType: "image/svg+xml",
                hash: "a".repeat(64),
              },
            ],
          }),
        ),
      ),
      { BUCKET: { put } },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { message: "Snapshot contains an unsupported asset type" },
    });
    expect(put).not.toHaveBeenCalled();
  });

  it.each([
    [new Error("storage failed"), "storage failed"],
    [{}, "Failed to publish"],
  ])("preserves storage failure messages", async (error, message) => {
    const put = vi.fn().mockRejectedValue(error);
    const response = await handlePublishVault(request(), { BUCKET: { put } });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { message } });
  });

  it("propagates body read failures into the publish error response", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new Error("reader failed"));
      },
    });
    const req = new Request("https://proxy.local", {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit);
    const response = await handlePublishVault(req, { BUCKET: {} });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { message: "reader failed" },
    });
  });

  it("retains the server error for a null JSON value", async () => {
    expect(
      (await handlePublishVault(request("null"), { BUCKET: {} })).status,
    ).toBe(500);
  });

  it("keeps the bundle-specific JSON error for a missing bucket", async () => {
    const response = await handlePublishVault(request(), {});
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { message: "R2 Bucket binding is not configured" },
    });
  });
});
