import type { CloudBackupRuntime } from "./runtime";
import { restoreVaultFromCloudBackup } from "./backup-restore";
import type { CloudBackupCredentials } from "./request-headers";
import type { CloudBackupOutcome } from "./types";

export interface StoredAsset {
  assetId: string;
  path: string;
  mimeType: string;
}

function storedAssets(bundle: unknown): StoredAsset[] {
  const manifest = (bundle as { assetManifest?: unknown } | null)
    ?.assetManifest;
  return Array.isArray(manifest) ? (manifest as StoredAsset[]) : [];
}

/**
 * The files the backup already lists for these paths.
 *
 * A full upload replaces the backup's file list and the worker deletes every
 * file left off it. A file this device cannot read must therefore be listed
 * from the backup itself, or saving would delete what may be the only copy. The
 * ids come from there too, because a map's file can be stored under an id this
 * device does not know.
 */
export async function findStoredAssets(
  runtime: CloudBackupRuntime,
  credentials: CloudBackupCredentials,
  paths: readonly string[],
): Promise<CloudBackupOutcome<StoredAsset[]>> {
  if (paths.length === 0) return { ok: true, value: [] };
  const current = await restoreVaultFromCloudBackup(runtime, credentials);
  if (!current.ok) {
    // Nothing has been saved to this backup yet, so there is nothing to keep.
    return current.status === 404 ? { ok: true, value: [] } : current;
  }
  const wanted = new Set(paths);
  return {
    ok: true,
    value: storedAssets(current.value.bundle).filter((asset) =>
      wanted.has(asset.path),
    ),
  };
}
