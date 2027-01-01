import type { PendingImportResult } from "#lib/services/seo/import-handler.js";

export type PublicImportHandoff = "pending" | { rootId: string } | null;

/** Keep first-run guidance blocked while a public import remains pending or retryable. */
export function handoffAfterPublicImport(
  result: PendingImportResult,
): PublicImportHandoff {
  if (
    result.status === "failed" ||
    result.status === "needs_vault_selection" ||
    result.status === "needs_adventure_confirmation"
  ) {
    return "pending";
  }
  if (result.status === "imported") return { rootId: result.rootId };
  return null;
}
