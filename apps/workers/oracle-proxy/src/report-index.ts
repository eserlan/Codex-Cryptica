import type { ReportStatusValue } from "../../../../packages/schema/src/admin-moderation";
import type { CloudBackupEnv } from "./cloud-backup-storage";

/**
 * Time-ordered index over copyright reports. Report bodies keep their random
 * ids under `moderation/reports/`, so their key order says nothing about age.
 * Each report also gets an empty index object whose key starts with its
 * inverted receive time, so a plain R2 listing returns the newest first and a
 * page can resume after the last key it saw. Reports that arrive while an
 * operator pages land before that key and never shift a later page.
 *
 * The index object's metadata carries the summary, status included, so one
 * page costs one bounded listing.
 */

export const REPORT_INDEX_PREFIX = "moderation/report-index/";
export const REPORT_BY_PUBLISH_PREFIX = "moderation/report-by-publish/";
const MAX_EPOCH_MS = 9_999_999_999_999;
const INDEX_NAME = /^\d{13}-[A-Za-z0-9_-]{1,128}$/;

export interface ReportSummary {
  reportId: string;
  publishId: string | null;
  receivedAt: string;
  status: ReportStatusValue;
}

function reportIndexName(receivedAt: string, reportId: string): string {
  const ms = Date.parse(receivedAt);
  const inverted = MAX_EPOCH_MS - (Number.isFinite(ms) ? ms : 0);
  return `${String(inverted).padStart(13, "0")}-${reportId}`;
}

/** A page cursor is an index name; anything else is refused. */
export function isReportIndexName(value: string): boolean {
  return INDEX_NAME.test(value);
}

function indexKeys(summary: ReportSummary): string[] {
  const name = reportIndexName(summary.receivedAt, summary.reportId);
  return [
    `${REPORT_INDEX_PREFIX}${name}`,
    ...(summary.publishId
      ? [`${REPORT_BY_PUBLISH_PREFIX}${summary.publishId}/${name}`]
      : []),
  ];
}

/** Writes (or rewrites, on a status change) a report's index entries. */
export async function writeReportIndex(
  env: CloudBackupEnv,
  entry: Omit<ReportSummary, "publishId"> & { publishId?: string | null },
): Promise<void> {
  const summary: ReportSummary = {
    ...entry,
    publishId: entry.publishId || null,
  };
  const customMetadata = {
    reportId: summary.reportId,
    publishId: summary.publishId ?? "unknown",
    receivedAt: summary.receivedAt,
    status: summary.status,
  };
  await Promise.all(
    indexKeys(summary).map((key) =>
      env.BUCKET.put(key, "", { customMetadata }),
    ),
  );
}

export function summaryFromMetadata(
  metadata: Record<string, string> | undefined,
): ReportSummary | null {
  const reportId = metadata?.reportId;
  if (!reportId) return null;
  const publishId = metadata.publishId;
  return {
    reportId,
    publishId: publishId && publishId !== "unknown" ? publishId : null,
    receivedAt: metadata.receivedAt ?? "",
    status: metadata.status === "resolved" ? "resolved" : "open",
  };
}

/** Removes a report's index entries, when its report could not be stored. */
export async function removeReportIndex(
  env: CloudBackupEnv,
  entry: Omit<ReportSummary, "publishId" | "status"> & {
    publishId?: string | null;
  },
): Promise<void> {
  const keys = indexKeys({
    ...entry,
    publishId: entry.publishId || null,
    status: "open",
  });
  await Promise.all(keys.map((key) => env.BUCKET.delete(key)));
}
