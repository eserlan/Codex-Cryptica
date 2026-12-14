import { resolveOracleProxyUrl } from "#lib/config/oracle-proxy.js";
import type {
  AdminAuditEntry,
  CopyrightReport,
  PublicListing,
  PublishedNotice,
  ReportStatusValue,
  SuspensionMarker,
} from "schema";

/**
 * Operator console client (docs/plans/admin-world-console.mini-spec.md).
 *
 * Two credentials, never in the same request:
 * - the admin token, for `/api/admin/*` and `/api/cloud-backup/admin/*`;
 * - a backup's vault key, for the owner's own read routes. The admin token
 *   alone never reads a private backup's content.
 */

export type SuspensionMode = SuspensionMarker["mode"];

export interface EntitySummary {
  id: string;
  title: string;
  type: string;
}

export interface ReportSummary {
  reportId: string;
  publishId: string | null;
  receivedAt: string;
  status: ReportStatusValue;
}

export interface PublishedDetail {
  id: string;
  title: string;
  entityCount: number | null;
  lastActiveAt: string | null;
  suspension: SuspensionMarker | null;
  listing: PublicListing | null;
  notice: PublishedNotice | null;
  entities: EntitySummary[];
  /** The newest reports for the world, capped by the worker. */
  reports: ReportSummary[];
  reportsMore?: boolean;
}

export type AdminReport = CopyrightReport & { status: ReportStatusValue };

export interface Audited {
  auditFailed?: true;
}

export interface RestorePoint {
  date: string;
  revision: number;
  entityCount?: number;
}

export interface DeletedItem {
  id: string;
  title?: string;
  kind: string;
  deletedAt?: string;
  restorable?: boolean;
}

export interface BackupDetail {
  entities: EntitySummary[];
  restorePoints: RestorePoint[];
  deleted: DeletedItem[];
  /** The bundle response exactly as received, ready to save. */
  download: Blob;
}

/** What the worker said was wrong, when it said more than a message. */
export interface AdminErrorDetails {
  code?: string;
  issues?: { code: string; message: string; target: string }[];
  /** Set with `retired-in-use`: how many assets still carry the word. */
  count?: number;
}

export class AdminConsoleError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly details?: AdminErrorDetails,
  ) {
    super(message);
  }
}

const ADMIN_NOT_FOUND =
  "Not found — wrong token, or the admin route isn't configured.";
const KEY_NOT_FOUND = "That key does not open this backup.";

export interface CallOptions {
  method?: string;
  body?: unknown;
  /** Sent as-is, for binary uploads; `body` is JSON-encoded instead. */
  raw?: Blob;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  notFound?: string;
}

function summariseEntities(raw: unknown): EntitySummary[] {
  const entities = (raw as { entities?: unknown } | null)?.entities;
  if (!Array.isArray(entities)) return [];
  return entities.map((entity: any) => ({
    id: String(entity?.id ?? ""),
    title: String(entity?.title ?? "Untitled"),
    type: String(entity?.type ?? ""),
  }));
}

function requestInit(credential: string, options: CallOptions): RequestInit {
  const headers: Record<string, string> = {
    ...options.headers,
    Authorization: `Bearer ${credential}`,
  };
  const hasBody = options.body !== undefined;
  if (hasBody) headers["Content-Type"] = "application/json";
  if (options.raw) headers["Content-Type"] = options.raw.type;
  return {
    method: options.method ?? "GET",
    headers,
    body: options.raw ?? (hasBody ? JSON.stringify(options.body) : undefined),
    signal: options.signal,
  };
}

function detailsOf(error: unknown): AdminErrorDetails | undefined {
  if (!error || typeof error !== "object") return undefined;
  const { code, issues, count } = error as Record<string, unknown>;
  const details: AdminErrorDetails = {};
  if (typeof code === "string") details.code = code;
  if (Array.isArray(issues))
    details.issues = issues.filter(
      (item): item is NonNullable<AdminErrorDetails["issues"]>[number] =>
        typeof item?.code === "string" && typeof item?.message === "string",
    );
  if (typeof count === "number") details.count = count;
  return Object.keys(details).length ? details : undefined;
}

const STATUS_DEFAULTS: Record<number, { message: string; code: string }> = {
  499: {
    message: "The request was cancelled (499).",
    code: "GENERATION_CANCELLED",
  },
  502: {
    message: "Upstream service error (502).",
    code: "UPSTREAM_ERROR",
  },
  503: {
    message: "Service unavailable (503).",
    code: "SERVICE_UNAVAILABLE",
  },
  504: {
    message: "The request timed out.",
    code: "UPSTREAM_TIMEOUT",
  },
  524: {
    message: "The request timed out at the edge (524).",
    code: "UPSTREAM_TIMEOUT",
  },
};

