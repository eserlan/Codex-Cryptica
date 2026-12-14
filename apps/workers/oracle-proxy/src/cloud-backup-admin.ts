import { CLOUD_BACKUP_LIMITS } from "../../../../packages/schema/src/publishing";
import type { CloudBackupEnv } from "./cloud-backup";
import {
  acquireBackupMutationLock,
  getBackupPrefix,
  listKeys,
  writeManifest,
} from "./cloud-backup-storage";

import { checkAdminAccess } from "./admin-access";
import { appendAuditEntry } from "./admin-audit";

const REISSUE_ATTEMPTS = 3;
import {
  PREFIX,
  readManifest,
  eraseBackupObjects,
  generateOwnerCode,
  hashOwnerCode,
  json,
} from "./cloud-backup";

/**
 * The owner route needs the vault's code, which is exactly what a user who
 * cleared their browser, lost the device or wants a takedown no longer has.
 * This is the operator's equivalent: same erase, authorised by the support
 * token rather than the vault code.
 *
 * It deletes by explicit backup id only — there is no "delete everything
 * matching" here, for the same reason the lookup route refuses to enumerate.
 * Like the other admin routes it answers 404 rather than 401 when the token is
 * wrong, so probing cannot distinguish a bad token from a missing backup.
 */
export async function handleCloudBackupAdminDelete(
  request: Request,
  env: CloudBackupEnv,
  backupId: string,
): Promise<Response> {
  const authError = await checkAdminAccess(request, env);
  if (authError) return authError;

  const record = await readManifest(env, backupId);
  const removed = await eraseBackupObjects(env, backupId);
  // A retry after a partial erase finds no manifest but may still remove the
  // leftovers; that is a change to stored data, so it is audited too.
  if (!record && removed === 0) {
    return json(request, { deleted: true, existed: false });
  }

  const audited = await appendAuditEntry(env, {
    action: "backup.delete",
    target: {
      kind: "backup",
      id: backupId,
      ...(record ? { title: record.manifest.vaultTitle } : {}),
    },
  });
  return json(request, {
    deleted: true,
    existed: true,
    ...(audited ? {} : { auditFailed: true }),
  });
}

/**
 * POST /api/cloud-backup/admin/lookup — support-only metadata lookup.
 *
 * Deliberately narrow. It resolves to exactly one match or to nothing: two
 * matches return the same empty answer as zero, so an admin never learns how
 * many vaults share a title. The scan reads one bounded page and never
 * paginates onward. Browsing every backup's metadata is the operator inventory
 * (FR-024, `admin-vaults.ts`), not this route.
 */
export async function handleCloudBackupAdminLookup(
  request: Request,
  env: CloudBackupEnv,
): Promise<Response> {
  const authError = await checkAdminAccess(request, env);
  if (authError) return authError;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json(request, { error: { message: "Invalid JSON" } }, 400);
  }
  const query =
    typeof body?.vaultTitle === "string" ? body.vaultTitle.trim() : "";
  if (!query) return json(request, { matched: false });

  const listed = await env.BUCKET.list({
    prefix: PREFIX,
    limit: CLOUD_BACKUP_LIMITS.maxLookupScanKeys,
  });

  const normalized = query.toLowerCase();
  const matches = (listed.objects ?? []).filter(
    (object: any) =>
      object.key.endsWith("/manifest.json") &&
      (object.customMetadata?.vaultTitle ?? "").toLowerCase() === normalized,
  );

  if (matches.length !== 1 || listed.truncated) {
    return json(request, { matched: false });
  }

  const backupId = matches[0].key
    .slice(PREFIX.length)
    .replace("/manifest.json", "");
  const record = await readManifest(env, backupId);
  if (!record) return json(request, { matched: false });

  return json(request, {
    matched: true,
    backupId,
    vaultTitle: record.manifest.vaultTitle,
    sizeBytes: record.manifest.sizeBytes,
    lastPushedAt: record.manifest.lastPushedAt,
  });
}

const MAX_STATS_SCAN_OBJECTS = 200_000;

interface StatsAccumulator {
  vaultCount: number;
  assetCount: number;
  totalBytes: number;
  objectsScanned: number;
}

function tallyStatsObjects(objects: any[], stats: StatsAccumulator): void {
  for (const object of objects) {
    stats.objectsScanned += 1;
    stats.totalBytes += object.size ?? 0;
    if (object.key.endsWith("/manifest.json")) {
      stats.vaultCount += 1;
    } else if (object.key.includes("/assets/")) {
      stats.assetCount += 1;
    }
  }
}

