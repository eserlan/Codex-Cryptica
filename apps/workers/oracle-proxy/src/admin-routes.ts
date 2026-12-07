import { checkAdminAccess } from "./admin-access";
import { handleAdminAuditList } from "./admin-audit";
import {
  handleAdminPublishedDelete,
  handleAdminPublishedDetail,
  handleAdminPublishedRestore,
  handleAdminPublishedSuspend,
} from "./admin-published";
import {
  handleAdminReportList,
  handleAdminReportStatus,
} from "./admin-reports";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";

/**
 * Operator console routes under `/api/admin/` (the paged inventory under
 * `/api/admin/vaults/` stays in `admin-vaults.ts`):
 *
 *   GET    /api/admin/audit
 *   GET    /api/admin/reports
 *   PUT    /api/admin/reports/{reportId}/status
 *   GET    /api/admin/published/{publishId}
 *   DELETE /api/admin/published/{publishId}
 *   PUT    /api/admin/published/{publishId}/suspension
 *   DELETE /api/admin/published/{publishId}/suspension
 *
 * The token is checked before the path is matched, so a wrong token and an
 * unknown path give the same 404.
 */

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

type Handler = () => Promise<Response>;

function notFound(request: Request): Response {
  return json(request, { error: { message: "Not found" } }, 404);
}

function byMethod(
  request: Request,
  handlers: Partial<Record<string, Handler>>,
): Promise<Response> | Response {
  const handler = handlers[request.method];
  return handler
    ? handler()
    : json(request, { error: { message: "Method not allowed" } }, 405);
}

function routePublished(
  request: Request,
  env: CloudBackupEnv,
  id: string,
  rest: string[],
) {
  if (rest.length === 0) {
    return byMethod(request, {
      GET: () => handleAdminPublishedDetail(request, env, id),
      DELETE: () => handleAdminPublishedDelete(request, env, id),
    });
  }
  if (rest.length === 1 && rest[0] === "suspension") {
    return byMethod(request, {
      PUT: () => handleAdminPublishedSuspend(request, env, id),
      DELETE: () => handleAdminPublishedRestore(request, env, id),
    });
  }
  return notFound(request);
}

export async function handleAdminRoutes(
  request: Request,
  env: CloudBackupEnv,
  pathname: string,
): Promise<Response | null> {
  if (
    !pathname.startsWith("/api/admin/") ||
    pathname.startsWith("/api/admin/vaults/")
  ) {
    return null;
  }
  const denied = checkAdminAccess(request, env);
  if (denied) return denied;

  const [section, id, ...rest] = pathname
    .slice("/api/admin/".length)
    .split("/");
  if (id !== undefined && !ID_PATTERN.test(id)) return notFound(request);

  if (section === "audit" && id === undefined) {
    return byMethod(request, { GET: () => handleAdminAuditList(request, env) });
  }
  if (section === "reports" && id === undefined) {
    return byMethod(request, {
      GET: () => handleAdminReportList(request, env),
    });
  }
  if (section === "reports" && rest.length === 1 && rest[0] === "status") {
    return byMethod(request, {
      PUT: () => handleAdminReportStatus(request, env, id!),
    });
  }
  if (section === "published" && id !== undefined) {
    return routePublished(request, env, id, rest);
  }
  return notFound(request);
}
