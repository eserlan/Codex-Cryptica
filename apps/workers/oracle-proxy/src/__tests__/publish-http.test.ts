import { describe, expect, it } from "vitest";
import {
  getBucketError,
  getCorsHeaders,
  getWriteToken,
  jsonResponse,
  publishError,
} from "../publish-http";

describe("publish HTTP helpers", () => {
  it.each([
    ["Bearer secret  ", "secret"],
    [" raw-token ", "raw-token"],
    ["Bearer ", "Bearer"],
    ["", null],
  ])("extracts the existing token format %j", (header, expected) => {
    const request = new Request("https://proxy.local", {
      headers: { Authorization: header },
    });
    expect(getWriteToken(request)).toBe(expected);
  });

  it("returns no token when authorization is absent", () => {
    expect(getWriteToken(new Request("https://proxy.local"))).toBeNull();
  });

  it.each(["https://reader.example", ""])(
    "preserves publish CORS for origin %j",
    (origin) => {
      const headers = getCorsHeaders(new Headers({ Origin: origin }), {});
      expect(headers).toEqual({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization, X-Requested-With, X-Turnstile-Token, X-Filename",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      });
    },
  );

  it("serializes JSON with status, CORS and extra headers", async () => {
    const response = jsonResponse({ success: true }, { Vary: "Origin" }, 201, {
      "Cache-Control": "public, max-age=60",
    });
    expect(response.status).toBe(201);
    expect(response.headers.get("Content-Type")).toBe("application/json");
    expect(response.headers.get("Vary")).toBe("Origin");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(await response.json()).toEqual({ success: true });
  });

  it("keeps JSON errors distinct from missing bucket responses", async () => {
    const response = publishError("Snapshot not found", {}, 404);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { message: "Snapshot not found" },
    });
    const unavailable = getBucketError({}, { Vary: "Origin" })!;
    expect(unavailable.status).toBe(500);
    expect(unavailable.headers.get("Vary")).toBe("Origin");
    expect(await unavailable.text()).toBe("Internal Server Error");
    expect(getBucketError({ BUCKET: {} }, {})).toBeNull();
  });
});
