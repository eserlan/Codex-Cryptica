import {
  GuestBundleSchema,
  PUBLISH_LIMITS,
  type GuestBundle,
} from "../../../../packages/schema/src/publishing";
import { verifyTurnstile as verifyTurnstileShared } from "./turnstile";
import {
  authorizePublishedMutation,
  verifyPublishWriteToken,
} from "./publish-access";
import { type PublishEnv, getCorsHeaders, getWriteToken } from "./publish-http";
import { PayloadTooLargeError, readTextWithLimit } from "./publish-body";
import {
  ALLOWED_ASSET_TYPES,
  detectAssetType,
  hasValidAssetId,
} from "./publish-asset-policy";

export { getCorsHeaders, getWriteToken } from "./publish-http";
export {
  handleGetBundle,
  handleGetManifest,
  handleGetAsset,
} from "./publish-read";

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
      const authError = await verifyPublishWriteToken(
        env,
        publishId,
        writeToken,
        cors,
        {
          notFound: "Snapshot not found",
          unauthorized: "Unauthorized update",
        },
      );
      if (authError) return authError;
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
    const authError = await authorizePublishedMutation(
      getWriteToken(request),
      env,
      publishId,
      cors,
      {
        notFound: "Bundle snapshot not found",
        unauthorized: "Unauthorized asset upload",
      },
    );
    if (authError) return authError;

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
    const authError = await authorizePublishedMutation(
      getWriteToken(request),
      env,
      publishId,
      cors,
      {
        notFound: "Snapshot not found",
        unauthorized: "Unauthorized deletion",
      },
    );
    if (authError) return authError;

    const bundleKey = `published/${publishId}/bundle.json`;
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
    const authError = await authorizePublishedMutation(
      getWriteToken(request),
      env,
      publishId,
      cors,
      {
        notFound: "Bundle snapshot not found",
        unauthorized: "Unauthorized asset deletion",
      },
    );
    if (authError) return authError;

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
