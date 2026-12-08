import {
  IS_STAGING,
  isStagingLocation,
  type StagingLocation,
} from "#lib/config/index.js";

export type DiagnosticsLocation = StagingLocation & Pick<Location, "search">;

export interface OracleDiagnosticsOptions {
  isGuest?: boolean;
  isDev?: boolean;
  isStaging?: boolean;
  location?: DiagnosticsLocation;
}

/**
 * Determines whether the Oracle Diagnostics button should be shown.
 *
 * - Guest mode: always hidden (even on staging/dev or with `?diagnostics=1`).
 * - Staging or dev build: shown by default.
 * - Production: hidden unless `?diagnostics=1` or `?diagnostics=true`
 *   (case-insensitive) is present in the URL query string.
 */
export function isOracleDiagnosticsEnabled(
  options: OracleDiagnosticsOptions = {},
): boolean {
  if (options.isGuest) return false;

  const isDev = options.isDev ?? Boolean(import.meta.env?.DEV);
  if (isDev) return true;

  const isStaging =
    options.isStaging ??
    (options.location ? isStagingLocation(options.location) : IS_STAGING);
  if (isStaging) return true;

  const search =
    options.location?.search ??
    (typeof window !== "undefined" ? window.location.search : "");
  const raw = new URLSearchParams(search).get("diagnostics");
  if (!raw) return false;

  const normalized = raw.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}
