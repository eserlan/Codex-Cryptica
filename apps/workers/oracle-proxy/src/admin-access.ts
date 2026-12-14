import { isAdmin } from "./cloud-backup-auth";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";
import { isOriginAllowed, withAdminCors, type CorsEnv } from "./cors";

/**
 * The one gate for every operator route. A wrong or missing token answers 404,
 * the same as an unknown path, so probing cannot tell that the route exists;
 * with no `CLOUD_BACKUP_ADMIN_TOKEN` configured, nothing is an admin.
 */
export async function checkAdminAccess(
  request: Request,
  env: CloudBackupEnv,
): Promise<Response | null> {
  if (!(await isAdmin(request, env))) {
    return json(request, { error: { message: "Not found" } }, 404);
  }
  if (!env.BUCKET) {
    return json(request, { error: { message: "Storage unavailable" } }, 500);
  }
  return null;
}

/**
 * Shared CORS allowlist check, unhandled-exception boundary, and admin CORS
 * header normalization for `/api/admin/*`, `/api/admin/vaults/*`, and
 * `/api/cloud-backup/admin/*`.
 */
export async function runAdminHandler(
  request: Request,
  env: CorsEnv,
  handler: () => Promise<Response> | Response,
): Promise<Response> {
  const origin = request.headers.get("Origin") || "";
  if (origin && !isOriginAllowed(origin, env)) {
    return withAdminCors(
      request,
      env,
      json(request, { error: { message: "Forbidden" } }, 403, {}, env),
    );
  }
  try {
    return withAdminCors(request, env, await handler());
  } catch {
    return withAdminCors(
      request,
      env,
      json(
        request,
        {
          error: {
            message: "Internal error",
            code: "ADMIN_INTERNAL_ERROR",
          },
        },
        500,
        {},
        env,
      ),
    );
  }
}
