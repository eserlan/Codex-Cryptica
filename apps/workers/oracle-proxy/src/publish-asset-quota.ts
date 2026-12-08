import { PUBLISH_LIMITS } from "../../../../packages/schema/src/publishing";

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

export async function exceedsAssetQuota(
  bucket: any,
  publishId: string,
  assetId: string,
  size: number,
): Promise<boolean> {
  const existingAsset = await bucket.head(
    `published/${publishId}/assets/${assetId}`,
  );
  const usage = await getAssetUsage(bucket, publishId);
  const replacedBytes =
    typeof existingAsset?.size === "number" ? existingAsset.size : 0;
  return (
    (!existingAsset && usage.count >= PUBLISH_LIMITS.maxAssets) ||
    usage.bytes - replacedBytes + size > PUBLISH_LIMITS.maxSnapshotAssetBytes
  );
}
