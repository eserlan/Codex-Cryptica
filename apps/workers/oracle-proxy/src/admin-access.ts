import { isAdmin } from "./cloud-backup-auth";
import { json } from "./cloud-backup-http";
import type { CloudBackupEnv } from "./cloud-backup-storage";

/**
 * The one gate for every operator route. A wrong or missing token answers 404,
 * the same as an unknown path, so probing cannot tell that the route exists;
 * with no `CLOUD_BACKUP_ADMIN_TOKEN` configured, nothing is an admin.
 */
export function checkAdminAccess(
  request: Request,
  env: CloudBackupEnv,
): Response | null {
  if (!isAdmin(request, env)) {
    return json(request, { error: { message: "Not found" } }, 404);
  }
  if (!env.BUCKET) {
    return json(request, { error: { message: "Storage unavailable" } }, 500);
  }
  return null;
}
