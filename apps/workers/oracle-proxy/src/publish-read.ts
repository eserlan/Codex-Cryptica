import { ALLOWED_ASSET_TYPES } from "./publish-asset-policy";
import { getPublishedReadError } from "./publish-access";
import {
  type PublishEnv,
  getCorsHeaders,
  jsonResponse,
  publishError,
} from "./publish-http";

async function readPublishedBundle(
  request: Request,
  env: PublishEnv,
  publishId: string,
  method: "get" | "head",
): Promise<{ object: any; cors: Record<string, string> } | Response> {
  const cors = getCorsHeaders(request.headers, env);
  const readError = await getPublishedReadError(env, publishId, cors);
  if (readError) return readError;
  const object = await env.BUCKET[method](`published/${publishId}/bundle.json`);
  return object
    ? { object, cors }
    : publishError("Snapshot not found", cors, 404);
}

/** Handle GET /api/published/:publishId/bundle. */
export async function handleGetBundle(
  request: Request,
  env: PublishEnv,
  publishId: string,
): Promise<Response> {
  const result = await readPublishedBundle(request, env, publishId, "get");
  if (result instanceof Response) return result;
  const { object, cors } = result;
  return new Response(object.body, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=60",
    },
  });
}

/** Handle GET /api/published/:publishId/manifest. */
export async function handleGetManifest(
  request: Request,
  env: PublishEnv,
  publishId: string,
): Promise<Response> {
  const result = await readPublishedBundle(request, env, publishId, "head");
  if (result instanceof Response) return result;
  const { object, cors } = result;
  const metadata = object.customMetadata || {};
  return jsonResponse(
    {
      publishId,
      vaultTitle: metadata.vaultTitle || "Untitled World",
      publishedAt: metadata.publishedAt || "",
      entityCount: parseInt(metadata.entityCount || "0", 10),
      relationshipCount: parseInt(metadata.relationshipCount || "0", 10),
      assetCount: parseInt(metadata.assetCount || "0", 10),
    },
    cors,
    200,
    { "Cache-Control": "public, max-age=300" },
  );
}

async function readAssetWithFallback(
  bucket: any,
  publishId: string,
  assetId: string,
) {
  const object = await bucket.get(`published/${publishId}/assets/${assetId}`);
  if (object) return object;
  const fallbackId = assetId.includes(".")
    ? assetId.replace(/\./g, "_")
    : assetId;
  return fallbackId !== assetId
    ? bucket.get(`published/${publishId}/assets/${fallbackId}`)
    : null;
}

/** Handle GET /api/published/:publishId/assets/:assetId. */
export async function handleGetAsset(
  request: Request,
  env: PublishEnv,
  publishId: string,
  assetId: string,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  const readError = await getPublishedReadError(env, publishId, cors);
  if (readError) return readError;
  const object = await readAssetWithFallback(env.BUCKET, publishId, assetId);
  if (!object) return publishError("Asset not found", cors, 404);
  const contentType =
    object.httpMetadata?.contentType || object.customMetadata?.mimeType;
  if (!contentType || !ALLOWED_ASSET_TYPES.has(contentType))
    return new Response("Unsupported asset type", {
      status: 415,
      headers: cors,
    });
  return new Response(object.body, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": contentType,
      "Content-Disposition": `inline; filename="${assetId}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
