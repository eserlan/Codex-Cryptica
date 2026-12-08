import {
  ADMIN_MODERATION_REASONS,
  type AdminModerationReason,
} from "../../../../packages/schema/src/admin-moderation";
import { PublicListingSchema } from "../../../../packages/schema/src/publishing";
import { appendAuditEntry } from "./admin-audit";
import { reportSummariesFor } from "./admin-reports";
import { publishedMetadata } from "./admin-vaults";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";
import { getListingObjectKey } from "./directory";
import { readNoticeSidecar } from "./notice";
import { erasePublishedVault } from "./publish-delete";
import {
  deleteSuspensionMarker,
  readSuspensionMarker,
  writeSuspensionMarker,
} from "./suspension";

/**
 * Operator moderation of published worlds. A published world is public, so
 * the admin token alone can read and act on it; none of these routes needs or
 * returns the owner's write token.
 */

const MAX_REASON_LENGTH = 500;

function bundleKey(publishId: string): string {
  return `published/${publishId}/bundle.json`;
}

function notFound(request: Request): Response {
  return json(request, { error: { message: "Not found" } }, 404);
}

function withAudit(request: Request, body: object, audited: boolean) {
  return json(request, audited ? body : { ...body, auditFailed: true });
}

async function readListing(env: CloudBackupEnv, publishId: string) {
  try {
    const object = await env.BUCKET.get(getListingObjectKey(publishId));
    if (!object) return null;
    const parsed = PublicListingSchema.safeParse(
      JSON.parse(await object.text()),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Title, kind and id of each entity; never entity content. */
function entitySummaries(text: string) {
  try {
    const raw = JSON.parse(text);
    if (!Array.isArray(raw?.entities)) return [];
    return raw.entities.map((entity: any) => ({
      id: String(entity?.id ?? ""),
      title: String(entity?.title ?? "Untitled"),
      type: String(entity?.type ?? ""),
    }));
  } catch {
    return [];
  }
}

/** GET /api/admin/published/{publishId} */
export async function handleAdminPublishedDetail(
  request: Request,
  env: CloudBackupEnv,
  publishId: string,
): Promise<Response> {
  const bundle = await env.BUCKET.get(bundleKey(publishId));
  if (!bundle) return notFound(request);
  const [text, listing, notice, suspension, reports] = await Promise.all([
    bundle.text(),
    readListing(env, publishId),
    readNoticeSidecar(env, publishId),
    readSuspensionMarker(env, publishId),
    reportSummariesFor(env, publishId),
  ]);
  return json(request, {
    id: publishId,
    ...publishedMetadata(bundle.customMetadata ?? {}),
    suspension,
    listing,
    notice,
    entities: entitySummaries(text),
    reports: reports.reports,
    reportsMore: reports.more,
  });
}

function readReason(body: any): AdminModerationReason | undefined | null {
  if (body?.reason === undefined || body.reason === null) return undefined;
  if (typeof body.reason !== "string") return null;
  const reason = body.reason.trim();
  if (!reason) return undefined;
  if (
    reason.length > MAX_REASON_LENGTH ||
    !ADMIN_MODERATION_REASONS.includes(
      reason as (typeof ADMIN_MODERATION_REASONS)[number],
    )
  ) {
    return null;
  }
  return reason as AdminModerationReason;
}

async function publishedTitle(env: CloudBackupEnv, publishId: string) {
  const head = await env.BUCKET.head(bundleKey(publishId));
  return head ? publishedMetadata(head.customMetadata ?? {}).title : null;
}

/** PUT /api/admin/published/{publishId}/suspension — `{ mode, reason? }`. */
export async function handleAdminPublishedSuspend(
  request: Request,
  env: CloudBackupEnv,
  publishId: string,
): Promise<Response> {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json(request, { error: { message: "Invalid JSON" } }, 400);
  }
  const mode = body?.mode;
  const reason = readReason(body);
  if ((mode !== "delist" && mode !== "disable") || reason === null) {
    return json(request, { error: { message: "Invalid suspension" } }, 400);
  }
  const title = await publishedTitle(env, publishId);
  if (title === null) return notFound(request);
  await writeSuspensionMarker(env, {
    schemaVersion: 1,
    publishId,
    mode,
    ...(reason ? { reason } : {}),
    createdAt: new Date().toISOString(),
  });
  const audited = await appendAuditEntry(env, {
    action: mode === "delist" ? "published.delist" : "published.disable",
    target: { kind: "published", id: publishId, title },
    reason,
  });
  return withAudit(request, { suspension: mode }, audited);
}

/** DELETE /api/admin/published/{publishId}/suspension */
export async function handleAdminPublishedRestore(
  request: Request,
  env: CloudBackupEnv,
  publishId: string,
): Promise<Response> {
  const title = await publishedTitle(env, publishId);
  if (title === null) return notFound(request);
  await deleteSuspensionMarker(env, publishId);
  const audited = await appendAuditEntry(env, {
    action: "published.restore",
    target: { kind: "published", id: publishId, title },
  });
  return withAudit(request, { suspension: null }, audited);
}

/** DELETE /api/admin/published/{publishId} */
export async function handleAdminPublishedDelete(
  request: Request,
  env: CloudBackupEnv,
  publishId: string,
): Promise<Response> {
  const title = await publishedTitle(env, publishId);
  if (title === null) {
    const [listing, prefix, listingObject, suspensionObject] =
      await Promise.all([
        readListing(env, publishId),
        env.BUCKET.list({ prefix: `published/${publishId}/`, limit: 1 }),
        env.BUCKET.head(getListingObjectKey(publishId)),
        env.BUCKET.head(`moderation/suspensions/${publishId}.json`),
      ]);
    const hadRemnants =
      (prefix.objects?.length ?? 0) > 0 ||
      prefix.truncated === true ||
      listingObject !== null ||
      suspensionObject !== null;
    if (!hadRemnants) {
      return json(request, { deleted: true, existed: false });
    }

    await erasePublishedVault(env.BUCKET, publishId);
    await deleteSuspensionMarker(env, publishId);
    const audited = await appendAuditEntry(env, {
      action: "published.delete",
      target: {
        kind: "published",
        id: publishId,
        ...(listing?.title ? { title: listing.title } : {}),
      },
    });
    return withAudit(request, { deleted: true, existed: true }, audited);
  }
  await erasePublishedVault(env.BUCKET, publishId);
  // The world is gone, so a moderation marker for it would only be an orphan.
  await deleteSuspensionMarker(env, publishId);
  const audited = await appendAuditEntry(env, {
    action: "published.delete",
    target: { kind: "published", id: publishId, title },
  });
  return withAudit(request, { deleted: true, existed: true }, audited);
}
