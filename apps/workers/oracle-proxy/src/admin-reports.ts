import {
  CopyrightReportSchema,
  type CopyrightReport,
} from "../../../../packages/schema/src/publishing";
import {
  ReportStatusSchema,
  type ReportStatusValue,
} from "../../../../packages/schema/src/admin-moderation";
import { appendAuditEntry } from "./admin-audit";
import {
  isReportIndexName,
  REPORT_BY_PUBLISH_PREFIX,
  REPORT_INDEX_PREFIX,
  summaryFromMetadata,
  writeReportIndex,
  type ReportSummary,
} from "./report-index";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";

/**
 * Copyright reports for the operator. Reports are kept exactly as received
 * under `moderation/reports/`; their open/resolved state is recorded under
 * `moderation/report-status/`. Those two prefixes are authoritative for
 * existence, content, and status.
 *
 * The time-ordered index (`report-index.ts`) is a repairable key projection
 * used only for newest-first pagination. Reports stored before the index
 * existed are indexed incrementally in bounded, resumable batches recorded in
 * `moderation/report-index-v1.json`.
 */

const REPORT_PREFIX = "moderation/reports/";
const STATUS_PREFIX = "moderation/report-status/";
export const REPORT_BACKFILL_MARKER = "moderation/report-index-v1.json";
export const BACKFILL_BATCH_LIMIT = 50;
export const ADMIN_REPORT_PAGE_SIZE = 50;
export const PUBLISHED_REPORT_LIMIT = 50;

type AdminReport = CopyrightReport & { status: ReportStatusValue };

interface BackfillState {
  complete: boolean;
  lastKey?: string;
  indexedAt?: string;
}

function idFromKey(key: string, prefix: string): string {
  return key.slice(prefix.length).replace(/\.json$/, "");
}

function parseBackfillState(raw: string): BackfillState {
  try {
    const parsed = JSON.parse(raw) as Partial<BackfillState>;
    if (parsed.complete === false) {
      return {
        complete: false,
        lastKey:
          typeof parsed.lastKey === "string" ? parsed.lastKey : undefined,
      };
    }
    if (parsed.complete === true || typeof parsed.indexedAt === "string") {
      return { complete: true, indexedAt: parsed.indexedAt };
    }
  } catch {
    // Treat unreadable marker as not started.
  }
  return { complete: false };
}

async function readAuthoritativeStatus(
  env: CloudBackupEnv,
  reportId: string,
): Promise<ReportStatusValue> {
  const head = await env.BUCKET.head(`${STATUS_PREFIX}${reportId}.json`);
  return head?.customMetadata?.status === "resolved" ? "resolved" : "open";
}

/**
 * Advances legacy report indexing by at most one bounded batch per request.
 * Uses conditional writes on the marker so concurrent workers never regress
 * progress, and reads authoritative status per report before writing.
 * Returns true when legacy indexing is complete.
 */
async function advanceReportIndexBackfill(
  env: CloudBackupEnv,
): Promise<boolean> {
  const markerObj = await env.BUCKET.get(REPORT_BACKFILL_MARKER);
  const state: BackfillState = markerObj
    ? parseBackfillState(await markerObj.text())
    : { complete: false };
  if (state.complete) return true;

  const listed = await env.BUCKET.list({
    prefix: REPORT_PREFIX,
    limit: BACKFILL_BATCH_LIMIT,
    include: ["customMetadata"],
    ...(state.lastKey ? { startAfter: state.lastKey } : {}),
  });
  const objects = listed.objects ?? [];

  await Promise.all(
    objects.map(async (object) => {
      const reportId = idFromKey(object.key, REPORT_PREFIX);
      const status = await readAuthoritativeStatus(env, reportId);
      const summary = summaryFromMetadata({
        ...object.customMetadata,
        reportId,
        status,
      });
      if (summary) await writeReportIndex(env, summary);
    }),
  );

  const lastKey = objects.at(-1)?.key ?? state.lastKey;
  const complete = !listed.truncated || objects.length === 0;
  const nextState: BackfillState = complete
    ? { complete: true, indexedAt: new Date().toISOString() }
    : { complete: false, lastKey };

  const onlyIf = markerObj?.etag
    ? { etagMatches: markerObj.etag }
    : { etagDoesNotMatch: "*" };
  await env.BUCKET.put(REPORT_BACKFILL_MARKER, JSON.stringify(nextState), {
    httpMetadata: { contentType: "application/json" },
    onlyIf,
  });
  return complete;
}

