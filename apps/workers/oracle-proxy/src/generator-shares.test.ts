import { describe, expect, it } from "vitest";
import {
  getGeneratorShareKey,
  handleCreateGeneratorShare,
  handleDeleteGeneratorShare,
  handleGetGeneratorShare,
} from "./generator-shares";

function bucket() {
  const objects = new Map<
    string,
    { body: string; customMetadata?: Record<string, string> }
  >();
  return {
    objects,
    async put(
      key: string,
      body: string,
      options?: { customMetadata?: Record<string, string> },
    ) {
      objects.set(key, { body, customMetadata: options?.customMetadata });
    },
    async get(key: string) {
      const object = objects.get(key);
      return object
        ? {
            text: async () => object.body,
            customMetadata: object.customMetadata,
          }
        : null;
    },
    async head(key: string) {
      const object = objects.get(key);
      return object ? { customMetadata: object.customMetadata } : null;
    },
    async delete(key: string) {
      objects.delete(key);
    },
  };
}

function request(method: string, path: string, body?: unknown, token?: string) {
  return new Request(`https://oracle.example${path}`, {
    method,
    headers: {
      Origin: "https://codexcryptica.com",
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

const payload = {
  generatorId: "npc",
  title: "Mara Venn",
  content: "# Mara Venn\n\nA guide.",
  metadata: {
    description: "A guide.",
    generatorPath: "/generators/npc",
  },
};

describe("generator share worker handlers", () => {
  it("creates and reads an immutable public snapshot without exposing its token", async () => {
    const env = { BUCKET: bucket() };
    const created = await handleCreateGeneratorShare(
      request("POST", "/api/generator-shares", payload),
      env,
    );
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.managementToken).toBeTypeOf("string");

    const shareId = createdBody.share.shareId;
    const read = await handleGetGeneratorShare(
      request("GET", `/api/generator-shares/${shareId}`),
      env,
      shareId,
    );
    expect(read.status).toBe(200);
    const publicBody = await read.json();
    expect(publicBody).toEqual(createdBody.share);
    expect(publicBody).not.toHaveProperty("managementToken");
    expect(read.headers.get("X-Robots-Tag")).toBe("noindex, follow");
    expect(read.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects an oversized payload before storing it", async () => {
    const env = { BUCKET: bucket() };
    const response = await handleCreateGeneratorShare(
      request("POST", "/api/generator-shares", {
        ...payload,
        content: "x".repeat(65_500),
      }),
      env,
    );
    expect(response.status).toBe(413);
    expect(env.BUCKET.objects.size).toBe(0);
  });

  it("uses injected random bytes for deterministic share IDs and tokens", async () => {
    const env = { BUCKET: bucket() };
    const requestedLengths: number[] = [];
    const response = await handleCreateGeneratorShare(
      request("POST", "/api/generator-shares", {
        ...payload,
        title: "!!!",
      }),
      env,
      {
        randomBytes: (length) => {
          requestedLengths.push(length);
          return Uint8Array.from({ length }, (_, index) => index + 1);
        },
      },
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.share.shareId).toBe("npc-result-010203");
    expect(body.managementToken).toBe(
      "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA",
    );
    expect(requestedLengths).toEqual([3, 32]);
  });

  it("requires the private token to revoke a snapshot", async () => {
    const env = { BUCKET: bucket() };
    const created = await handleCreateGeneratorShare(
      request("POST", "/api/generator-shares", payload),
      env,
    );
    const body = await created.json();
    const shareId = body.share.shareId;

    const denied = await handleDeleteGeneratorShare(
      request("DELETE", `/api/generator-shares/${shareId}`, undefined, "wrong"),
      env,
      shareId,
    );
    expect(denied.status).toBe(401);
    expect(env.BUCKET.objects.has(getGeneratorShareKey(shareId))).toBe(true);

    const deleted = await handleDeleteGeneratorShare(
      request(
        "DELETE",
        `/api/generator-shares/${shareId}`,
        undefined,
        body.managementToken,
      ),
      env,
      shareId,
    );
    expect(deleted.status).toBe(200);
    expect(env.BUCKET.objects.has(getGeneratorShareKey(shareId))).toBe(false);
  });

  it("persists and returns allowlisted NPC portrait metadata and dimensions", async () => {
    const env = { BUCKET: bucket() };
    const portraitUrl =
      "https://assets.codexcryptica.com/adventure-artwork/npc-fantasy-traveller-02-display-ebc65926c657.webp";
    const created = await handleCreateGeneratorShare(
      request("POST", "/api/generator-shares", {
        ...payload,
        metadata: {
          ...payload.metadata,
          imageUrl: portraitUrl,
          portraitUrl,
          portraitAlt: "Young ranger-scout in forest-green tunic.",
          imageWidth: 768,
          imageHeight: 1024,
          illustrationId: "npc-fantasy-traveller-02",
          silhouette: "character",
        },
      }),
      env,
    );

    expect(created.status).toBe(201);
    const createdBody = await created.json();
    expect(createdBody.share.metadata).toMatchObject({
      imageUrl: portraitUrl,
      portraitUrl,
      portraitAlt: "Young ranger-scout in forest-green tunic.",
      imageWidth: 768,
      imageHeight: 1024,
    });

    const read = await handleGetGeneratorShare(
      request("GET", `/api/generator-shares/${createdBody.share.shareId}`),
      env,
      createdBody.share.shareId,
    );
    expect(read.status).toBe(200);
    expect((await read.json()).metadata.portraitUrl).toBe(portraitUrl);
  });

  it.each([
    {
      name: "external portraitUrl",
      patch: { portraitUrl: "https://evil.example/adventure-artwork/npc.webp" },
    },
    {
      name: "non-portrait screenshot as portraitUrl",
      patch: {
        portraitUrl:
          "https://assets.codexcryptica.com/screenshots/generator-npc.jpg",
      },
    },
    {
      name: "non-webp adventure-artwork file as portraitUrl",
      patch: {
        portraitUrl:
          "https://assets.codexcryptica.com/adventure-artwork/npc.png",
      },
    },
    {
      name: "unlisted domain as imageUrl",
      patch: { imageUrl: "https://evil.example/og.jpg" },
    },
    {
      name: "non-asset codexcryptica.com imageUrl on create",
      patch: { imageUrl: "https://codexcryptica.com/og-image.png" },
    },
  ])(
    "rejects untrusted $name with 400 and writes nothing to R2",
    async ({ patch }) => {
      const env = { BUCKET: bucket() };
      const response = await handleCreateGeneratorShare(
        request("POST", "/api/generator-shares", {
          ...payload,
          metadata: {
            ...payload.metadata,
            ...patch,
          },
        }),
        env,
      );

      expect(response.status).toBe(400);
      expect(env.BUCKET.objects.size).toBe(0);
    },
  );

  it("continues reading pre-allowlist codexcryptica.com imageUrl snapshots from R2", async () => {
    const env = { BUCKET: bucket() };
    const shareId = "npc-legacy-abc123";
    await env.BUCKET.put(
      getGeneratorShareKey(shareId),
      JSON.stringify({
        shareId,
        generatorId: "npc",
        title: "Legacy NPC",
        content: "A guide.",
        createdAt: "2026-10-01T00:00:00.000Z",
        metadata: {
          generatorPath: "/generators/npc",
          imageUrl: "https://codexcryptica.com/og-image.png",
        },
      }),
      { customMetadata: { managementTokenHash: "legacy-hash" } },
    );

    const read = await handleGetGeneratorShare(
      request("GET", `/api/generator-shares/${shareId}`),
      env,
      shareId,
    );
    expect(read.status).toBe(200);
    expect((await read.json()).metadata.imageUrl).toBe(
      "https://codexcryptica.com/og-image.png",
    );
  });
});
