import {
  CopyrightReportSchema,
  type CopyrightReport,
} from "../../../../packages/schema/src/publishing";
import {
  ReportStatusSchema,
  type ReportStatusValue,
} from "../../../../packages/schema/src/admin-moderation";
import { appendAuditEntry } from "./admin-audit";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";

/**
 * Copyright reports for the operator. Reports are kept exactly as received
 * under `moderation/reports/`; their open/resolved state lives beside them
 * under `moderation/report-status/`.
 *
 * Report keys are random ids, so key order is not time order. Each request
 * paginates both metadata prefixes (which carry `receivedAt`, `publishId` and
 * status), sorts in memory and reads only one page of report bodies.
 */

const REPORT_PREFIX = "moderation/reports/";
const STATUS_PREFIX = "moderation/report-status/";
const MAX_LIST_KEYS = 1000;
export const ADMIN_REPORT_PAGE_SIZE = 50;

export interface ReportSummary {
  reportId: string;
  publishId: string | null;
  receivedAt: string;
  status: ReportStatusValue;
}

type AdminReport = CopyrightReport & { status: ReportStatusValue };

function idFromKey(key: string, prefix: string): string {
  return key.slice(prefix.length).replace(/\.json$/, "");
}

async function listStatuses(
  env: CloudBackupEnv,
): Promise<Map<string, ReportStatusValue>> {
  const objects = await listPrefix(env, STATUS_PREFIX);
  const statuses = new Map<string, ReportStatusValue>();
  for (const object of objects) {
    const status = object.customMetadata?.status;
    if (status === "open" || status === "resolved") {
      statuses.set(idFromKey(object.key, STATUS_PREFIX), status);
    }
  }
  return statuses;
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

/** Every report's summary, newest first, from list metadata alone. */
async function listReportSummaries(
  env: CloudBackupEnv,
): Promise<{ summaries: ReportSummary[]; truncated: boolean }> {
  const [objects, statuses] = await Promise.all([
    listPrefix(env, REPORT_PREFIX),
    listStatuses(env),
  ]);
  const summaries: ReportSummary[] = objects.map((object) => {
    const reportId = idFromKey(object.key, REPORT_PREFIX);
    const publishId = object.customMetadata?.publishId;
    return {
      reportId,
      publishId: publishId && publishId !== "unknown" ? publishId : null,
      receivedAt: object.customMetadata?.receivedAt ?? "",
      status: statuses.get(reportId) ?? "open",
    };
  });
  summaries.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  return { summaries, truncated: false };
}

export async function reportSummariesFor(
  env: CloudBackupEnv,
  publishId: string,
): Promise<ReportSummary[]> {
  const { summaries } = await listReportSummaries(env);
  return summaries.filter((summary) => summary.publishId === publishId);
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

/** GET /api/admin/reports?cursor=<offset> */
export async function handleAdminReportList(
  request: Request,
  env: CloudBackupEnv,
): Promise<Response> {
  const raw = new URL(request.url).searchParams.get("cursor");
  const offset = Math.max(0, Number.parseInt(raw ?? "0", 10) || 0);
  const { summaries, truncated } = await listReportSummaries(env);
  const page = summaries.slice(offset, offset + ADMIN_REPORT_PAGE_SIZE);
  const reports = (
    await Promise.all(page.map((summary) => readReport(env, summary)))
  ).filter((report): report is AdminReport => report !== null);
  const next = offset + ADMIN_REPORT_PAGE_SIZE;
  return json(request, {
    reports,
    cursor: next < summaries.length ? String(next) : null,
    truncated,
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
  if (!(await env.BUCKET.head(`${REPORT_PREFIX}${reportId}.json`))) {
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
  const audited = await appendAuditEntry(env, {
    action: status === "resolved" ? "report.resolve" : "report.reopen",
    target: { kind: "report", id: reportId },
  });
  return json(request, {
    status,
    ...(audited ? {} : { auditFailed: true }),
  });
}