/**
 * GET /api/cloud-backup/admin/stats — aggregate counts only.
 *
 * Deliberately the opposite shape from the lookup above: this one *does* walk
 * the whole `cloud-backup/` prefix, because the only thing it returns is
 * summed totals — vault count, total stored bytes, total asset count. It never
 * returns a title or a backup id; per-vault detail lives in the paged operator
 * inventory (FR-024, `admin-vaults.ts`).
 */
export async function handleCloudBackupAdminStats(
  request: Request,
  env: CloudBackupEnv,
): Promise<Response> {
  const authError = await checkAdminAccess(request, env);
  if (authError) return authError;

  const stats: StatsAccumulator = {
    vaultCount: 0,
    assetCount: 0,
    totalBytes: 0,
    objectsScanned: 0,
  };
  let cursor: string | undefined;
  let complete = true;

  do {
    const listed = await env.BUCKET.list({
      prefix: PREFIX,
      cursor,
      limit: 1000,
    });
    tallyStatsObjects(listed.objects ?? [], stats);
    if (stats.objectsScanned >= MAX_STATS_SCAN_OBJECTS && listed.truncated) {
      complete = false;
      break;
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  return json(request, {
    vaultCount: stats.vaultCount,
    assetCount: stats.assetCount,
    totalBytes: stats.totalBytes,
    complete,
  });
}

type ReissueRecord = NonNullable<Awaited<ReturnType<typeof readManifest>>>;

async function cleanupSharingDeviceRecords(
  env: CloudBackupEnv,
  backupId: string,
): Promise<void> {
  const prefix = `${getBackupPrefix(backupId)}sharing-devices/`;
  for (const key of await listKeys(env, prefix)) {
    await env.BUCKET.delete(key);
  }
}

/** One conditional write that drops sharing; shared backups hold the mutation lock. */
async function reissueOnce(
  env: CloudBackupEnv,
  backupId: string,
  record: ReissueRecord,
  ownerCodeHash: string,
): Promise<"written" | "lost" | "busy"> {
  const release = await acquireBackupMutationLock(env, backupId);
  if (!release) return "busy";
  try {
    const written = await writeManifest(
      env,
      backupId,
      record.manifest,
      ownerCodeHash,
      record.objects,
      record.etag,
      undefined,
    );
    if (!written) return "lost";
    // The manifest commit is the security boundary: after sharing is removed,
    // keep the mutation lock through cleanup so a newly enabled link cannot
    // have its device record deleted. Listing on every reissue also lets a
    // later request retry orphan cleanup.
    try {
      await cleanupSharingDeviceRecords(env, backupId);
    } catch {
      // The stale records are no longer reachable while sharing is off; a later
      // reissue will retry deleting anything still under this prefix.
    }
    return "written";
  } finally {
    await release();
  }
}

/**
 * POST /api/cloud-backup/admin/{backupId}/reissue-code
 *
 * Mints a replacement code so a user who lost theirs can self-serve again
 * (FR-017). Only one code is ever valid, so the previous one stops working.
 *
 * Also turns sharing off: a leaked recovery key could otherwise have been used
 * to mint an editor link that outlives the reissue.
 */
export async function handleCloudBackupReissueCode(
  request: Request,
  env: CloudBackupEnv,
  backupId: string,
): Promise<Response> {
  const authError = await checkAdminAccess(request, env);
  if (authError) return authError;

  const ownerCode = generateOwnerCode();
  const ownerCodeHash = await hashOwnerCode(ownerCode);
  // Conditional on the manifest just read, so a commit that lands in between is
  // never rolled back; on a lost race read again and retry.
  for (let attempt = 0; attempt < REISSUE_ATTEMPTS; attempt++) {
    const record = await readManifest(env, backupId);
    if (!record) return json(request, { error: { message: "Not found" } }, 404);
    const outcome = await reissueOnce(env, backupId, record, ownerCodeHash);
    if (outcome === "busy") {
      return json(request, { error: { message: "Try again shortly." } }, 503);
    }
    if (outcome === "written") {
      // The new code goes back to the operator once and is never logged.
      const audited = await appendAuditEntry(env, {
        action: "backup.reissue-code",
        target: {
          kind: "backup",
          id: backupId,
          title: record.manifest.vaultTitle,
        },
      });
      return json(request, {
        ownerCode,
        ...(audited ? {} : { auditFailed: true }),
      });
    }
  }

  return json(
    request,
    { error: { message: "The backup changed. Try again." } },
    409,
  );
}
