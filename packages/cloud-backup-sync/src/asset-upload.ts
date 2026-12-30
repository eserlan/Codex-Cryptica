import type { LocalCloudBackupRecord } from "schema";
import type { CloudBackupRuntime } from "./runtime";
import type {
  CloudBackupOutcome,
  UploadProgress,
  VaultBundlePayload,
} from "./types";
import { responseFailure } from "./backup-response";
import { cloudBackupHeaders } from "./request-headers";

type Asset = NonNullable<VaultBundlePayload["assets"]>[number];
type Credentials = Pick<
  LocalCloudBackupRecord,
  "backupId" | "ownerCode" | "role"
>;

/** Waits before asking again when the worker answers 503 "Try again shortly". */
const BUSY_RETRY_DELAYS_MS = [250, 500, 1_000, 2_000];

function putAsset(
  runtime: CloudBackupRuntime,
  record: Credentials,
  asset: Asset,
  signal?: AbortSignal,
) {
  return runtime.fetch(
    `${runtime.baseUrl}/api/cloud-backup/${record.backupId}/assets/${encodeURIComponent(asset.assetId)}`,
    {
      method: "PUT",
      headers: cloudBackupHeaders(runtime, record, {
        "Content-Type": asset.mimeType || "application/octet-stream",
      }),
      body: asset.bytes,
      signal,
    },
  );
}

/** Waits, or rejects as soon as the upload is cancelled. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** One file, asked again a few times while the backup is busy elsewhere. */
async function putAssetWhenFree(
  runtime: CloudBackupRuntime,
  record: Credentials,
  asset: Asset,
  signal?: AbortSignal,
) {
  let response = await putAsset(runtime, record, asset, signal);
  for (const delay of BUSY_RETRY_DELAYS_MS) {
    if (response.status !== 503) break;
    signal?.throwIfAborted();
    await pause(delay, signal);
    response = await putAsset(runtime, record, asset, signal);
  }
  return response;
}

/**
 * Uploads media one file at a time; progress counts only the files sent.
 *
 * One at a time because the worker holds an exclusive lock per backup while it
 * stores a file and answers 503 to any other. Parallel PUTs made every save
 * with two or more new files fail, on each retry too.
 */
export async function uploadSnapshotAssets(
  runtime: CloudBackupRuntime,
  record: Credentials,
  assets: Asset[],
  onProgress?: (progress: UploadProgress) => void,
  options?: { skip: ReadonlySet<string>; signal?: AbortSignal },
): Promise<CloudBackupOutcome<null>> {
  const signal = options?.signal;
  const fresh = assets.filter((asset) => !options?.skip.has(asset.assetId));
  if (fresh.length > 0) onProgress?.({ uploaded: 0, total: fresh.length });
  for (const [index, asset] of fresh.entries()) {
    signal?.throwIfAborted();
    const response = await putAssetWhenFree(runtime, record, asset, signal);
    // Stop at the first failure, so the snapshot commit never publishes a
    // partial upload.
    if (!response.ok) return responseFailure(response);
    onProgress?.({ uploaded: index + 1, total: fresh.length });
  }
  signal?.throwIfAborted();
  return { ok: true, value: null };
}