function detailsForFailure(
  status: number,
  error: unknown,
): { message: string; details?: AdminErrorDetails } {
  const fallback = STATUS_DEFAULTS[status];
  const parsed = detailsOf(error);
  const details: AdminErrorDetails | undefined = parsed?.code
    ? parsed
    : fallback
      ? { ...parsed, code: fallback.code }
      : parsed;
  const rawMessage = (error as { message?: unknown } | undefined)?.message;
  const message =
    typeof rawMessage === "string" && rawMessage
      ? rawMessage
      : (fallback?.message ?? `Request failed (${status}).`);
  return { message, details };
}

/** A 404 gets the caller's wording; anything else, the worker's message. */
async function failureOf(
  response: Response,
  notFound = ADMIN_NOT_FOUND,
): Promise<AdminConsoleError> {
  if (response.status === 404) return new AdminConsoleError(notFound, 404);
  const error = await response
    .json()
    .then((body: any) => body?.error)
    .catch(() => undefined);
  const { message, details } = detailsForFailure(response.status, error);
  return new AdminConsoleError(message, response.status, details);
}

export function backupFileName(title: string, backupId: string): string {
  const safe = title
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${safe || "backup"}-${backupId}.json`;
}

function composeRequestSignal(
  callerSignal?: AbortSignal,
  timeoutMs?: number,
): {
  signal?: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  if (timeoutMs === undefined) {
    return {
      signal: callerSignal,
      didTimeout: () => false,
      cleanup: () => {},
    };
  }
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  if (callerSignal?.aborted) {
    controller.abort(callerSignal.reason);
  } else {
    if (callerSignal) {
      onAbort = () => controller.abort(callerSignal.reason);
      callerSignal.addEventListener("abort", onAbort, { once: true });
    }
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(
        new DOMException("The request timed out.", "TimeoutError"),
      );
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== undefined) clearTimeout(timer);
      if (callerSignal && onAbort) {
        callerSignal.removeEventListener("abort", onAbort);
      }
    },
  };
}

function classifyFetchError(
  cause: unknown,
  callerSignal: AbortSignal | undefined,
  timedOut: boolean,
): never {
  const name = (cause as { name?: string } | null)?.name;
  if (timedOut || (!callerSignal?.aborted && name === "TimeoutError")) {
    throw new AdminConsoleError(
      "Request timed out before the worker responded.",
      504,
      { code: "CLIENT_TIMEOUT" },
    );
  }
  if (callerSignal?.aborted || name === "AbortError") {
    throw cause;
  }
  throw new AdminConsoleError("Could not reach the worker.", undefined, {
    code: "NETWORK_ERROR",
  });
}

function isAbortOrTimeout(cause: unknown): boolean {
  const name = (cause as { name?: string } | null)?.name;
  return name === "AbortError" || name === "TimeoutError";
}

async function raceWithSignal<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
  onAbort?: () => void,
): Promise<T> {
  if (!signal) return work;
  if (signal.aborted) {
    onAbort?.();
    throw signal.reason ?? new DOMException("Aborted", "AbortError");
  }
  // Prevent unhandled rejections if abort wins before the body promise settles.
  work.catch(() => {});
  let listener: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    listener = () => {
      onAbort?.();
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", listener, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    if (listener) signal.removeEventListener("abort", listener);
  }
}

export class AdminConsoleService {
  constructor(
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
    private readonly baseUrl: string = resolveOracleProxyUrl(),
  ) {}

  private async fetchResponse(
    path: string,
    credential: string,
    options: CallOptions,
    composed: ReturnType<typeof composeRequestSignal>,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImpl(
        `${this.baseUrl}${path}`,
        requestInit(credential, { ...options, signal: composed.signal }),
      );
    } catch (cause) {
      classifyFetchError(cause, options.signal, composed.didTimeout());
    }
    if (!response.ok) {
      try {
        throw await raceWithSignal(
          failureOf(response, options.notFound),
          composed.signal,
          () => void response.body?.cancel().catch(() => {}),
        );
      } catch (cause) {
        if (cause instanceof AdminConsoleError) throw cause;
        classifyFetchError(cause, options.signal, composed.didTimeout());
      }
    }
    return response;
  }

  protected async execute<T>(
    path: string,
    credential: string,
    options: CallOptions = {},
    readBody: (response: Response) => Promise<T>,
  ): Promise<T> {
    const composed = composeRequestSignal(options.signal, options.timeoutMs);
    try {
      const response = await this.fetchResponse(
        path,
        credential,
        options,
        composed,
      );
      try {
        return await raceWithSignal(readBody(response), composed.signal, () => {
          void response.body?.cancel().catch(() => {});
        });
      } catch (cause) {
        if (
          composed.didTimeout() ||
          options.signal?.aborted ||
          isAbortOrTimeout(cause)
        ) {
          classifyFetchError(cause, options.signal, composed.didTimeout());
        }
        throw cause;
      }
    } finally {
      composed.cleanup();
    }
  }

  protected async send(
    path: string,
    credential: string,
    options: CallOptions = {},
  ): Promise<Response> {
    const composed = composeRequestSignal(options.signal, options.timeoutMs);
    try {
      return await this.fetchResponse(path, credential, options, composed);
    } finally {
      composed.cleanup();
    }
  }

  protected call<T>(
    path: string,
    credential: string,
    options?: CallOptions,
  ): Promise<T> {
    return this.execute(
      path,
      credential,
      options,
      (r) => r.json() as Promise<T>,
    );
  }

  publishedDetail(token: string, publishId: string, signal?: AbortSignal) {
    return this.call<PublishedDetail>(
      `/api/admin/published/${encodeURIComponent(publishId)}`,
      token,
      { signal },
    );
  }

  suspendPublished(
    token: string,
    publishId: string,
    mode: SuspensionMode,
    reason?: string,
  ) {
    return this.call<{ suspension: SuspensionMode } & Audited>(
      `/api/admin/published/${encodeURIComponent(publishId)}/suspension`,
      token,
      { method: "PUT", body: { mode, ...(reason ? { reason } : {}) } },
    );
  }

  restorePublished(token: string, publishId: string) {
    return this.call<{ suspension: null } & Audited>(
      `/api/admin/published/${encodeURIComponent(publishId)}/suspension`,
      token,
      { method: "DELETE" },
    );
  }

  deletePublished(token: string, publishId: string) {
    return this.call<{ deleted: true; existed: boolean } & Audited>(
      `/api/admin/published/${encodeURIComponent(publishId)}`,
      token,
      { method: "DELETE" },
    );
  }

  deleteBackup(token: string, backupId: string) {
    return this.call<{ deleted: true; existed: boolean } & Audited>(
      `/api/cloud-backup/admin/${encodeURIComponent(backupId)}`,
      token,
      { method: "DELETE" },
    );
  }

  reissueBackupCode(token: string, backupId: string) {
    return this.call<{ ownerCode: string } & Audited>(
      `/api/cloud-backup/admin/${encodeURIComponent(backupId)}/reissue-code`,
      token,
      { method: "POST" },
    );
  }

  listReports(token: string, cursor: string | null) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    return this.call<{
      reports: AdminReport[];
      cursor: string | null;
      indexing?: boolean;
    }>(`/api/admin/reports${query}`, token);
  }

  setReportStatus(token: string, reportId: string, status: ReportStatusValue) {
    return this.call<{ status: ReportStatusValue } & Audited>(
      `/api/admin/reports/${encodeURIComponent(reportId)}/status`,
      token,
      { method: "PUT", body: { status } },
    );
  }

  listAudit(token: string, cursor: string | null) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    return this.call<{ entries: AdminAuditEntry[]; cursor: string | null }>(
      `/api/admin/audit${query}`,
      token,
    );
  }

  /** Reads a private backup with its owner's recovery key or owner code. Read-only. */
  async openBackup(
    vaultKey: string,
    backupId: string,
    signal?: AbortSignal,
  ): Promise<BackupDetail> {
    const trimmed = vaultKey.trim();
    const colon = trimmed.indexOf(":");
    let ownerCode = trimmed;
    if (colon !== -1) {
      const keyBackupId = trimmed.slice(0, colon);
      ownerCode = trimmed.slice(colon + 1);
      if (keyBackupId !== backupId) {
        throw new AdminConsoleError(
          "That recovery key belongs to a different backup.",
        );
      }
      if (!ownerCode) {
        throw new AdminConsoleError("That recovery key is incomplete.");
      }
    }
    const base = `/api/cloud-backup/${encodeURIComponent(backupId)}`;
    const options = { signal, notFound: KEY_NOT_FOUND };
    const [text, points, trash] = await Promise.all([
      this.execute(`${base}/bundle`, ownerCode, options, (r) => r.text()),
      this.call<{ restorePoints?: RestorePoint[] }>(
        `${base}/restore-points`,
        ownerCode,
        options,
      ),
      this.call<{ items?: DeletedItem[] }>(`${base}/trash`, ownerCode, options),
    ]);
    let parsed: { bundle?: unknown } | null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    return {
      entities: summariseEntities(parsed?.bundle),
      restorePoints: points.restorePoints ?? [],
      deleted: trash.items ?? [],
      download: new Blob([text], { type: "application/json" }),
    };
  }
}
