import { withPublishedMutation } from "./publish-access";
import type { PublishEnv } from "./publish-http";

async function deletePublishedObjects(
  bucket: any,
  publishId: string,
): Promise<void> {
  const prefix = `published/${publishId}/`;
  let listed = await bucket.list({ prefix });
  while (listed.objects.length > 0) {
    for (const object of listed.objects) await bucket.delete(object.key);
    if (listed.truncated)
      listed = await bucket.list({ prefix, cursor: listed.cursor });
    else break;
  }
}

/**
 * Removes a published world: bundle first (so readers stop at once), then the
 * rest of its folder, then its directory listing. Shared by the owner route and
 * the operator route.
 */
export async function erasePublishedVault(
  bucket: any,
  publishId: string,
): Promise<void> {
  await bucket.delete(`published/${publishId}/bundle.json`);
  await deletePublishedObjects(bucket, publishId);
  await bucket.delete(`directory/listings/${publishId}.json`);
}

/** Handle DELETE /api/published/:publishId. */
export async function handleDeleteVault(
  request: Request,
  env: PublishEnv,
  publishId: string,
): Promise<Response> {
  return withPublishedMutation(
    request,
    env,
    publishId,
    {
      notFound: "Snapshot not found",
      unauthorized: "Unauthorized deletion",
      failure: "Failed to delete snapshot",
    },
    () => erasePublishedVault(env.BUCKET, publishId),
  );
}
