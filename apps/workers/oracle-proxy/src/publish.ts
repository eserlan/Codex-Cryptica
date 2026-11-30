import { PUBLISH_LIMITS } from "../../../../packages/schema/src/publishing";
import { authorizePublishedMutation } from "./publish-access";
import { type PublishEnv, getCorsHeaders, getWriteToken } from "./publish-http";
import {
  ALLOWED_ASSET_TYPES,
  detectAssetType,
  hasValidAssetId,
} from "./publish-asset-policy";

export { getCorsHeaders, getWriteToken } from "./publish-http";
export { handlePublishVault } from "./publish-bundle";
export {
  handleGetBundle,
  handleGetManifest,
  handleGetAsset,
} from "./publish-read";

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
