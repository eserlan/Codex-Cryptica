import {
  handleAdminArtworkCandidateDecision,
  handleAdminArtworkCandidates,
} from "./admin-artwork-candidates";
import { checkAdminAccess, runAdminHandler } from "./admin-access";
import {
  handleAdminArtworkGenerate,
  handleAdminArtworkReviewsGet,
  handleAdminArtworkReviewsPut,
  handleAdminArtworkUpload,
  type AdminArtworkEnv,
} from "./admin-artwork";
import {
  handleAdminArtworkDemand,
  handleAdminArtworkDemandIdentity,
} from "./admin-artwork-demand";
import { handleAdminArtworkIdentity } from "./admin-artwork-identity";
import { routeArtworkVocabulary } from "./admin-artwork-vocabulary";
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
 *   /api/admin/artwork/*  (see admin-artwork.ts)
 *   /api/admin/artwork/vocabulary/*  (see admin-artwork-vocabulary.ts)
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

function routeCandidates(
  request: Request,
  env: AdminArtworkEnv,
  rest: string[],
) {
  if (rest.length === 0) {
    return byMethod(request, {
      GET: () => handleAdminArtworkCandidates(request, env),
    });
  }
  if (rest.length === 1 && rest[0] === "decision") {
    return byMethod(request, {
      PUT: () => handleAdminArtworkCandidateDecision(request, env),
    });
  }
  return notFound(request);
}

export interface AdminRouteDeps {
  fetchImpl?: typeof fetch;
  generateTimeoutMs?: number;
  identityTimeoutMs?: number;
}

function routeDemand(request: Request, env: AdminArtworkEnv, rest: string[]) {
  if (rest.length === 0) {
    return byMethod(request, {
      GET: () => handleAdminArtworkDemand(request, env),
    });
  }
  if (rest.length === 1 && rest[0] === "identity") {
    return byMethod(request, {
      GET: () => handleAdminArtworkDemandIdentity(request, env),
    });
  }
  return notFound(request);
}

function routeArtwork(
  request: Request,
  env: AdminArtworkEnv,
  id: string | undefined,
  rest: string[],
  deps?: AdminRouteDeps,
) {
  if (id === "candidates") return routeCandidates(request, env, rest);
  if (id === "vocabulary") return routeArtworkVocabulary(request, env, rest);
  if (id === "demand") return routeDemand(request, env, rest);
  if (id === "assets" && rest.length === 2) {
    return byMethod(request, {
      PUT: () => handleAdminArtworkUpload(request, env, rest[0], rest[1]),
    });
  }
  if (rest.length !== 0) return notFound(request);
  if (id === "reviews") {
    return byMethod(request, {
      GET: () => handleAdminArtworkReviewsGet(request, env),
      PUT: () => handleAdminArtworkReviewsPut(request, env),
    });
  }
  if (id === "identity") {
    return byMethod(request, {
      POST: () =>
        handleAdminArtworkIdentity(
          request,
          env,
          deps?.fetchImpl,
          deps?.identityTimeoutMs,
        ),
    });
  }
  if (id === "generate") {
    return byMethod(request, {
      POST: () =>
        handleAdminArtworkGenerate(
          request,
          env,
          deps?.fetchImpl,
          deps?.generateTimeoutMs,
        ),
    });
  }
  return notFound(request);
}

function routeReports(
  request: Request,
  env: AdminArtworkEnv,
  id: string | undefined,
  rest: string[],
) {
  if (id === undefined) {
    return byMethod(request, {
      GET: () => handleAdminReportList(request, env),
    });
  }
  if (rest.length === 1 && rest[0] === "status") {
    return byMethod(request, {
      PUT: () => handleAdminReportStatus(request, env, id),
    });
  }
  return notFound(request);
}

async function dispatchAdminRoute(
  request: Request,
  env: AdminArtworkEnv,
  pathname: string,
  deps?: AdminRouteDeps,
): Promise<Response> {
  const denied = await checkAdminAccess(request, env);
  if (denied) return denied;

  const [section, id, ...rest] = pathname
    .slice("/api/admin/".length)
    .split("/");
  if (id !== undefined && !ID_PATTERN.test(id)) return notFound(request);

  if (section === "audit" && id === undefined) {
    return byMethod(request, { GET: () => handleAdminAuditList(request, env) });
  }
  if (section === "reports") return routeReports(request, env, id, rest);
  if (section === "artwork") return routeArtwork(request, env, id, rest, deps);
  if (section === "published" && id !== undefined) {
    return routePublished(request, env, id, rest);
  }
  return notFound(request);
}

export async function handleAdminRoutes(
  request: Request,
  env: AdminArtworkEnv,
  pathname: string,
  deps?: AdminRouteDeps,
): Promise<Response | null> {
  if (
    !pathname.startsWith("/api/admin/") ||
    pathname.startsWith("/api/admin/vaults/")
  ) {
    return null;
  }
  return runAdminHandler(request, env, () =>
    dispatchAdminRoute(request, env, pathname, deps),
  );
}