async function listIndexPage(
  env: CloudBackupEnv,
  prefix: string,
  limit: number,
  after?: string,
): Promise<{
  summaries: ReportSummary[];
  lastName: string | null;
  more: boolean;
  indexing: boolean;
}> {
  const complete = await advanceReportIndexBackfill(env);
  const listed = await env.BUCKET.list({
    prefix,
    limit,
    include: ["customMetadata"],
    ...(after ? { startAfter: `${prefix}${after}` } : {}),
  });
  const objects = listed.objects ?? [];
  const summaries = objects
    .map((object) => summaryFromMetadata(object.customMetadata))
    .filter((summary): summary is ReportSummary => summary !== null);
  const last = objects.at(-1);
  return {
    summaries,
    lastName: last ? last.key.slice(prefix.length) : null,
    more: Boolean(listed.truncated),
    indexing: !complete,
  };
}

/**
 * The newest reports for one world, capped, with whether more exist.
 * Verifies each indexed report still exists and reads its authoritative status.
 */
export async function reportSummariesFor(
  env: CloudBackupEnv,
  publishId: string,
): Promise<{ reports: ReportSummary[]; more: boolean; indexing: boolean }> {
  const page = await listIndexPage(
    env,
    `${REPORT_BY_PUBLISH_PREFIX}${publishId}/`,
    PUBLISHED_REPORT_LIMIT,
  );
  const verified = (
    await Promise.all(
      page.summaries.map(async (summary) => {
        const [reportHead, status] = await Promise.all([
          env.BUCKET.head(`${REPORT_PREFIX}${summary.reportId}.json`),
          readAuthoritativeStatus(env, summary.reportId),
        ]);
        if (!reportHead) return null;
        return { ...summary, status };
      }),
    )
  ).filter((summary): summary is ReportSummary => summary !== null);
  return {
    reports: verified,
    more: page.more || page.indexing,
    indexing: page.indexing,
  };
}

async function readReport(
  env: CloudBackupEnv,
  summary: ReportSummary,
): Promise<AdminReport | null> {
  try {
    const [object, status] = await Promise.all([
      env.BUCKET.get(`${REPORT_PREFIX}${summary.reportId}.json`),
      readAuthoritativeStatus(env, summary.reportId),
    ]);
    if (!object) return null;
    const parsed = CopyrightReportSchema.safeParse(
      JSON.parse(await object.text()),
    );
    return parsed.success ? { ...parsed.data, status } : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/admin/reports?cursor=<index name>. The cursor is the last index
 * entry of the previous page, so new reports never shift a later page.
 */
export async function handleAdminReportList(
  request: Request,
  env: CloudBackupEnv,
): Promise<Response> {
  const after = new URL(request.url).searchParams.get("cursor") ?? undefined;
  if (after !== undefined && !isReportIndexName(after)) {
    return json(request, { error: { message: "Invalid cursor" } }, 400);
  }
  const page = await listIndexPage(
    env,
    REPORT_INDEX_PREFIX,
    ADMIN_REPORT_PAGE_SIZE,
    after,
  );
  const reports = (
    await Promise.all(page.summaries.map((summary) => readReport(env, summary)))
  ).filter((report): report is AdminReport => report !== null);
  return json(request, {
    reports,
    cursor: page.more ? page.lastName : null,
    indexing: page.indexing,
  });
}

/** PUT /api/admin/reports/{reportId}/status — body `{ status }`. */
export async function handleAdminReportStatus(
  request: Request,
  env: CloudBackupEnv,
  reportId: string,
): Promise<Response> {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json(request, { error: { message: "Invalid JSON" } }, 400);
  }
  const status = body?.status;
  if (status !== "open" && status !== "resolved") {
    return json(request, { error: { message: "Invalid status" } }, 400);
  }
  const head = await env.BUCKET.head(`${REPORT_PREFIX}${reportId}.json`);
  if (!head) {
    return json(request, { error: { message: "Not found" } }, 404);
  }
  const record = ReportStatusSchema.parse({
    schemaVersion: 1,
    reportId,
    status,
    updatedAt: new Date().toISOString(),
  });
  await env.BUCKET.put(
    `${STATUS_PREFIX}${reportId}.json`,
    JSON.stringify(record),
    {
      httpMetadata: { contentType: "application/json" },
      customMetadata: { status: record.status, updatedAt: record.updatedAt },
    },
  );
  const summary = summaryFromMetadata({
    ...head.customMetadata,
    reportId,
    status: record.status,
  });
  if (summary) {
    try {
      await writeReportIndex(env, summary);
    } catch {
      // Index is a projection; authoritative status is already stored.
    }
  }
  const audited = await appendAuditEntry(env, {
    action: status === "resolved" ? "report.resolve" : "report.reopen",
    target: { kind: "report", id: reportId },
  });
  return json(request, {
    status,
    ...(audited ? {} : { auditFailed: true }),
  });
}
