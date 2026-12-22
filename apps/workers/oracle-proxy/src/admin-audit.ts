import {
  ADMIN_MODERATION_REASONS,
  AdminAuditEntrySchema,
  AdminAuditWriteEntrySchema,
  type AdminModerationReason,
  type AdminAuditAction,
  type AdminAuditEntry,
} from "../../../../packages/schema/src/admin-moderation";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";

/**
 * Append-only record of operator actions, one object per entry. The key starts
 * with an inverted timestamp so an R2 prefix list (lexicographic) returns the
 * newest entries first, with no index object to keep in step.
 */

const AUDIT_PREFIX = "moderation/audit/";
const MAX_EPOCH_MS = 9_999_999_999_999;
export const ADMIN_AUDIT_PAGE_SIZE = 50;

export interface AuditInput {
  action: AdminAuditAction;
  target: AdminAuditEntry["target"];
  reason?: AdminModerationReason;
  /** The typed-in reviewer name, for routes that record one. */
  actor?: string;
  /** Uploaded R2 object key, for artwork.upload. */
  key?: string;
  /** Uploaded R2 object SHA-256 hex digest, for artwork.upload. */
  sha256?: string;
  /** Old and new value, for config.* actions. */
  change?: AdminAuditEntry["change"];
}

export interface AuditDeps {
  now?: () => Date;
  uuid?: () => string;
}

export function auditKey(at: Date, id: string): string {
  const inverted = String(MAX_EPOCH_MS - at.getTime()).padStart(13, "0");
  return `${AUDIT_PREFIX}${inverted}-${id}.json`;
}

/**
 * Never throws: the action it records has already happened, so a failed write
 * is reported (false) for the caller to surface, not allowed to undo it.
 */
export async function appendAuditEntry(
  env: { BUCKET?: any },
  input: AuditInput,
  deps: AuditDeps = {},
): Promise<boolean> {
  try {
    const at = (deps.now ?? (() => new Date()))();
    const id = (deps.uuid ?? (() => crypto.randomUUID()))();
    const entry = AdminAuditWriteEntrySchema.parse({
      schemaVersion: 1,
      id,
      at: at.toISOString(),
      action: input.action,
      target: {
        kind: input.target.kind,
        id: input.target.id,
      },
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.actor ? { actor: input.actor } : {}),
      ...(input.key ? { key: input.key } : {}),
      ...(input.sha256 ? { sha256: input.sha256 } : {}),
      ...(input.change ? { change: input.change } : {}),
    });
    await env.BUCKET.put(auditKey(at, id), JSON.stringify(entry), {
      httpMetadata: { contentType: "application/json" },
    });
    return true;
  } catch (error) {
    console.warn("[admin-audit] Could not record an admin action", error);
    return false;
  }
}

async function readEntry(env: { BUCKET?: any }, key: string) {
  try {
    const object = await env.BUCKET.get(key);
    if (!object) return null;
    const parsed = AdminAuditEntrySchema.safeParse(
      JSON.parse(await object.text()),
    );
    if (!parsed.success) return null;
    const entry = parsed.data;
    if (
      entry.reason !== undefined &&
      !ADMIN_MODERATION_REASONS.includes(entry.reason as AdminModerationReason)
    ) {
      const { reason: _legacyReason, ...redacted } = entry;
      return redacted;
    }
    return entry;
  } catch {
    return null;
  }
}

export async function listAuditEntries(
  env: { BUCKET?: any },
  cursor: string | undefined,
): Promise<{ entries: AdminAuditEntry[]; cursor: string | null }> {
  const listed = await env.BUCKET.list({
    prefix: AUDIT_PREFIX,
    limit: ADMIN_AUDIT_PAGE_SIZE,
    cursor,
  });
  const entries = await Promise.all(
    (listed.objects ?? []).map((object: { key: string }) =>
      readEntry(env, object.key),
    ),
  );
  return {
    entries: entries.filter((entry): entry is AdminAuditEntry => !!entry),
    cursor: listed.truncated ? (listed.cursor ?? null) : null,
  };
}

/** GET /api/admin/audit?cursor= — the router has already checked the token. */
export async function handleAdminAuditList(
  request: Request,
  env: CloudBackupEnv,
): Promise<Response> {
  const cursor = new URL(request.url).searchParams.get("cursor") || undefined;
  return json(request, await listAuditEntries(env, cursor));
}
