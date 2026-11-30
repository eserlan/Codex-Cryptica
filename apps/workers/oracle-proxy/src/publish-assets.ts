import { PUBLISH_LIMITS } from "../../../../packages/schema/src/publishing";
import { withPublishedMutation } from "./publish-access";
import {
  ALLOWED_ASSET_TYPES,
  detectAssetType,
  hasValidAssetId,
} from "./publish-asset-policy";
import { exceedsAssetQuota } from "./publish-asset-quota";
import { type PublishEnv, publishError } from "./publish-http";

async function readAssetUpload(
  request: Request,
  assetId: string,
  cors: Record<string, string>,
): Promise<{ body: ArrayBuffer; contentType: string } | Response> {
  if (!hasValidAssetId(assetId))
    return publishError("Invalid asset identifier", cors, 400);
  const contentType =
    request.headers.get("Content-Type")?.split(";", 1)[0].toLowerCase() || "";
  if (!ALLOWED_ASSET_TYPES.has(contentType))
    return publishError("Unsupported asset type", cors, 415);
  const body = await request.arrayBuffer();
  if (body.byteLength > PUBLISH_LIMITS.maxAssetBytes)
    return publishError(
      "Payload too large. Maximum size for an asset is 5MB.",
      cors,
      413,
    );
  const detectedType = detectAssetType(new Uint8Array(body));
  if (detectedType !== contentType)
    return publishError(
      "Asset content does not match its declared type",
      cors,
      415,
    );
  return { body, contentType: detectedType };
}

/** Handle POST /api/published/:publishId/assets/:assetId. */
export async function handleUploadAsset(
  request: Request,
  env: PublishEnv,
  publishId: string,
  assetId: string,
): Promise<Response> {
  return withPublishedMutation(
    request,
    env,
    publishId,
    {
      notFound: "Bundle snapshot not found",
      unauthorized: "Unauthorized asset upload",
      failure: "Failed to upload asset",
    },
    async (cors) => {
      const upload = await readAssetUpload(request, assetId, cors);
      if (upload instanceof Response) return upload;
      if (
        await exceedsAssetQuota(
          env.BUCKET,
          publishId,
          assetId,
          upload.body.byteLength,
        )
      )
        return publishError("Snapshot asset quota exceeded", cors, 413);
      await env.BUCKET.put(
        `published/${publishId}/assets/${assetId}`,
        upload.body,
        {
          contentType: upload.contentType,
          customMetadata: { mimeType: upload.contentType, filename: assetId },
        },
      );
    },
  );
}

/** Handle DELETE /api/published/:publishId/assets/:assetId. */
export async function handleDeleteAsset(
  request: Request,
  env: PublishEnv,
  publishId: string,
  assetId: string,
): Promise<Response> {
  return withPublishedMutation(
    request,
    env,
    publishId,
    {
      notFound: "Bundle snapshot not found",
      unauthorized: "Unauthorized asset deletion",
      failure: "Failed to delete asset",
    },
    async () => {
      await env.BUCKET.delete(`published/${publishId}/assets/${assetId}`);
    },
  );
}
