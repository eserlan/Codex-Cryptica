import {
  GuestBundleSchema,
  PUBLISH_LIMITS,
  type GuestBundle,
} from "../../../../packages/schema/src/publishing";
import { verifyTurnstile as verifyTurnstileShared } from "./turnstile";
import { readSuspensionMarker } from "./suspension";
import { type PublishEnv, getCorsHeaders, getWriteToken } from "./publish-http";
import { PayloadTooLargeError, readTextWithLimit } from "./publish-body";
import {
  ALLOWED_ASSET_TYPES,
  detectAssetType,
  hasValidAssetId,
} from "./publish-asset-policy";

export { getCorsHeaders, getWriteToken } from "./publish-http";

async function verifyTurnstile(
  request: Request,
  env: PublishEnv,
): Promise<boolean> {
  return verifyTurnstileShared(
    request,
    env.TURNSTILE_SECRET_KEY,
    "publish_snapshot",
  );
}

async function getAssetUsage(
  bucket: any,
  publishId: string,
): Promise<{ count: number; bytes: number }> {
  const prefix = `published/${publishId}/assets/`;
  let cursor: string | undefined;
  let count = 0;
  let bytes = 0;
  do {
    const listed = await bucket.list({ prefix, cursor });
    for (const object of listed.objects) {
      count++;
      bytes += typeof object.size === "number" ? object.size : 0;
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return { count, bytes };
}

/**
 * Handle POST /api/publish-vault
 */
export async function handlePublishVault(
  request: Request,
  env: PublishEnv,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET) {
    return new Response(
      JSON.stringify({
        error: { message: "R2 Bucket binding is not configured" },
      }),
      {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }

  try {
    const url = new URL(request.url);
    const queryPublishId = url.searchParams.get("publishId");
    const clientToken = getWriteToken(request);

    let bodyText: string;
    try {
      bodyText = await readTextWithLimit(
        request,
        PUBLISH_LIMITS.maxBundleBytes,
      );
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return new Response(
          JSON.stringify({
            error: {
              message:
                "Payload too large. Maximum size for JSON bundle is 10MB.",
            },
          }),
          {
            status: 413,
            headers: { ...cors, "Content-Type": "application/json" },
          },
        );
      }
      throw error;
    }
    if (!bodyText) {
      return new Response(
        JSON.stringify({ error: { message: "A JSON bundle is required." } }),
        {
          status: 400,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    let bundle: any;
    try {
      bundle = JSON.parse(bodyText);
    } catch {
      return new Response(
        JSON.stringify({ error: { message: "Invalid JSON format" } }),
        {
          status: 400,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    let publishId = queryPublishId;
    let writeToken = clientToken;
    let isUpdate = false;

    if (publishId) {
      // It's an update. We MUST authorize.
      const key = `published/${publishId}/bundle.json`;
      const existing = await env.BUCKET.head(key);

      if (!existing) {
        return new Response(
          JSON.stringify({ error: { message: "Snapshot not found" } }),
          {
            status: 404,
            headers: { ...cors, "Content-Type": "application/json" },
          },
        );
      }

      const serverToken = existing.customMetadata?.writeToken;
      if (!serverToken || serverToken !== writeToken) {
        return new Response(
          JSON.stringify({ error: { message: "Unauthorized update" } }),
          {
            status: 401,
            headers: { ...cors, "Content-Type": "application/json" },
          },
        );
      }
      isUpdate = true;
    } else {
      if (!(await verifyTurnstile(request, env))) {
        return new Response(
          JSON.stringify({
            error: { message: "Verification required to publish a snapshot" },
          }),
          {
            status: 403,
            headers: { ...cors, "Content-Type": "application/json" },
          },
        );
      }
      // It's a new publish. Generate ID and Token.
      publishId = crypto.randomUUID();
      writeToken = crypto.randomUUID();
    }

    // Update bundle structure with generated values if necessary
    bundle.publishId = publishId;
    const publishedAt = new Date().toISOString();
    bundle.publishedAt = publishedAt;

    const validation = GuestBundleSchema.safeParse(bundle);
    if (!validation.success) {
      return new Response(
        JSON.stringify({ error: { message: "Invalid published snapshot" } }),
        {
          status: 400,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }
    bundle = validation.data;
    if (
      bundle.assetManifest.some(
        (asset: GuestBundle["assetManifest"][number]) =>
          !ALLOWED_ASSET_TYPES.has(asset.mimeType),
      )
    ) {
      return new Response(
        JSON.stringify({
          error: { message: "Snapshot contains an unsupported asset type" },
        }),
        {
          status: 400,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    const key = `published/${publishId}/bundle.json`;
    const entityCount = Array.isArray(bundle.entities)
      ? bundle.entities.length
      : 0;
    const relationshipCount = Array.isArray(bundle.relationships)
      ? bundle.relationships.length
      : 0;
    const assetCount = Array.isArray(bundle.assetManifest)
      ? bundle.assetManifest.length
      : 0;

    // Save to R2
    await env.BUCKET.put(key, JSON.stringify(bundle), {
      contentType: "application/json",
      customMetadata: {
        writeToken: writeToken!,
        vaultTitle: bundle.vaultTitle || "Untitled World",
        publishedAt,
        entityCount: String(entityCount),
        relationshipCount: String(relationshipCount),
        assetCount: String(assetCount),
      },
    });

    return new Response(
      JSON.stringify({
        publishId,
        writeToken,
        publishedAt,
        isUpdate,
      }),
      {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        error: { message: err.message || "Failed to publish" },
      }),
      {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }
}

/**
 * Handle GET /api/published/:publishId/bundle
 */
export async function handleGetBundle(
  request: Request,
  env: PublishEnv,
  publishId: string,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET) {
    return new Response("Internal Server Error", {
      status: 500,
      headers: cors,
    });
  }

  const suspension = await readSuspensionMarker(env, publishId);
  if (suspension && suspension.mode === "disable") {
    return new Response(
      JSON.stringify({
        error: { message: "This world is temporarily unavailable." },
      }),
      {
        status: 451,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }

  const key = `published/${publishId}/bundle.json`;
  const obj = await env.BUCKET.get(key);

  if (!obj) {
    return new Response(
      JSON.stringify({ error: { message: "Snapshot not found" } }),
      {
        status: 404,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }

  const headers = new Headers();
  headers.set("Content-Type", "application/json");
  headers.set("Cache-Control", "public, max-age=60"); // Short cache for dynamic data bundle
  for (const [k, v] of Object.entries(cors)) {
    headers.set(k, v);
  }

  return new Response(obj.body, {
    status: 200,
    headers,
  });
}

/**
 * Handle GET /api/published/:publishId/manifest
 */
export async function handleGetManifest(
  request: Request,
  env: PublishEnv,
  publishId: string,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET) {
    return new Response("Internal Server Error", {
      status: 500,
      headers: cors,
    });
  }

  const suspension = await readSuspensionMarker(env, publishId);
  if (suspension && suspension.mode === "disable") {
    return new Response(
      JSON.stringify({
        error: { message: "This world is temporarily unavailable." },
      }),
      {
        status: 451,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }

  const key = `published/${publishId}/bundle.json`;
  const obj = await env.BUCKET.head(key);

  if (!obj) {
    return new Response(
      JSON.stringify({ error: { message: "Snapshot not found" } }),
      {
        status: 404,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }

  const metadata = obj.customMetadata || {};
  const manifest = {
    publishId,
    vaultTitle: metadata.vaultTitle || "Untitled World",
    publishedAt: metadata.publishedAt || "",
    entityCount: parseInt(metadata.entityCount || "0", 10),
    relationshipCount: parseInt(metadata.relationshipCount || "0", 10),
    assetCount: parseInt(metadata.assetCount || "0", 10),
  };

  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=300", // Cache manifest longer
    },
  });
}

/**
 * Handle POST /api/published/:publishId/assets/:assetId
 */
export async function handleUploadAsset(
  request: Request,
  env: PublishEnv,
  publishId: string,
  assetId: string,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET) {
    return new Response("Internal Server Error", {
      status: 500,
      headers: cors,
    });
  }

  try {
    const clientToken = getWriteToken(request);
    if (!clientToken) {
      return new Response(
        JSON.stringify({ error: { message: "Unauthorized: Missing token" } }),
        {
          status: 401,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    // Verify token against bundle metadata
    const bundleKey = `published/${publishId}/bundle.json`;
    const bundleObj = await env.BUCKET.head(bundleKey);

    if (!bundleObj) {
      return new Response(
        JSON.stringify({ error: { message: "Bundle snapshot not found" } }),
        {
          status: 404,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    const serverToken = bundleObj.customMetadata?.writeToken;
    if (!serverToken || serverToken !== clientToken) {
      return new Response(
        JSON.stringify({ error: { message: "Unauthorized asset upload" } }),
        {
          status: 401,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    if (!hasValidAssetId(assetId)) {
      return new Response(
        JSON.stringify({ error: { message: "Invalid asset identifier" } }),
        {
          status: 400,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    // Parse payload and enforce size limit.
    const contentType =
      request.headers.get("Content-Type")?.split(";", 1)[0].toLowerCase() || "";
    if (!ALLOWED_ASSET_TYPES.has(contentType)) {
      return new Response(
        JSON.stringify({ error: { message: "Unsupported asset type" } }),
        {
          status: 415,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }
    const bodyBuffer = await request.arrayBuffer();

    if (bodyBuffer.byteLength > PUBLISH_LIMITS.maxAssetBytes) {
      return new Response(
        JSON.stringify({
          error: {
            message: "Payload too large. Maximum size for an asset is 5MB.",
          },
        }),
        {
          status: 413,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    const detectedType = detectAssetType(new Uint8Array(bodyBuffer));
    if (detectedType !== contentType) {
      return new Response(
        JSON.stringify({
          error: { message: "Asset content does not match its declared type" },
        }),
        {
          status: 415,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    // Upload to R2 under assets path
    const assetKey = `published/${publishId}/assets/${assetId}`;
    const existingAsset = await env.BUCKET.head(assetKey);
    const usage = await getAssetUsage(env.BUCKET, publishId);
    const replacedBytes =
      typeof existingAsset?.size === "number" ? existingAsset.size : 0;
    if (
      (!existingAsset && usage.count >= PUBLISH_LIMITS.maxAssets) ||
      usage.bytes - replacedBytes + bodyBuffer.byteLength >
        PUBLISH_LIMITS.maxSnapshotAssetBytes
    ) {
      return new Response(
        JSON.stringify({ error: { message: "Snapshot asset quota exceeded" } }),
        {
          status: 413,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }
    await env.BUCKET.put(assetKey, bodyBuffer, {
      contentType: detectedType,
      customMetadata: {
        mimeType: detectedType,
        filename: assetId,
      },
    });

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        error: { message: err.message || "Failed to upload asset" },
      }),
      {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }
}

/**
 * Handle GET /api/published/:publishId/assets/:assetId
 */
export async function handleGetAsset(
  request: Request,
  env: PublishEnv,
  publishId: string,
  assetId: string,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET) {
    return new Response("Internal Server Error", {
      status: 500,
      headers: cors,
    });
  }

  const suspension = await readSuspensionMarker(env, publishId);
  if (suspension && suspension.mode === "disable") {
    return new Response(
      JSON.stringify({
        error: { message: "This world is temporarily unavailable." },
      }),
      {
        status: 451,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }

  const assetKey = `published/${publishId}/assets/${assetId}`;
  let obj = await env.BUCKET.get(assetKey);

  if (!obj) {
    const fallbackId = assetId.includes(".")
      ? assetId.replace(/\./g, "_")
      : assetId;
    if (fallbackId !== assetId) {
      const fallbackKey = `published/${publishId}/assets/${fallbackId}`;
      obj = await env.BUCKET.get(fallbackKey);
    }
  }

  if (!obj) {
    return new Response(
      JSON.stringify({ error: { message: "Asset not found" } }),
      {
        status: 404,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }

  const headers = new Headers();
  const contentType =
    obj.httpMetadata?.contentType || obj.customMetadata?.mimeType;
  if (!contentType || !ALLOWED_ASSET_TYPES.has(contentType)) {
    return new Response("Unsupported asset type", {
      status: 415,
      headers: cors,
    });
  }
  headers.set("Content-Type", contentType);
  headers.set("Content-Disposition", `inline; filename="${assetId}"`);
  headers.set("X-Content-Type-Options", "nosniff");
  // Set long-term immutable cache control for unique asset hashes
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  for (const [k, v] of Object.entries(cors)) {
    headers.set(k, v);
  }

  return new Response(obj.body, {
    status: 200,
    headers,
  });
}

/**
 * Handle DELETE /api/published/:publishId
 */
export async function handleDeleteVault(
  request: Request,
  env: PublishEnv,
  publishId: string,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET) {
    return new Response("Internal Server Error", {
      status: 500,
      headers: cors,
    });
  }

  try {
    const clientToken = getWriteToken(request);
    if (!clientToken) {
      return new Response(
        JSON.stringify({ error: { message: "Unauthorized: Missing token" } }),
        {
          status: 401,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    // Verify token against bundle metadata
    const bundleKey = `published/${publishId}/bundle.json`;
    const bundleObj = await env.BUCKET.head(bundleKey);

    if (!bundleObj) {
      return new Response(
        JSON.stringify({ error: { message: "Snapshot not found" } }),
        {
          status: 404,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    const serverToken = bundleObj.customMetadata?.writeToken;
    if (!serverToken || serverToken !== clientToken) {
      return new Response(
        JSON.stringify({ error: { message: "Unauthorized deletion" } }),
        {
          status: 401,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    // Delete the bundle
    await env.BUCKET.delete(bundleKey);

    // List and delete all assets under the directory prefix
    const prefix = `published/${publishId}/`;
    let listed = await env.BUCKET.list({ prefix });

    while (listed.objects.length > 0) {
      for (const obj of listed.objects) {
        await env.BUCKET.delete(obj.key);
      }
      if (listed.truncated) {
        listed = await env.BUCKET.list({ prefix, cursor: listed.cursor });
      } else {
        break;
      }
    }

    await env.BUCKET.delete(`directory/listings/${publishId}.json`);

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        error: { message: err.message || "Failed to delete snapshot" },
      }),
      {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }
}

/**
 * Handle DELETE /api/published/:publishId/assets/:assetId
 */
export async function handleDeleteAsset(
  request: Request,
  env: PublishEnv,
  publishId: string,
  assetId: string,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET) {
    return new Response("Internal Server Error", {
      status: 500,
      headers: cors,
    });
  }

  try {
    const clientToken = getWriteToken(request);
    if (!clientToken) {
      return new Response(
        JSON.stringify({ error: { message: "Unauthorized: Missing token" } }),
        {
          status: 401,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    // Verify token against bundle metadata
    const bundleKey = `published/${publishId}/bundle.json`;
    const bundleObj = await env.BUCKET.head(bundleKey);

    if (!bundleObj) {
      return new Response(
        JSON.stringify({ error: { message: "Bundle snapshot not found" } }),
        {
          status: 404,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    const serverToken = bundleObj.customMetadata?.writeToken;
    if (!serverToken || serverToken !== clientToken) {
      return new Response(
        JSON.stringify({ error: { message: "Unauthorized asset deletion" } }),
        {
          status: 401,
          headers: { ...cors, "Content-Type": "application/json" },
        },
      );
    }

    const assetKey = `published/${publishId}/assets/${assetId}`;
    await env.BUCKET.delete(assetKey);

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        error: { message: err.message || "Failed to delete asset" },
      }),
      {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" },
      },
    );
  }
}
