import {
  GuestBundleSchema,
  PUBLISH_LIMITS,
  type GuestBundle,
} from "../../../../packages/schema/src/publishing";
import { verifyTurnstile } from "./turnstile";
import { verifyPublishWriteToken } from "./publish-access";
import { ALLOWED_ASSET_TYPES } from "./publish-asset-policy";
import { PayloadTooLargeError, readTextWithLimit } from "./publish-body";
import {
  type PublishEnv,
  getCorsHeaders,
  getWriteToken,
  jsonResponse,
  publishError,
} from "./publish-http";

interface PublishIdentity {
  publishId: string;
  writeToken: string;
  isUpdate: boolean;
}

async function readBundle(
  request: Request,
  cors: Record<string, string>,
): Promise<{ bundle: any } | Response> {
  let bodyText: string;
  try {
    bodyText = await readTextWithLimit(request, PUBLISH_LIMITS.maxBundleBytes);
  } catch (error) {
    if (error instanceof PayloadTooLargeError)
      return publishError(
        "Payload too large. Maximum size for JSON bundle is 10MB.",
        cors,
        413,
      );
    throw error;
  }
  if (!bodyText) return publishError("A JSON bundle is required.", cors, 400);
  try {
    return { bundle: JSON.parse(bodyText) };
  } catch {
    return publishError("Invalid JSON format", cors, 400);
  }
}

async function resolvePublishIdentity(
  request: Request,
  env: PublishEnv,
  requested: { publishId: string | null; writeToken: string | null },
  cors: Record<string, string>,
): Promise<PublishIdentity | Response> {
  if (requested.publishId) {
    const authError = await verifyPublishWriteToken(
      env,
      requested.publishId,
      requested.writeToken,
      cors,
      {
        notFound: "Snapshot not found",
        unauthorized: "Unauthorized update",
      },
    );
    if (authError) return authError;
    return {
      publishId: requested.publishId,
      writeToken: requested.writeToken!,
      isUpdate: true,
    };
  }
  if (
    !(await verifyTurnstile(
      request,
      env.TURNSTILE_SECRET_KEY,
      "publish_snapshot",
    ))
  )
    return publishError(
      "Verification required to publish a snapshot",
      cors,
      403,
    );
  return {
    publishId: crypto.randomUUID(),
    writeToken: crypto.randomUUID(),
    isUpdate: false,
  };
}

function validatePublishedBundle(
  raw: any,
  publishId: string,
  cors: Record<string, string>,
): GuestBundle | Response {
  raw.publishId = publishId;
  raw.publishedAt = new Date().toISOString();
  const validation = GuestBundleSchema.safeParse(raw);
  if (!validation.success)
    return publishError("Invalid published snapshot", cors, 400);
  if (
    validation.data.assetManifest.some(
      (asset) => !ALLOWED_ASSET_TYPES.has(asset.mimeType),
    )
  )
    return publishError(
      "Snapshot contains an unsupported asset type",
      cors,
      400,
    );
  return validation.data;
}

function buildBundleMetadata(
  bundle: GuestBundle,
  writeToken: string,
): Record<string, string> {
  const entityCount = Array.isArray(bundle.entities)
    ? bundle.entities.length
    : 0;
  const relationshipCount = Array.isArray(bundle.relationships)
    ? bundle.relationships.length
    : 0;
  const assetCount = Array.isArray(bundle.assetManifest)
    ? bundle.assetManifest.length
    : 0;
  return {
    writeToken,
    vaultTitle: bundle.vaultTitle || "Untitled World",
    publishedAt: bundle.publishedAt,
    entityCount: String(entityCount),
    relationshipCount: String(relationshipCount),
    assetCount: String(assetCount),
  };
}

/** Handle POST /api/publish-vault. */
export async function handlePublishVault(
  request: Request,
  env: PublishEnv,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers, env);
  if (!env.BUCKET)
    return publishError("R2 Bucket binding is not configured", cors, 500);
  try {
    const requested = {
      publishId: new URL(request.url).searchParams.get("publishId"),
      writeToken: getWriteToken(request),
    };
    const parsed = await readBundle(request, cors);
    if (parsed instanceof Response) return parsed;
    const identity = await resolvePublishIdentity(
      request,
      env,
      requested,
      cors,
    );
    if (identity instanceof Response) return identity;
    const bundle = validatePublishedBundle(
      parsed.bundle,
      identity.publishId,
      cors,
    );
    if (bundle instanceof Response) return bundle;
    await env.BUCKET.put(
      `published/${identity.publishId}/bundle.json`,
      JSON.stringify(bundle),
      {
        contentType: "application/json",
        customMetadata: buildBundleMetadata(bundle, identity.writeToken),
      },
    );
    return jsonResponse(
      {
        publishId: identity.publishId,
        writeToken: identity.writeToken,
        publishedAt: bundle.publishedAt,
        isUpdate: identity.isUpdate,
      },
      cors,
    );
  } catch (err: any) {
    return publishError(err.message || "Failed to publish", cors, 500);
  }
}
