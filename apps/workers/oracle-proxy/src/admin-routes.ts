import { checkAdminAccess, runAdminHandler } from "./admin-access";
import {
  handleAdminArtworkGenerate,
  handleAdminArtworkUpload,
  type AdminArtworkEnv,
} from "./admin-artwork";
import {
  handleAdminArtworkAliasDelete,
  handleAdminArtworkAliasesList,
  handleAdminArtworkAliasPut,
} from "./admin-artwork-aliases";
import {
  handleAdminArtworkCatalogueDelete,
  handleAdminArtworkCatalogueList,
  handleAdminArtworkCataloguePut,
} from "./admin-artwork-catalogue";
import {
  handleAdminArtworkGapUpdate,
  handleAdminArtworkGapsList,
} from "./admin-artwork-gaps";
import { handleAdminArtworkIdentity } from "./admin-artwork-identity";
import { handleAdminArtworkPrompt } from "./admin-artwork-prompt";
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
import {
  handleAdminShareDelete,
  handleAdminShareModerate,
  handleAdminSharesList,
} from "./admin-shares";
import {
  handleAdminRuntimeConfigRead,
  handleAdminRuntimeConfigUpdate,
} from "./admin-runtime-config";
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
 *   GET    /api/admin/artwork/gaps
 *   PATCH  /api/admin/artwork/gaps/{gapKey}
 *   GET    /api/admin/artwork/aliases
 *   PUT    /api/admin/artwork/aliases
 *   DELETE /api/admin/artwork/aliases/{alias}
 *   GET    /api/admin/artwork/catalogue/assets
 *   PUT    /api/admin/artwork/catalogue/assets/{id}
 *   DELETE /api/admin/artwork/catalogue/assets/{id}
 *   POST   /api/admin/artwork/identity
 *   POST   /api/admin/artwork/prompt
 *   POST   /api/admin/artwork/generate
 *   PUT    /api/admin/artwork/assets/{id}/{variant}
 *   GET    /api/admin/shares
 *   PATCH  /api/admin/shares/{shareId}
 *   DELETE /api/admin/shares/{shareId}
 *   GET    /api/admin/config
 *   PUT    /api/admin/config/{env}/{kind}/{name}
 *
 * The token is checked before the path is matched, so a wrong token and an
 * unknown path give the same 404.
 */

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const SHARE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const MAX_SHARE_ID_LENGTH = 256;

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

export interface AdminRouteDeps {
  fetchImpl?: typeof fetch;
  generateTimeoutMs?: number;
  identityTimeoutMs?: number;
  promptTimeoutMs?: number;
}

function routeGaps(request: Request, env: AdminArtworkEnv, rest: string[]) {
  if (rest.length === 0) {
    return byMethod(request, {
      GET: () => handleAdminArtworkGapsList(request, env),
    });
  }
  if (rest.length === 1) {
    return byMethod(request, {
      PATCH: () => handleAdminArtworkGapUpdate(request, env, rest[0]),
    });
  }
  return notFound(request);
}

function routeAliases(request: Request, env: AdminArtworkEnv, rest: string[]) {
  if (rest.length === 0) {
    return byMethod(request, {
      GET: () => handleAdminArtworkAliasesList(request, env),
      PUT: () => handleAdminArtworkAliasPut(request, env),
    });
  }
  if (rest.length === 1) {
    return byMethod(request, {
      DELETE: () => handleAdminArtworkAliasDelete(request, env, rest[0]),
    });
  }
  return notFound(request);
}

function routeCatalogue(
  request: Request,
  env: AdminArtworkEnv,
  rest: string[],
) {
  if (rest.length === 1 && rest[0] === "assets") {
    return byMethod(request, {
      GET: () => handleAdminArtworkCatalogueList(request, env),
    });
  }
  if (rest.length === 2 && rest[0] === "assets") {
    return byMethod(request, {
      PUT: () => handleAdminArtworkCataloguePut(request, env, rest[1]),
      DELETE: () => handleAdminArtworkCatalogueDelete(request, env, rest[1]),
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
  if (id === "gaps") return routeGaps(request, env, rest);
  if (id === "aliases") return routeAliases(request, env, rest);
  if (id === "catalogue") return routeCatalogue(request, env, rest);
  if (id === "assets" && rest.length === 2) {
    return byMethod(request, {
      PUT: () => handleAdminArtworkUpload(request, env, rest[0], rest[1]),
    });
  }
  if (rest.length !== 0) return notFound(request);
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
  if (id === "prompt") {
    return byMethod(request, {
      POST: () =>
        handleAdminArtworkPrompt(
          request,
          env,
          deps?.fetchImpl,
          deps?.promptTimeoutMs,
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

function routeShares(
  request: Request,
  env: AdminArtworkEnv,
  id: string | undefined,
  rest: readonly string[],
) {
  if (id === undefined && rest.length === 0) {
    return byMethod(request, {
      GET: () => handleAdminSharesList(request, env),
    });
  }
  if (id !== undefined && rest.length === 0) {
    return byMethod(request, {
      PATCH: () => handleAdminShareModerate(request, env, id),
      DELETE: () => handleAdminShareDelete(request, env, id),
    });
  }
  return notFound(request);
}

function routeConfig(
  request: Request,
  env: AdminArtworkEnv,
  envName: string | undefined,
  rest: readonly string[],
) {
  if (envName === undefined) {
    return byMethod(request, {
      GET: () => handleAdminRuntimeConfigRead(request, env),
    });
  }
  const [kind, name, ...extra] = rest;
  if (!kind || !name || extra.length > 0) return notFound(request);
  return byMethod(request, {
    PUT: () =>
      handleAdminRuntimeConfigUpdate(request, env, { envName, kind, name }),
  });
}

function isValidSectionId(section: string | undefined, id: string): boolean {
  if (section === "shares") {
    return id.length <= MAX_SHARE_ID_LENGTH && SHARE_ID_PATTERN.test(id);
  }
  return ID_PATTERN.test(id);
}

const SECTION_ROUTES = {
  audit: (request: Request, env: AdminArtworkEnv, id: string | undefined) =>
    id === undefined
      ? byMethod(request, { GET: () => handleAdminAuditList(request, env) })
      : notFound(request),
  reports: (
    request: Request,
    env: AdminArtworkEnv,
    id: string | undefined,
    rest: readonly string[],
  ) => routeReports(request, env, id, rest),
  artwork: (
    request: Request,
    env: AdminArtworkEnv,
    id: string | undefined,
    rest: readonly string[],
    deps?: AdminRouteDeps,
  ) => routeArtwork(request, env, id, rest, deps),
  published: (
    request: Request,
    env: AdminArtworkEnv,
    id: string | undefined,
    rest: readonly string[],
  ) =>
    id !== undefined
      ? routePublished(request, env, id, rest)
      : notFound(request),
  shares: (
    request: Request,
    env: AdminArtworkEnv,
    id: string | undefined,
    rest: readonly string[],
  ) => routeShares(request, env, id, rest),
  config: (
    request: Request,
    env: AdminArtworkEnv,
    id: string | undefined,
    rest: readonly string[],
  ) => routeConfig(request, env, id, rest),
} as const;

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
  if (id !== undefined && !isValidSectionId(section, id)) {
    return notFound(request);
  }

  const route =
    section && Object.hasOwn(SECTION_ROUTES, section)
      ? SECTION_ROUTES[section as keyof typeof SECTION_ROUTES]
      : undefined;
  return route ? route(request, env, id, rest, deps) : notFound(request);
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
