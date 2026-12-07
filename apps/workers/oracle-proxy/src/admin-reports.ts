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
 * `moderation/report-status/` and mirrored into the time-ordered index
 * (`report-index.ts`), which is what the inbox and world detail page through.
 *
 * Reports stored before the index existed are indexed once, on the first
 * admin read, from a full scan of both prefixes; a marker records that it ran.
 */

const REPORT_PREFIX = "moderation/reports/";
const STATUS_PREFIX = "moderation/report-status/";
const BACKFILL_MARKER = "moderation/report-index-v1.json";
const MAX_LIST_KEYS = 1000;
export const ADMIN_REPORT_PAGE_SIZE = 50;
export const PUBLISHED_REPORT_LIMIT = 50;

type AdminReport = CopyrightReport & { status: ReportStatusValue };

function idFromKey(key: string, prefix: string): string {
  return key.slice(prefix.length).replace(/\.json$/, "");
}

async function listPrefix(
  env: CloudBackupEnv,
  prefix: string,
): Promise<Array<{ key: string; customMetadata?: Record<string, string> }>> {
  const objects: Array<{
    key: string;
    customMetadata?: Record<string, string>;
  }> = [];
  let cursor: string | undefined;
  do {
    const listed = await env.BUCKET.list({
      prefix,
      limit: MAX_LIST_KEYS,
      include: ["customMetadata"],
      cursor,
    });
    objects.push(...(listed.objects ?? []));
    if (listed.truncated && !listed.cursor) {
      throw new Error(
        `R2 listing for ${prefix} was truncated without a cursor`,
      );
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return objects;
}

/** One-time index of reports written before the index existed. */
async function ensureReportIndex(env: CloudBackupEnv): Promise<void> {
  if (await env.BUCKET.head(BACKFILL_MARKER)) return;
  const [reports, statusObjects] = await Promise.all([
    listPrefix(env, REPORT_PREFIX),
    listPrefix(env, STATUS_PREFIX),
  ]);
  const statuses = new Map<string, ReportStatusValue>();
  for (const object of statusObjects) {
    const status = object.customMetadata?.status;
    if (status === "open" || status === "resolved") {
      statuses.set(idFromKey(object.key, STATUS_PREFIX), status);
    }
  }
  for (const object of reports) {
    const reportId = idFromKey(object.key, REPORT_PREFIX);
    const summary = summaryFromMetadata({
      ...object.customMetadata,
      reportId,
      status: statuses.get(reportId) ?? "open",
    });
    if (summary) await writeReportIndex(env, summary);
  }
  await env.BUCKET.put(
    BACKFILL_MARKER,
    JSON.stringify({ indexedAt: new Date().toISOString() }),
  );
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
}> {
  await ensureReportIndex(env);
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
  };
}

/** The newest reports for one world, capped, with whether more exist. */
export async function reportSummariesFor(
  env: CloudBackupEnv,
  publishId: string,
): Promise<{ reports: ReportSummary[]; more: boolean }> {
  const page = await listIndexPage(
    env,
    `${REPORT_BY_PUBLISH_PREFIX}${publishId}/`,
    PUBLISHED_REPORT_LIMIT,
  );
  return { reports: page.summaries, more: page.more };
}

async function readReport(
  env: CloudBackupEnv,
  summary: ReportSummary,
): Promise<AdminReport | null> {
  try {
    const object = await env.BUCKET.get(
      `${REPORT_PREFIX}${summary.reportId}.json`,
    );
    if (!object) return null;
    const parsed = CopyrightReportSchema.safeParse(
      JSON.parse(await object.text()),
    );
    return parsed.success ? { ...parsed.data, status: summary.status } : null;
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
  await ensureReportIndex(env);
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
  if (summary) await writeReportIndex(env, summary);
  const audited = await appendAuditEntry(env, {
    action: status === "resolved" ? "report.resolve" : "report.reopen",
    target: { kind: "report", id: reportId },
  });
  return json(request, {
    status,
    ...(audited ? {} : { auditFailed: true }),
  });
}
